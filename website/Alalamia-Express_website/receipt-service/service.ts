import {createHash,randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync,readdirSync,existsSync,rmSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {receiptFields,type CustomerAnalytics,type ExtractedFields,type ReceiptDetail,type ReceiptFields,type ReceiptStatus,type ReceiptSummary} from '../shared/receipts.ts'
import {decodeReceipt,localOcr,type OcrProvider} from './ocr.ts'
import {emptyFields,fieldValues,parseReceipt,reviewFields} from './parser.ts'

type Row={id:string;tenant:string;hash:string;created:number;status:ReceiptStatus;progress:number;outcome:'success'|'failed'|null;confidence:number|null;duration:number|null;text:string;fields:string;warnings:string;corrected:string|null;order_id:string|null;customer_id:string|null;address_id:string|null}
const day=86_400_000
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const json=JSON.stringify
const parse=<T,>(value:string):T=>JSON.parse(value) as T

export function receiptService(root:string,options:{ocr?:OcrProvider;retentionDays?:number}={}){
 mkdirSync(root,{recursive:true})
 const retention=options.retentionDays??7
 if(!Number.isInteger(retention)||retention<1||retention>365)throw Error('Receipt retention must be between 1 and 365 days')
 const db=new DatabaseSync(join(root,'customers.sqlite'))
 const engine=options.ocr??localOcr(join(root,'models'))
 db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA foreign_keys=ON;
  PRAGMA secure_delete=ON;
  CREATE TABLE IF NOT EXISTS customers (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, phone TEXT, name TEXT, created INTEGER NOT NULL, UNIQUE(tenant,phone));
  CREATE TABLE IF NOT EXISTS relationships (customer_id TEXT NOT NULL REFERENCES customers ON DELETE CASCADE, tenant TEXT NOT NULL, authorized_at INTEGER NOT NULL, PRIMARY KEY(customer_id,tenant));
  CREATE TABLE IF NOT EXISTS addresses (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers ON DELETE CASCADE, normalized TEXT NOT NULL, address TEXT NOT NULL, UNIQUE(customer_id,normalized));
  CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, hash TEXT NOT NULL, created INTEGER NOT NULL,status TEXT NOT NULL,progress INTEGER NOT NULL DEFAULT 0,
   outcome TEXT,confidence INTEGER,duration INTEGER,text TEXT NOT NULL DEFAULT '',fields TEXT NOT NULL DEFAULT '{}',warnings TEXT NOT NULL DEFAULT '[]',
   corrected TEXT,order_id TEXT UNIQUE,customer_id TEXT REFERENCES customers,address_id TEXT REFERENCES addresses,UNIQUE(tenant,hash));
  CREATE TABLE IF NOT EXISTS ocr_runs (id TEXT PRIMARY KEY, receipt_id TEXT REFERENCES receipts ON DELETE CASCADE, at INTEGER NOT NULL, outcome TEXT NOT NULL, confidence INTEGER, duration INTEGER);
  CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, receipt_id TEXT REFERENCES receipts ON DELETE CASCADE, action TEXT NOT NULL, actor TEXT NOT NULL, at INTEGER NOT NULL, before TEXT, after TEXT);
  CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, receipt_id TEXT NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS receipts_created ON receipts(created);
 `)
 const file=(id:string,extension:string)=>{
  if(!uuid.test(id))throw Error('Receipt unavailable')
  return join(root,id+extension)
 }
 const audit=(tenant:string,id:string,action:string,actor:string)=>db.prepare('INSERT INTO audit VALUES (?,?,?,?,?,?)').run(randomUUID(),tenant,id,action,actor,Date.now())
 function transaction<T>(operation:()=>T){
  db.exec('BEGIN IMMEDIATE')
  try{const result=operation();db.exec('COMMIT');return result}catch(error){db.exec('ROLLBACK');throw error}
 }
 function find(tenant:string,id:string){
  const row=db.prepare('SELECT * FROM receipts WHERE tenant=? AND id=?').get(tenant,id) as Row|undefined
  if(!row||!uuid.test(id))throw Error('Receipt unavailable')
  return row
 }
 const summarize=(r:Row):ReceiptSummary=>({id:r.id,tenant:r.tenant,status:r.status,progress:r.progress,created:r.created,outcome:r.outcome,confidence:r.confidence,durationMs:r.duration,linked:r.order_id!==null})
 const extraction=(r:Row)=>({...emptyFields(),...parse<Partial<ExtractedFields>>(r.fields)})
 const normalizedAddress=(address:string)=>address.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')
 function cleanCustomers(){
  db.exec(`
   DELETE FROM addresses WHERE NOT EXISTS(SELECT 1 FROM receipts WHERE address_id=addresses.id);
   DELETE FROM customers WHERE NOT EXISTS(SELECT 1 FROM receipts WHERE customer_id=customers.id);
   UPDATE customers SET name=(SELECT json_extract(corrected,'$.name') FROM receipts WHERE customer_id=customers.id AND json_extract(corrected,'$.name') IS NOT NULL ORDER BY created DESC,rowid DESC LIMIT 1);
  `)
 }
 // Import metadata only from the previous mock store. Its fabricated extraction is intentionally discarded.
 for(const name of readdirSync(root)){
  if(!name.endsWith('.json')||!uuid.test(name.slice(0,-5)))continue
  let old:{id:string;tenant:string;hash:string;created:number}
  try{old=parse<typeof old>(readFileSync(join(root,name),'utf8'))}catch{continue}
  if(!old||old.id!==name.slice(0,-5)||typeof old.tenant!=='string'||typeof old.hash!=='string'||!Number.isFinite(old.created))continue
  db.prepare("INSERT OR IGNORE INTO receipts(id,tenant,hash,created,status,progress,warnings) VALUES(?,?,?,?,'review',100,?)").run(old.id,old.tenant,old.hash,old.created,json(['legacy_requires_review']))
  // Keep the existing image; purge the obsolete synthetic metadata after the receipt is durably imported.
  rmSync(join(root,name),{force:true})
 }
 db.exec("UPDATE receipts SET status='queued', progress=0 WHERE status='processing'")
 const queue:string[]=[]
 let task:Promise<void>|undefined,closed=false
 function start(){
  if(task||closed)return
  task=drain().finally(()=>{task=undefined;if(queue.length&&!closed)start()})
 }
 async function drain(){
  while(queue.length&&!closed){
   const id=queue.shift()!
   const row=db.prepare("SELECT * FROM receipts WHERE id=? AND status='queued'").get(id) as Row|undefined
   if(!row)continue
   const start=Date.now()
   db.prepare("UPDATE receipts SET status='processing',progress=5 WHERE id=?").run(id)
   try{
    const result=await engine.extract(readFileSync(file(id,'.image')),percent=>{
     db.prepare("UPDATE receipts SET progress=MAX(progress,?) WHERE id=? AND status='processing'").run(Math.min(99,Math.max(5,Math.round(percent))),id)
    })
    const success=result.text.trim().length>=8&&result.confidence>=35
    const parsed=parseReceipt(result.text,success?result.confidence:0,success?result.lineConfidence:undefined)
    transaction(()=>{
     const saved=db.prepare("UPDATE receipts SET status=?,progress=100,outcome=?,confidence=?,duration=?,text=?,fields=?,warnings=? WHERE id=? AND status='processing'")
      .run(success?'review':'failed',success?'success':'failed',result.confidence,result.durationMs,result.text,json(parsed.fields),json(success?parsed.warnings:['ocr_unreadable',...parsed.warnings]),id)
     if(saved.changes)db.prepare('INSERT INTO ocr_runs VALUES (?,?,?,?,?,?)').run(randomUUID(),id,Date.now(),success?'success':'failed',result.confidence,result.durationMs)
    })
   }catch{
    transaction(()=>{
     const duration=Date.now()-start
     const saved=db.prepare("UPDATE receipts SET status='failed',progress=100,outcome='failed',duration=?,warnings=? WHERE id=? AND status='processing'").run(duration,json(['ocr_unavailable']),id)
     if(saved.changes)db.prepare('INSERT INTO ocr_runs VALUES (?,?,?,?,?,?)').run(randomUUID(),id,Date.now(),'failed',null,duration)
    })
   }
  }
 }
 for(const row of db.prepare("SELECT id FROM receipts WHERE status='queued' ORDER BY created").all())queue.push(String(row.id))
 start()
 const attempts=new Map<string,{started:number;count:number}>()
 function throttle(tenant:string){
  const now=Date.now()
  for(const [key,entry] of attempts)if(now-entry.started>=60_000)attempts.delete(key)
  const attempt=attempts.get(tenant)??{started:now,count:0}
  if(attempt.count>=10||queue.length>=30)throw new ReceiptRateLimit()
  attempt.count++;attempts.set(tenant,attempt)
 }
 function remove(row:Row,action:string,actor:string){
  // Unlink private files first so a failed deletion is safe to retry.
  for(const extension of ['.image','.png'])rmSync(file(row.id,extension),{force:true})
  transaction(()=>{db.prepare('DELETE FROM receipts WHERE id=?').run(row.id);cleanCustomers();audit(row.tenant,row.id,action,actor)})
 }
 function associate(row:Row,fields:ReceiptFields){
  if(!fields.phone&&!fields.name&&!fields.address)return {customer:null,address:null}
  const match=fields.phone?db.prepare('SELECT id FROM customers WHERE tenant=? AND phone=?').get(row.tenant,fields.phone):undefined
  const customer=String(match?.id??randomUUID())
  db.prepare('INSERT OR IGNORE INTO customers VALUES (?,?,?,?,?)').run(customer,row.tenant,fields.phone,fields.name,row.created)
  db.prepare('INSERT OR IGNORE INTO relationships VALUES (?,?,?)').run(customer,row.tenant,Date.now())
  if(!fields.address)return {customer,address:null}
  const normalized=normalizedAddress(fields.address)
  const existing=db.prepare('SELECT id FROM addresses WHERE customer_id=? AND normalized=?').get(customer,normalized)
  const address=String(existing?.id??randomUUID())
  db.prepare('INSERT OR IGNORE INTO addresses VALUES (?,?,?,?)').run(address,customer,normalized,fields.address)
  return {customer,address}
 }
 return {
  async close(){closed=true;await task;await engine.close?.();db.close()},
  async idle(){while(task)await task},
  purge(now=Date.now()){
   const expired=db.prepare('SELECT * FROM receipts WHERE created<=?').all(now-retention*day) as Row[]
   for(const row of expired)remove(row,'expired','system')
   const exists=db.prepare('SELECT 1 FROM receipts WHERE id=?')
   for(const name of readdirSync(root)){
    const match=/^([0-9a-f-]+)\.(?:image|png)$/i.exec(name)
    if(match&&uuid.test(match[1])&&!exists.get(match[1])){
     const candidate=join(root,name)
     if(statSync(candidate).mtimeMs<=now-retention*day)rmSync(candidate,{force:true})
    }
   }
   db.prepare('DELETE FROM audit WHERE at<=?').run(now-90*day)
   db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  },
  async upload(tenant:string,data:string){
   throttle(tenant)
   const {bytes,preview}=await decodeReceipt(data)
   const hash=createHash('sha256').update(bytes).digest('hex')
   const existing=db.prepare('SELECT * FROM receipts WHERE tenant=? AND hash=?').get(tenant,hash) as Row|undefined
   if(existing){audit(tenant,existing.id,'duplicate','restaurant');return summarize(existing)}
   if(queue.length>=30)throw new ReceiptRateLimit()
   const id=randomUUID()
   try{
    writeFileSync(file(id,'.image'),bytes,{flag:'wx'})
    writeFileSync(file(id,'.png'),preview,{flag:'wx'})
    transaction(()=>{
     db.prepare("INSERT INTO receipts(id,tenant,hash,created,status) VALUES(?,?,?,?,'queued')").run(id,tenant,hash,Date.now())
     audit(tenant,id,'upload_authorized','restaurant')
    })
   }catch(error){
    rmSync(file(id,'.image'),{force:true});rmSync(file(id,'.png'),{force:true});throw error
   }
   queue.push(id);start()
   return summarize(find(tenant,id))
  },
  approvedFields(tenant:string,id:string){
   const row=find(tenant,id)
   return row.status==='approved'&&row.corrected?parse<ReceiptFields>(row.corrected):null
  },
  fingerprint(tenant:string,id:string){return find(tenant,id).hash},
  autoApprove(tenant:string,id:string,required:('food'|'coordinates')[]=[]){
   const row=find(tenant,id)
   const minimum=Number(process.env.ALALAMIA_OCR_AUTO_CONFIDENCE??90)
   if(row.status!=='review'||!(minimum>=50&&minimum<=100)||(row.confidence??0)<minimum)return
   const fields=extraction(row)
   const reliable=(field:ExtractedFields['phone'])=>field.value!==null&&(field.confidence??0)>=minimum
   const prepaid=fields.payment.value==='prepaid'
   const payment=prepaid?reliable(fields.payment)&&(!fields.cod.raw||fields.cod.value==='0.00'):reliable(fields.cod)
   if(reliable(fields.phone)&&reliable(fields.address)&&payment&&required.every(field=>reliable(fields[field]))){
    this.review(tenant,id,'approve',fieldValues(fields),'automatic')
   }
  },
  status(tenant:string,id:string){return summarize(find(tenant,id))},
  detail(tenant:string,id:string,actor:string):ReceiptDetail{
   const r=find(tenant,id)
   audit(tenant,id,'read_extraction',actor)
   const history=db.prepare('SELECT action,actor,at,before,after FROM reviews WHERE receipt_id=? ORDER BY at,rowid').all(id)
   return {...summarize(r),text:r.text,fields:extraction(r),warnings:parse<string[]>(r.warnings),corrected:r.corrected?parse<ReceiptFields>(r.corrected):null,
    history:history.map(h=>({action:String(h.action),actor:String(h.actor),at:Number(h.at),before:h.before?parse<ReceiptFields>(String(h.before)):null,after:h.after?parse<ReceiptFields>(String(h.after)):null})),
    imageAvailable:existsSync(file(id,'.image'))}
  },
  async image(tenant:string,id:string,actor:string){
   find(tenant,id)
   const path=file(id,'.png')
   const original=file(id,'.image')
   if(!existsSync(original))throw Error('Receipt unavailable')
   const bytes=existsSync(path)?undefined:readFileSync(original)
   const image=bytes?(await decodeReceipt('data:image/'+legacyFormat(bytes)+';base64,'+bytes.toString('base64'))).preview:readFileSync(path)
   audit(tenant,id,'read_image',actor)
   return image
  },
  review(tenant:string,id:string,action:'approve'|'correct'|'reject',values:unknown,actor:string){
   const r=find(tenant,id)
   if(r.order_id)throw Error('An ordered receipt cannot be changed')
   if(r.status==='queued'||r.status==='processing')throw Error('Wait for OCR to finish')
   const before=r.corrected?parse<ReceiptFields>(r.corrected):fieldValues(extraction(r))
   const after=action==='reject'?null:reviewFields(values??before)
   if(action==='approve'&&after&&!Object.values(after).some(Boolean))throw Error('Confirm at least one receipt field before approval')
   return transaction(()=>{
    db.prepare('INSERT INTO reviews VALUES (?,?,?,?,?,?,?)').run(randomUUID(),id,action,actor,Date.now(),json(before),after?json(after):null)
    const {customer,address}=action==='approve'&&after?associate(r,after):{customer:null,address:null}
    db.prepare('UPDATE receipts SET status=?,corrected=?,customer_id=?,address_id=? WHERE id=?').run(action==='approve'?'approved':action==='reject'?'rejected':'review',after?json(after):null,customer,address,id)
    cleanCustomers();audit(tenant,id,action,actor)
    return summarize(find(tenant,id))
   })
  },
  retry(tenant:string,id:string,actor:string){
   const r=find(tenant,id)
   if(r.order_id||!['failed','review','rejected'].includes(r.status)||!existsSync(file(id,'.image')))throw Error('Receipt cannot be retried')
   throttle(tenant)
   db.prepare("UPDATE receipts SET status='queued',progress=0,outcome=NULL,confidence=NULL,duration=NULL,text='',fields='{}',warnings='[]' WHERE id=?").run(id)
   audit(tenant,id,'retry',actor)
   queue.push(id);start()
   return summarize(find(tenant,id))
  },
  authorize(tenant:string,id:string){
   if(find(tenant,id).status!=='approved')throw Error('Receipt requires approval')
  },
  deliveryContact(tenant:string,id:string,orderId:string){
   const row=db.prepare("SELECT corrected FROM receipts WHERE tenant=? AND id=? AND order_id=? AND status='approved'").get(tenant,id,orderId)
   if(!row?.corrected)return null
   const {name,phone,address,coordinates}=parse<ReceiptFields>(String(row.corrected))
   audit(tenant,id,'read_delivery_contact','assigned_rider')
   return {name,phone,address,coordinates}
  },
  link(tenant:string,id:string,orderId:string){
   const r=find(tenant,id)
   if(r.order_id===orderId)return
   if(r.status!=='approved'||r.order_id)throw Error('Receipt cannot be linked')
   transaction(()=>{
    db.prepare('UPDATE receipts SET order_id=? WHERE id=?').run(orderId,id)
    audit(tenant,id,'order_linked','dispatch')
   })
  },
  delete(tenant:string,id:string,actor:string){
   const r=find(tenant,id)
   if(r.status==='processing'||r.status==='queued')throw Error('Wait for processing to finish')
   remove(r,'deleted',actor)
  },
  history(from:number,to:number,query:string,tenant?:string){
   const needle=query.trim().toLowerCase()
   return (db.prepare('SELECT * FROM receipts WHERE created>=? AND created<? ORDER BY created DESC').all(from,to) as Row[])
    .filter(r=>(!tenant||r.tenant===tenant)&&[r.id,r.status,r.tenant,r.order_id].some(value=>value?.toLowerCase().includes(needle))).slice(0,200).map(summarize)
  },
  lookup(tenant:string,phone:string){
   const customer=db.prepare('SELECT c.id,c.name,c.phone FROM customers c JOIN relationships r ON c.id=r.customer_id AND c.tenant=r.tenant WHERE r.tenant=? AND c.phone=?').get(tenant,phone) as {id:string;name:string|null;phone:string}|undefined
   audit(tenant,String(customer?.id??''),'customer_lookup','reviewer')
   if(!customer)return null
   return {...customer,addresses:db.prepare('SELECT id,address FROM addresses WHERE customer_id=?').all(customer.id) as {id:string;address:string}[]}
  },
  analytics(from=0,to=Number.MAX_SAFE_INTEGER):CustomerAnalytics{
   const result=db.prepare('SELECT * FROM receipts WHERE created>=? AND created<?').all(from,to) as Row[]
   const customers=new Map<string,number>(),areas=new Map<string,number>()
   const restaurants=new Map<string,{id:string;receipts:number;approved:number;customers:Set<string>}>()
   let reviewedFields=0,unchangedFields=0
   const areaWords=['Nasr City','Maadi','Heliopolis','New Cairo','Zamalek','Dokki','Giza','Downtown','مدينة نصر','المعادي','مصر الجديدة','القاهرة الجديدة','الزمالك','الدقي','الجيزة','وسط البلد']
   for(const r of result){
    const stats=restaurants.get(r.tenant)??{id:r.tenant,receipts:0,approved:0,customers:new Set<string>()}
    stats.receipts++
    if(r.status==='approved')stats.approved++
    if(r.customer_id){stats.customers.add(r.customer_id);customers.set(r.customer_id,(customers.get(r.customer_id)??0)+(r.order_id?1:0))}
    if(r.status==='approved'&&r.corrected){
     const corrected=parse<ReceiptFields>(r.corrected),original=fieldValues(extraction(r))
     for(const key of receiptFields)if(corrected[key]!==null||original[key]!==null){reviewedFields++;if(corrected[key]===original[key])unchangedFields++}
     const area=r.order_id&&areaWords.find(word=>corrected.address?.toLowerCase().includes(word.toLowerCase()))
     if(area)areas.set(area,(areas.get(area)??0)+1)
    }
    restaurants.set(r.tenant,stats)
   }
   const history=db.prepare('SELECT MIN(created) AS first,COUNT(*) AS prior FROM receipts WHERE customer_id=? AND created<?')
   let newCustomers=0,returningCustomers=0
   for(const id of customers.keys()){
    const previous=history.get(id,to)
    if(Number(previous?.first)>=from)newCustomers++
    if(Number(previous?.prior)>1)returningCustomers++
   }
   const frequency=new Map<number,number>()
   for(const count of customers.values())frequency.set(count,(frequency.get(count)??0)+1)
   return {customers:customers.size,newCustomers,returningCustomers,receipts:result.length,
    review:result.filter(r=>r.status==='review'||r.status==='failed').length,ready:result.filter(r=>r.status==='approved').length,
    successful:result.filter(r=>r.outcome==='success').length,failed:result.filter(r=>r.outcome==='failed').length,reviewedFields,unchangedFields,
    frequency:[...frequency].sort(([a],[b])=>a-b).map(([orders,customers])=>({orders,customers})),
    areas:[...areas].filter(([,orders])=>orders>=3).sort((a,b)=>b[1]-a[1]).map(([area,orders])=>({area,orders})),
    restaurants:[...restaurants.values()].map(r=>({...r,customers:r.customers.size}))}
  }
 }
}
export class ReceiptRateLimit extends Error {
 constructor(){super('Receipt processing limit reached. Try again in a minute.')}
}
function legacyFormat(image:Buffer){
 if(image[0]===255&&image[1]===216)return 'jpeg'
 return image.toString('ascii',0,4)==='RIFF'?'webp':'png'
}
export type ReceiptAnalytics=Pick<ReturnType<typeof receiptService>,'analytics'|'history'>
