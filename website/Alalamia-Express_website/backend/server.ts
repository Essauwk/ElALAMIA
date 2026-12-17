import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import {createServer as createHttpsServer} from 'node:https'
import {isIPv4} from 'node:net'
import {randomUUID,timingSafeEqual} from 'node:crypto'
import {mkdirSync,readFileSync} from 'node:fs'
import {openOperations} from './operations-store.ts'
import {openPostgresOperations} from './postgres-operations.ts'
import {collectCash,pickRule,positiveMinor,priceReceipt,retryPendingDeliveries,updateFinancialRequest} from './finance.ts'
import {accountBalance,emptyFinance,financialReport,type FinancialRequest} from '../shared/finance.ts'
import {receiptService,ReceiptRateLimit,type ReceiptAnalytics} from '../receipt-service/service.ts'
import {extractSmartDraft,normalizePhone} from '../receipt-service/parser.ts'
import {riderDeliveryAction,riderSnapshot} from './rider.ts'
import {advance,endOrder,evaluateDispatch,respond,seed,tick} from './dispatch.ts'
import {finished,walletDetails,type Coordinate,type State,type Order} from '../shared/model.ts'
import {distance,inPolygon,isCoordinate,online,validPolygon} from '../shared/geo.ts'
import {parseCoordinatePair} from '../shared/coordinate-paste.ts'
import {refreshTracking,trackingView,updateLocation} from './tracking.ts'
import {migrateGeography,demoLocation} from './geography.ts'
import {attachRealtime} from './realtime.ts'
import {deriveNotices} from './notifications.ts'
import {isStaffRole,permits,staffRole as configuredStaffRole,type StaffRole} from './staff.ts'
import {developmentWhatsAppOutbox,googleRoutesProvider,pendingOfferPush,straightLineEta} from './integrations.ts'
import {statementWorkbook} from './statement-workbook.ts'
import {createEnrollment,emptyMobileAuth,findSession,hashPassword,issueSession,tokenHash,validPassword,type MobileAuth} from './mobile-auth.ts'
import {parseExpenseDocument,readExpenseDocument,storeExpenseDocument} from './expense-document.ts'
import {attachFlutterWebSocket,handleFlutterRequest,type DevOptions,type FlutterBridgeDeps} from './flutter-courier.ts'
import {handleStaticSite} from './static-site.ts'

type Data=Record<string,unknown>
type Store=State & {codes:Record<string,string>;mobileAuth?:MobileAuth;restaurantAuth?:MobileAuth;mobileActions?:{riderId:string;key:string;fingerprint:string;at:number}[];
 staffAuth?:MobileAuth;staffAccounts?:{id:string;role:StaffRole}[];securityAudit?:{actor:string;action:string;reference:string;at:number}[];
 offerPushAcks?:{id:string;expiresAt:number}[];devOptions?:DevOptions}
const root=process.env.ALALAMIA_DATA_DIR??'.runtime'
mkdirSync(root,{recursive:true})
const initialize=(legacy?:string):Store=>legacy
 ?migrateGeography(JSON.parse(legacy) as Store)
 :{...seed(),codes:{'REST-01':randomUUID()}}
const databaseUrl=process.env.ALALAMIA_DATABASE_URL??process.env.DATABASE_URL
const operations=databaseUrl?await openPostgresOperations(databaseUrl,initialize):await openOperations(root,initialize)
let state=operations.initial
const demoFinance=process.env.NODE_ENV!=='production'&&process.env.ALALAMIA_DEMO_FINANCE==='1'
const financeKey=process.env.ALALAMIA_FINANCE_KEY??''
const receipts=receiptService(root+'/receipts',{retentionDays:Number(process.env.ALALAMIA_RECEIPT_RETENTION_DAYS??7)})
const analytics:ReceiptAnalytics=receipts
const reviewerKey=process.env.ALALAMIA_RECEIPT_REVIEW_KEY??''
const key=process.env.ALALAMIA_ADMIN_KEY??randomUUID()
const riderTokens:Record<string,string>=JSON.parse(process.env.ALALAMIA_RIDER_TOKENS??'{}')
const routeKey=process.env.ALALAMIA_GOOGLE_ROUTES_KEY
const routeProvider=routeKey?googleRoutesProvider(routeKey):undefined
const routeAttempts=new Map<string,number>()
function allowedAdminOrigin(origin:string|undefined,host?:string){
 if(origin===undefined||origin==='http://127.0.0.1:5173'||origin==='http://localhost:5173'||origin===process.env.ALALAMIA_ADMIN_ORIGIN)return true
 if(host&&(origin==='https://'+host||origin==='http://'+host))return true
 return false
}
let committing=false
let writeQueue:Promise<void>=Promise.resolve()
async function save(next:Store){
 if(!operations.healthy())throw new HttpError(503,'Operations database unavailable')
 const previous=writeQueue
 let release!:()=>void
 writeQueue=new Promise<void>(resolve=>{release=resolve})
 await previous
 committing=true
 try{
  if(!operations.healthy())throw new HttpError(503,'Operations database unavailable')
  deriveNotices(next,state,Date.now())
  const pending:unknown=operations.save(next)
  if(pending instanceof Promise)await pending
  state=next
 }catch(error){
  if(!operations.healthy())throw new HttpError(503,'Operations database unavailable')
  throw error
 }finally{
  committing=false
  release()
 }
}
function auditChange(next:Store,actor:string,action:string,reference:string){
 (next.securityAudit??=[]).push({actor,action,reference,at:Date.now()})
}
receipts.purge()
const deliveryTimer=setInterval(async()=>{
 if(committing)return
 try{
  await processReceiptRequests()
  const next=structuredClone(state)
  const now=Date.now()
  const tracked=refreshTracking(next,now)
  const dispatched=tick(next,now)
  const posted=retryPendingDeliveries(next)
  if(dispatched||tracked||posted||deriveNotices(next,state,now))await save(next)
  publish()
 }catch(e){console.error(e)}
},1000).unref()
const receiptTimer=setInterval(()=>{try{receipts.purge()}catch(e){console.error(e)}},60_000).unref()
function equal(a:string,b:string){
 const x=Buffer.from(a),y=Buffer.from(b)
 return x.length===y.length&&timingSafeEqual(x,y)
}
class HttpError extends Error {
 readonly status:number
 constructor(status:number,message:string){super(message);this.status=status}
}
async function parse(req:IncomingMessage):Promise<Data>{
 const chunks:Buffer[]=[]
 let size=0
 for await(const chunk of req){
  size+=chunk.length
  if(size>5_700_000)throw new HttpError(413,'Request too large')
  chunks.push(chunk)
 }
 const value:unknown=JSON.parse(Buffer.concat(chunks).toString()||'{}')
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Expected an object')
 return value as Data
}
function str(d:Data,k:string){
 const v=d[k]
 if(typeof v!=='string'||!v.trim())throw Error('Required: '+k)
 return v.trim()
}
function num(d:Data,k:string){
 const v=d[k]
 if(typeof v!=='number'||!Number.isFinite(v))throw Error('Invalid number: '+k)
 return v
}
function bool(d:Data,k:string){
 const v=d[k]
 if(typeof v!=='boolean')throw Error('Expected boolean: '+k)
 return v
}
function dateRange(url:URL){
 const from=Number(url.searchParams.get('from')??0),to=Number(url.searchParams.get('to')??Number.MAX_SAFE_INTEGER)
 if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||from>=to)throw Error('Invalid date range')
 return [from,to] as const
}
function upsert<T extends {id:string}>(items:T[],item:T){
 const i=items.findIndex(x=>x.id===item.id)
 if(i<0)items.push(item)
 else items[i]=item
}
function publicOrder({id,created,status,estimate,pickedUp,delivered,actual,pickupVerifiedAt}:Order){
 return {id,created,status,estimate,pickedUp,delivered,actual,pickupVerifiedAt}
}
function newPickupCode(){
 return String(Math.floor(1000+Math.random()*9000))
}
const {NODE_ENV}=process.env
const simulator=NODE_ENV!=='production'
const simulatorKey=process.env.ALALAMIA_SIMULATOR_KEY??randomUUID()
const demoIds=new Set(seed().riders.map(r=>r.id))
const sessions=new Map<string,{id:string;expires:number}>()
const mobileAttempts=new Map<string,{count:number;until:number}>()
function demoOrigin(origin:string|undefined){
 return origin===undefined||origin==='http://127.0.0.1:5175'||origin==='http://localhost:5175'||origin===process.env.ALALAMIA_SIMULATOR_ORIGIN
}
function snapshot(){
 const {riders,restaurants,zones,shifts,entries,orders,trackingEvents,customers,opsSettings}=state
 return {riders,restaurants,zones,shifts,entries,orders,trackingEvents,customers:customers??[],opsSettings:opsSettings??{deliveryGeofenceMeters:250,enforceDeliveryGeofence:process.env.NODE_ENV==='production',pickupGeofenceMeters:250,enforcePickupGeofence:process.env.NODE_ENV==='production'},finance:state.finance,notices:state.notices,noticeReadThrough:state.noticeReadThrough,simulator}
}
function limitedSnapshot(){
 const {riders,restaurants,zones,shifts,orders,trackingEvents,noticeReadThrough,customers,opsSettings}=state
 const debtLimitedRiders=riders.filter(rider=>walletDetails(state,rider.id).remainingMinor===0).map(rider=>rider.id)
 return {riders,restaurants,zones,shifts,entries:[],debtLimitedRiders,customers:customers??[],opsSettings:opsSettings??{deliveryGeofenceMeters:250,enforceDeliveryGeofence:process.env.NODE_ENV==='production',pickupGeofenceMeters:250,enforcePickupGeofence:process.env.NODE_ENV==='production'},orders:orders.map(({finance,receiptFingerprint,...order})=>{
  void finance;void receiptFingerprint
  return order
 }),trackingEvents,noticeReadThrough,simulator}
}
function tenant(token:string){
 return state.restaurants.find(r=>typeof state.codes[r.id]==='string'&&equal(state.codes[r.id],token))
}
function riderIdentity(token:string){
 const mobile=findSession(state.mobileAuth,token,Date.now())
 if(mobile&&state.riders.some(r=>r.id===mobile.riderId&&r.active))return {id:mobile.riderId,simulated:false}
 const dev=simulator?sessions.get(token):undefined
 if(dev&&dev.expires>Date.now()&&state.riders.some(r=>r.id===dev.id))return {id:dev.id,simulated:true}
 const rider=state.riders.find(r=>typeof riderTokens[r.id]==='string'&&riderTokens[r.id].length>=16&&equal(riderTokens[r.id],token))
 return rider?{id:rider.id,simulated:false}:undefined
}
function staffRole(token:string){
 const session=findSession(state.staffAuth,token,Date.now())
 return session?state.staffAccounts?.find(account=>account.id===session.riderId)?.role:configuredStaffRole(token)
}
function riderView(id:string,simulated:boolean){
 return riderSnapshot(state,id,Date.now(),simulated)
}
function track(next:State,id:string,data:Data,now:number,source:'gps'|'simulation'){
 const rider=next.riders.find(r=>r.id===id)
 if(!rider)throw Error('Unknown rider')
 if(data.action==='heartbeat'){
  rider.heartbeat=now
  rider.connected=true
  rider.gpsEnabled=bool(data,'gpsEnabled')
 }else if(data.action==='disconnect'){
  rider.connected=false
 }else if(data.action==='location'){
  updateLocation(rider,data,now,source)
 }else throw Error('Unknown tracking action')
 refreshTracking(next,now)
}
async function applyRiderTracking(id:string,data:Data,simulated:boolean){
 const next=structuredClone(state),now=Date.now()
 track(next,id,data,now,simulated?'simulation':'gps')
 tick(next,now)
 await save(next)
 publish()
 return riderView(id,simulated)
}
function change(s:Store,r:string,id:string|undefined,method:string,d:Data,now:number){
 if(r==='entries')throw new HttpError(403,'Use an authorized financial request')
 if(method==='DELETE'){
  if(r==='riders'){
   if(s.orders.some(o=>o.riderId===id||o.offer?.riderId===id)||s.shifts.some(x=>x.riderId===id)||s.entries.some(e=>e.riderId===id)||s.finance?.journal.some(e=>e.riderId===id))throw Error('Rider has order, shift or wallet history')
   s.riders=s.riders.filter(x=>x.id!==id)
  }else if(r==='restaurants'){
   if(s.orders.some(o=>o.restaurantId===id)||s.receiptRequests?.some(request=>request.restaurantId===id))throw Error('Restaurant has order or receipt history')
   s.restaurants=s.restaurants.filter(x=>x.id!==id)
   if(id)delete s.codes[id]
  }else if(r==='zones'){
   if([...s.riders,...s.restaurants].some(x=>x.zone===id))throw Error('Zone still has members')
   s.zones=s.zones.filter(x=>x.id!==id)
  }else throw new HttpError(404,'Unknown endpoint')
  return
 }
 if(method!=='POST'&&method!=='PUT')throw new HttpError(405,'Unsupported method')
 if(r==='riders'||r==='restaurants'){
  if(id&&!s[r].some(x=>x.id===id))throw Error('Unknown record')
  const base={id:id??(r==='riders'?'R-':'REST-')+randomUUID(),name:str(d,'name'),zone:str(d,'zone')}
  const zone=s.zones.find(z=>z.id===base.zone)
  if(!zone)throw Error('Unknown zone')
  if(r==='riders'){
   const active=bool(d,'active'),available=bool(d,'available'),debtLimit=num(d,'debtLimit')
   if(debtLimit<=0)throw Error('Debt limit must be positive')
   const previous=s.riders.find(rider=>rider.id===id)
   const rawUsername=typeof d.username==='string'?d.username.trim().toLowerCase():previous?.username
   const username=rawUsername||undefined
   if(username&&s.riders.some(rider=>rider.id!==base.id&&(rider.username?.toLowerCase()===username||rider.id.toLowerCase()===username)))throw Error('Username is already in use by another rider')
   const phone=typeof d.phone==='string'?d.phone.trim()||undefined:previous?.phone
   const visiblePassword=typeof d.password==='string'&&d.password.trim()?d.password.trim():previous?.visiblePassword
   upsert(s.riders,{...previous,...base,username,phone,...(visiblePassword?{visiblePassword}:{}),location:previous?.location??demoLocation(zone.polygon[0]),active,available:active&&available&&!s.orders.some(o=>o.riderId===id&&!finished(o)),debtLimit})
   if(!active&&s.mobileAuth){
    s.mobileAuth.sessions=s.mobileAuth.sessions.filter(row=>row.riderId!==base.id)
    s.mobileAuth.devices=s.mobileAuth.devices.filter(row=>row.riderId!==base.id)
   }
  }else{
   const {position,positionSource}=d
   if(!isCoordinate(position))throw Error('Select a valid restaurant location')
   if(positionSource!=='selected'&&positionSource!=='synthetic')throw Error('Invalid location source')
   const formattedAddress=str(d,'formattedAddress')
   if(formattedAddress.length>300)throw Error('Address must be 300 characters or fewer')
   const previous=s.restaurants.find(shop=>shop.id===base.id)
   const phone=typeof d.phone==='string'?d.phone.trim()||undefined:previous?.phone
   const rawUsername=typeof d.username==='string'?d.username.trim().toLowerCase():previous?.username
   const username=rawUsername||undefined
   if(username&&s.restaurants.some(shop=>shop.id!==base.id&&(shop.username?.toLowerCase()===username||shop.id.toLowerCase()===username)))throw Error('اسم المستخدم مستخدم لمطعم آخر بالفعل')
   const visiblePassword=typeof d.password==='string'&&d.password.trim()?d.password.trim():previous?.visiblePassword
   const parsePct=(v:unknown,fallback?:number)=>{
    if(v===undefined||v===null||v==='')return fallback
    const n=Number(v)
    if(!Number.isFinite(n)||n<0||n>100)throw Error('النسبة المئوية يجب أن تكون بين 0 و 100')
    return Math.round(n*100)/100
   }
   let companySharePercent=parsePct(d.companySharePercent,previous?.companySharePercent)
   let riderSharePercent=parsePct(d.riderSharePercent,previous?.riderSharePercent)
   if(companySharePercent!==undefined&&riderSharePercent===undefined)riderSharePercent=Math.round((100-companySharePercent)*100)/100
   else if(riderSharePercent!==undefined&&companySharePercent===undefined)companySharePercent=Math.round((100-riderSharePercent)*100)/100
   if(companySharePercent!==undefined&&riderSharePercent!==undefined&&companySharePercent+riderSharePercent>100.01){
    throw Error('مجموع نسبة الشركة ونسبة المندوب لا يمكن أن يتعدى 100%')
   }
   const parseNonNeg=(v:unknown,fallback?:number)=>{
    if(v===undefined||v===null||v==='')return fallback
    const n=Number(v)
    if(!Number.isFinite(n)||n<0||n>10000)throw Error('قيمة غير صالحة')
    return Math.round(n*100)/100
   }
   const baseIncludedKm=parseNonNeg(d.baseIncludedKm,previous?.baseIncludedKm)
   const extraKmFee=parseNonNeg(d.extraKmFee,previous?.extraKmFee)
   const outOfZoneKmFee=parseNonNeg(d.outOfZoneKmFee,previous?.outOfZoneKmFee)
   const extraDeliveryMinutes=parseNonNeg(d.extraDeliveryMinutes,previous?.extraDeliveryMinutes)
   let logo=previous?.logo
   if(typeof d.logo==='string'){
    const trimmed=d.logo.trim()
    if(!trimmed)logo=undefined
    else if(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)&&trimmed.length<=400_000)logo=trimmed
    else throw Error('Invalid restaurant logo image')
   }
   upsert(s.restaurants,{...base,position:{lat:position.lat,lng:position.lng},formattedAddress,positionSource,...(phone?{phone}:{}),...(username?{username}:{}),...(visiblePassword?{visiblePassword}:{}),...(companySharePercent!==undefined?{companySharePercent}:{}),...(riderSharePercent!==undefined?{riderSharePercent}:{}),...(baseIncludedKm!==undefined?{baseIncludedKm}:{}),...(extraKmFee!==undefined?{extraKmFee}:{}),...(outOfZoneKmFee!==undefined?{outOfZoneKmFee}:{}),...(extraDeliveryMinutes!==undefined?{extraDeliveryMinutes}:{}),...(logo?{logo}:{})})
   s.codes[base.id]??=randomUUID()
  }
 }else if(r==='zones'){
  if(id&&!s.zones.some(z=>z.id===id))throw Error('Unknown zone')
  const prior=s.zones.find(z=>z.id===id)
  const polygon=d.polygon??prior?.polygon
  if(!validPolygon(polygon))throw Error('Draw a non-intersecting polygon with 3–100 distinct vertices')
  const unchanged=prior?.polygon.length===polygon.length&&polygon.every((p,i)=>p.lat===prior.polygon[i].lat&&p.lng===prior.polygon[i].lng)
  upsert(s.zones,{id:id??'Z-'+randomUUID(),name:str(d,'name'),active:d.active===undefined?prior?.active??true:bool(d,'active'),polygon:polygon.map(({lat,lng})=>({lat,lng})),positionSource:unchanged?prior.positionSource:'selected'})
 }else if(r==='notices'&&id==='read'){
  s.noticeReadThrough=now
 }else if(r==='cancel-order'&&id){
  const order=s.orders.find(item=>item.id===id)
  if(!order)throw new HttpError(404,'Order unavailable')
  endOrder(s,order,'cancelled',str(d,'reason'),now)
 }else if(r==='shifts'){
  const rider=s.riders.find(x=>x.id===str(d,'riderId'))
  if(!rider)throw Error('Unknown rider')
  const open=s.shifts.find(x=>x.riderId===rider.id&&!x.end)
  if(d.action==='start'&&!open&&rider.active){
   s.shifts.push({id:randomUUID(),riderId:rider.id,start:now})
   rider.available=!s.orders.some(o=>o.riderId===rider.id&&!finished(o))
  }else if(d.action==='end'&&open){
   if(s.orders.some(order=>order.riderId===rider.id&&!finished(order)))throw new HttpError(409,'Finish the active delivery before ending the shift')
   open.end=now;rider.available=false
  }
  else throw Error('Invalid shift action')
 }else if(r==='tracking'&&simulator&&id){
  track(s,id,d,now,'simulation')
 }else if(r==='simulate'&&simulator){
  const order=s.orders.find(o=>o.id===id)
  if(!order)throw Error('Unknown order')
  const action=str(d,'action')
  if(action==='accept'||action==='reject')respond(s,order,str(d,'riderId'),action==='accept',now)
  else if(action==='pickup'||action==='deliver')advance(s,order,action,now)
  else throw Error('Unknown simulation action')
 }else throw new HttpError(404,'Unknown endpoint')
}
async function createOrder(restaurantId:string,receiptId:string,now:number){
 const existing=state.orders.find(o=>o.restaurantId===restaurantId&&o.receiptId===receiptId)
 if(existing){receipts.link(restaurantId,receiptId,existing.id);return existing}
 const receiptFingerprint=receipts.fingerprint(restaurantId,receiptId)
 const matching=state.orders.find(o=>o.restaurantId===restaurantId&&o.receiptFingerprint===receiptFingerprint)
 if(matching)return matching
 const approved=receipts.approvedFields(restaurantId,receiptId)
 const rule=pickRule(state,restaurantId,now,demoFinance)
 const finance=priceReceipt(rule,approved,state.restaurants.find(restaurant=>restaurant.id===restaurantId)?.position)
 if(rule&&!finance)throw Error('Receipt requires financial review')
 const next=structuredClone(state)
 const order:Order={id:'ORD-'+randomUUID(),restaurantId,receiptId,receiptFingerprint,pickupCode:newPickupCode(),created:now,status:'queued',events:[],
  ...(finance?{finance}:{financialStatus:'unconfigured'})}
 next.orders.push(order)
 await save(next)
 receipts.link(restaurantId,receiptId,order.id)
 return order
}
async function processReceiptRequests(){
 for(const {restaurantId,receiptId} of state.receiptRequests??[]){
  try{
   const now=Date.now()
   const rule=pickRule(state,restaurantId,now,demoFinance)
   const required:('food'|'coordinates')[]=[]
   if(rule?.commissionBasisPoints)required.push('food')
   if(rule?.straightLineRateMinor)required.push('coordinates')
   receipts.autoApprove(restaurantId,receiptId,required)
   const fields=receipts.approvedFields(restaurantId,receiptId)
   if(!fields?.phone||!fields.address||(rule&&!priceReceipt(rule,fields,state.restaurants.find(restaurant=>restaurant.id===restaurantId)?.position))){
    const {status}=receipts.status(restaurantId,receiptId)
    const id=receiptId+':review'
    if((status==='review'||status==='failed'||status==='approved')&&!state.notices?.some(notice=>notice.id===id)){
     await save({...state,notices:[...(state.notices??[]),{id,kind:'receipt_review',reference:receiptId,at:Date.now()}]})
    }
    continue
   }
   await createOrder(restaurantId,receiptId,now)
   await save({...state,receiptRequests:state.receiptRequests?.filter(request=>request.receiptId!==receiptId)})
  }catch(error){
   if(error instanceof Error&&error.message==='Receipt unavailable'){
    await save({...state,receiptRequests:state.receiptRequests?.filter(request=>request.receiptId!==receiptId)})
   }else console.error('Receipt continuation failed',receiptId,error)
  }
 }
}
function extractCoordsFromText(text:string):Coordinate|undefined{
 const direct=parseCoordinatePair(text)
 if(direct)return direct
 const patterns=[
  /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
  /[?&](?:q|ll|destination)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
  /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/
 ]
 for(const re of patterns){
  const m=re.exec(text)
  if(m){
   const pt={lat:Number(m[1]),lng:Number(m[2])}
   if(isCoordinate(pt))return pt
  }
 }
 return undefined
}
async function resolveCustomerLocation(mapsLink?:string|null,coordinates?:string|null,address?:string|null):Promise<{location?:Coordinate;mapsLink?:string}>{
 const cleanLink=mapsLink?.trim()||undefined
 let location=coordinates?extractCoordsFromText(coordinates):undefined
 if(!location&&cleanLink){
  location=extractCoordsFromText(cleanLink)
  if(!location&&/^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/maps)\//i.test(cleanLink)){
   try{
    const res=await fetch(cleanLink,{method:'GET',redirect:'follow',signal:AbortSignal.timeout(4000)})
    location=extractCoordsFromText(res.url)
    if(!location){
     const html=await res.text()
     location=extractCoordsFromText(html.slice(0,20_000))
    }
   }catch{/* ignore network error */}
  }
 }
 if(!location&&address?.trim()){
  try{
   const res=await fetch('https://nominatim.openstreetmap.org/search?'+new URLSearchParams({q:address.trim(),format:'json',limit:'1',countrycodes:'eg'}),{
    headers:{'User-Agent':'AlalamiaExpress/1.0'},
    signal:AbortSignal.timeout(3500)
   })
   const rows=await res.json() as {lat?:string;lon?:string}[]
   if(rows[0]?.lat&&rows[0]?.lon){
    const pt={lat:Number(rows[0].lat),lng:Number(rows[0].lon)}
    if(isCoordinate(pt))location=pt
   }
  }catch{/* ignore geocoding timeout */}
 }
 return {location,mapsLink:cleanLink}
}
 async function estimateRoadTrip(from:Coordinate,to?:Coordinate,extraMinutes=0):Promise<{distanceKm?:number;estimatedMinutes:number}>{
  const extra=Math.max(0,Math.round(extraMinutes))
  if(!to)return {estimatedMinutes:15+extra}
  try{
   const res=await fetch(`https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false`,{signal:AbortSignal.timeout(2500)})
   const data=await res.json() as {routes?:{distance:number;duration:number}[]}
   const first=data.routes?.[0]
   if(first&&Number.isFinite(first.distance)&&Number.isFinite(first.duration)){
    return {
     distanceKm:Number((first.distance/1000).toFixed(2)),
     estimatedMinutes:Math.max(3,Math.round(first.duration/60))+extra
    }
   }
  }catch{/* fallback to road-adjusted straight line */}
  const km=Number(((distance(from,to)*1.25)/1000).toFixed(2))
  const mins=Math.max(4,Math.round((km/25)*60))+extra
  return {distanceKm:km,estimatedMinutes:mins}
 }
 function calcRiderMinor(restaurant:{riderSharePercent?:number;companySharePercent?:number},feeMinor:number){
  const pct=restaurant.riderSharePercent!==undefined
   ?restaurant.riderSharePercent
   :restaurant.companySharePercent!==undefined
    ?Math.max(0,100-restaurant.companySharePercent)
    :70
  return Math.round(feeMinor*(pct/100))
 }
 function calcOrderDistancePricing(s:Store,restaurant:{zone:string;baseIncludedKm?:number;extraKmFee?:number;outOfZoneKmFee?:number},baseFeeMinor:number,customerLocation?:Coordinate,distanceKm?:number){
  const zone=s.zones.find(z=>z.id===restaurant.zone)
  const outOfZoneDelivery=Boolean(customerLocation&&zone&&zone.polygon.length>=3&&!inPolygon(customerLocation,zone.polygon))
  const km=distanceKm??0
  const included=restaurant.baseIncludedKm??0
  const extraKm=Math.max(0,km-included)
  const rate=outOfZoneDelivery&&(restaurant.outOfZoneKmFee??0)>0
   ?(restaurant.outOfZoneKmFee??0)
   :(restaurant.extraKmFee??0)
  const extraKmChargeEgp=extraKm>0&&rate>0?Number((extraKm*rate).toFixed(2)):0
  const finalFeeMinor=baseFeeMinor+Math.round(extraKmChargeEgp*100)
  return {finalFeeMinor,extraKmChargeEgp,outOfZoneDelivery}
 }
 function saveCustomer(next:Store,restaurantId:string,info:{name?:string;phone?:string;address?:string;mapsLink?:string;location?:Coordinate},now:number){
 const rawPhone=info.phone?.trim()
 if(!rawPhone)return
 const cleanPhone=rawPhone.replace(/[\s()-]+/g,'')
 const list=next.customers??=[]
 const existing=list.find(c=>c.restaurantId===restaurantId&&c.phone.replace(/[\s()-]+/g,'')===cleanPhone)
 if(existing){
  if(info.name?.trim())existing.name=info.name.trim()
  if(info.address?.trim())existing.address=info.address.trim()
  if(info.mapsLink?.trim())existing.mapsLink=info.mapsLink.trim()
  if(info.location)existing.location=info.location
  existing.orderCount=(existing.orderCount??1)+1
  existing.lastOrderAt=now
 }else{
  list.push({
   id:'CUST-'+randomUUID().slice(0,8).toUpperCase(),
   restaurantId,
   name:info.name?.trim()||'عميل',
   phone:rawPhone,
   address:info.address?.trim()||'',
   mapsLink:info.mapsLink?.trim()||undefined,
   location:info.location,
   orderCount:1,
   lastOrderAt:now,
   createdAt:now
  })
 }
}
function requestView(restaurantId:string,receiptId:string){
 const order=state.orders.find(o=>o.restaurantId===restaurantId&&o.receiptId===receiptId)
 if(order)return {id:receiptId,status:'ordered',order:publicOrder(order)}
 const receipt=receipts.status(restaurantId,receiptId)
 return {id:receiptId,status:['failed','rejected'].includes(receipt.status)?'replace':'preparing'}
}
async function handleRequest(req:IncomingMessage,res:ServerResponse){
 const requestId=randomUUID()
 const started=Date.now()
 res.setHeader('X-Request-Id',requestId)
 if(process.env.ALALAMIA_REQUEST_LOG==='1')res.once('finish',()=>{
  console.log(JSON.stringify({event:'http.request',requestId,method:req.method,status:res.statusCode,durationMs:Date.now()-started}))
 })
 res.setHeader('Content-Type','application/json')
 res.setHeader('Cache-Control','no-store')
 const send=(status:number,data:unknown)=>{res.writeHead(status);res.end(JSON.stringify(data))}
 const sendImage=(image:Buffer)=>{res.writeHead(200,{'Content-Type':'image/png','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});res.end(image)}
 if(await handleFlutterRequest(req,res,flutterDeps))return
 if(handleStaticSite(req,res))return
 try{
  const url=new URL(req.url??'/','http://localhost')
  const path=url.pathname.split('/')
  const versioned=path[2]==='v1'
  const [,prefix,scope,resource,id,operation]=versioned?[...path.slice(0,2),...path.slice(3)]:path
  const method=req.method??'GET'
  if(prefix!=='api')throw new HttpError(404,'Unknown endpoint')
  if(scope==='health')return send(200,{ok:true})
  if(!versioned&&scope==='ready')return send(operations.healthy()?200:503,{ok:operations.healthy(),store:databaseUrl?'postgresql':'sqlite'})
  const token=String(req.headers.authorization??'').replace(/^Bearer /,'')
  if(!versioned&&scope==='dev-console'){
   const devAllowed=staffRole(token)==='owner'||equal(token,'mahmoud1911')||equal(token,'abdo04')
   if(!devAllowed)throw new HttpError(403,'كلمة مرور المطور غير صحيحة')
   const actor='dev-console:'+tokenHash(token).slice(0,12)
   if(method==='GET'&&resource==='overview'){
    return send(200,{
     store:databaseUrl?'postgresql':'sqlite',
     staffAccounts:(state.staffAccounts??[]).map(a=>({
      id:a.id,
      role:a.role,
      hasPassword:Boolean(state.staffAuth?.credentials.some(c=>c.riderId===a.id&&c.password)),
      activeSessions:(state.staffAuth?.sessions??[]).filter(s=>s.riderId===a.id&&s.refreshExpiresAt>Date.now()).length
     })),
     stats:{
      orders:state.orders.length,
      activeOrders:state.orders.filter(o=>!finished(o)).length,
      riders:state.riders.length,
      restaurants:state.restaurants.length,
      zones:state.zones.length,
      customers:(state.customers??[]).length,
      shifts:state.shifts.length,
      journal:(state.finance?.journal??[]).length
     }
    })
   }
   if(method==='POST'&&resource==='staff'){
    const data=await parse(req)
    const staffId=str(data,'staffId')
    const password=str(data,'password')
    const role=data.role
    if(!/^[a-zA-Z0-9._-]{2,100}$/.test(staffId))throw Error('معرّف الموظف يجب أن يكون حروف إنجليزية وأرقام فقط (مثال: ahmed_ops)')
    if(password.length<4)throw Error('كلمة المرور يجب أن تكون 4 أحرف على الأقل')
    if(!isStaffRole(role))throw Error('صلاحية غير صالحة')
    const hashed=await hashPassword(password,4)
    const next=structuredClone(state)
    const auth=next.staffAuth??=emptyMobileAuth()
    next.staffAccounts=(next.staffAccounts??[]).filter(a=>a.id!==staffId)
    next.staffAccounts.push({id:staffId,role})
    auth.credentials=auth.credentials.filter(c=>c.riderId!==staffId)
    auth.credentials.push({riderId:staffId,password:hashed})
    auditChange(next,actor,'dev-staff-upsert',staffId+':'+role)
    await save(next);publish()
    return send(200,{ok:true,id:staffId,role})
   }
   if(method==='DELETE'&&resource==='staff'&&id){
    const next=structuredClone(state)
    const auth=next.staffAuth??=emptyMobileAuth()
    next.staffAccounts=(next.staffAccounts??[]).filter(a=>a.id!==id)
    auth.credentials=auth.credentials.filter(c=>c.riderId!==id)
    auth.sessions=auth.sessions.filter(s=>s.riderId!==id)
    auditChange(next,actor,'dev-staff-delete',id)
    await save(next);publish()
    return send(200,{ok:true})
   }
   if(method==='POST'&&resource==='reset'){
    const data=await parse(req)
    const mode=data.mode
    if(mode!=='operations'&&mode!=='full')throw Error('Invalid reset mode')
    const next=structuredClone(state)
    next.orders=[]
    next.shifts=[]
    next.entries=[]
    next.trackingEvents=[]
    next.notices=[]
    next.receiptRequests=[]
    next.offerPushAcks=[]
    next.mobileActions=[]
    next.finance={...emptyFinance(),rules:mode==='operations'?(next.finance?.rules??[]):[]}
    if(mode==='operations'){
     for(const r of next.riders){
      r.available=true
      delete r.outsideSince
      delete r.presence
      delete r.zoneState
     }
    }else{
     next.riders=[]
     next.restaurants=[]
     next.zones=[]
     next.customers=[]
     next.codes={}
     next.mobileAuth=emptyMobileAuth()
    }
    auditChange(next,actor,'dev-db-reset',mode)
    await save(next);publish()
    return send(200,{ok:true,mode})
   }
   if(method==='GET'&&resource==='backup'){
    const stamp=new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')
    res.writeHead(200,{
     'Content-Type':'application/json; charset=utf-8',
     'Content-Disposition':`attachment; filename="alalamia-backup-${stamp}.json"`
    })
    return res.end(JSON.stringify(state,null,2))
   }
   if(method==='GET'&&resource==='full-data'){
    return send(200,{
     store:databaseUrl?'postgresql':'sqlite',
     opsSettings:state.opsSettings??{deliveryGeofenceMeters:250,enforceDeliveryGeofence:process.env.NODE_ENV==='production',pickupGeofenceMeters:250,enforcePickupGeofence:process.env.NODE_ENV==='production'},
     staffAccounts:(state.staffAccounts??[]).map(a=>({
      id:a.id,
      role:a.role,
      hasPassword:Boolean(state.staffAuth?.credentials.some(c=>c.riderId===a.id&&c.password)),
      activeSessions:(state.staffAuth?.sessions??[]).filter(s=>s.riderId===a.id&&s.refreshExpiresAt>Date.now()).length
     })),
     riders:state.riders.map(r=>{
      const wd=walletDetails(state,r.id)
      const totalKm=Number(state.orders.filter(o=>o.riderId===r.id&&o.status==='delivered').reduce((sum,o)=>sum+(o.actualDistanceKm||o.distanceKm||0),0).toFixed(2))
      const isOnline=state.shifts.some(s=>s.riderId===r.id&&s.end===undefined)
      return {...r,earnings:wd.earningsMinor/100,cashDue:wd.cashMinor/100,totalKm,onShift:isOnline}
     }),
     restaurants:state.restaurants.map(r=>({...r,accessCode:state.codes[r.id]??''})),
     zones:state.zones,
     orders:state.orders.slice(-200).reverse(),
     customers:(state.customers??[]).slice(-200).reverse(),
     journal:(state.finance?.journal??[]).slice(-80).reverse(),
     stats:{
      orders:state.orders.length,
      activeOrders:state.orders.filter(o=>!finished(o)).length,
      riders:state.riders.length,
      restaurants:state.restaurants.length,
      zones:state.zones.length,
      customers:(state.customers??[]).length,
      shifts:state.shifts.length,
      journal:(state.finance?.journal??[]).length
     }
    })
   }
   if(method==='POST'&&resource==='ops-settings'){
    const data=await parse(req)
    const next=structuredClone(state)
    const cur=next.opsSettings??{}
    if(data.deliveryGeofenceMeters!==undefined){
     const m=Number(data.deliveryGeofenceMeters)
     if(!Number.isFinite(m)||m<20||m>5000)throw Error('مسافة التسليم يجب أن تكون بين 20 و 5000 متر')
     cur.deliveryGeofenceMeters=Math.round(m)
    }
    if(typeof data.enforceDeliveryGeofence==='boolean')cur.enforceDeliveryGeofence=data.enforceDeliveryGeofence
    if(data.pickupGeofenceMeters!==undefined){
     const m=Number(data.pickupGeofenceMeters)
     if(!Number.isFinite(m)||m<20||m>5000)throw Error('مسافة الاستلام يجب أن تكون بين 20 و 5000 متر')
     cur.pickupGeofenceMeters=Math.round(m)
    }
    if(typeof data.enforcePickupGeofence==='boolean')cur.enforcePickupGeofence=data.enforcePickupGeofence
    next.opsSettings=cur
    auditChange(next,actor,'dev-ops-settings',JSON.stringify(cur))
    await save(next);publish()
    return send(200,{ok:true,opsSettings:cur})
   }
   if(method==='POST'&&resource==='restore'){
    const data=await parse(req)
    const payload=(data.backup&&typeof data.backup==='object'&&!Array.isArray(data.backup)?data.backup:data) as Partial<Store>
    if(!Array.isArray(payload.riders)||!Array.isArray(payload.restaurants)||!Array.isArray(payload.zones)||!Array.isArray(payload.orders)){
     throw Error('ملف النسخة الاحتياطية غير صالح — تأكد إنه ملف JSON تم تنزيله من النظام')
    }
    const next=structuredClone(payload) as Store
    next.codes=next.codes??{}
    next.shifts=Array.isArray(next.shifts)?next.shifts:[]
    next.entries=Array.isArray(next.entries)?next.entries:[]
    next.customers=Array.isArray(next.customers)?next.customers:[]
    next.staffAccounts=Array.isArray(next.staffAccounts)&&next.staffAccounts.length?next.staffAccounts:(state.staffAccounts??[])
    next.staffAuth=next.staffAuth?.credentials?.length?next.staffAuth:state.staffAuth
    auditChange(next,actor,'dev-db-restore','full')
    await save(next);publish()
    return send(200,{ok:true})
   }
   if(resource==='riders'&&id&&method==='PUT'){
    const data=await parse(req)
    const next=structuredClone(state)
    const rider=next.riders.find(r=>r.id===id)
    if(!rider)throw new HttpError(404,'المندوب غير موجود')
    if(typeof data.name==='string'&&data.name.trim())rider.name=data.name.trim()
    if(typeof data.phone==='string')rider.phone=data.phone.trim()||undefined
    if(typeof data.username==='string')rider.username=data.username.trim().toLowerCase()||undefined
    if(typeof data.zone==='string'&&next.zones.some(z=>z.id===data.zone))rider.zone=data.zone
    if(data.debtLimit!==undefined&&Number.isFinite(Number(data.debtLimit))&&Number(data.debtLimit)>0)rider.debtLimit=Number(data.debtLimit)
    if(typeof data.active==='boolean')rider.active=data.active
    if(typeof data.available==='boolean')rider.available=data.available
    if(typeof data.password==='string'&&data.password.trim()){
     const pw=data.password.trim()
     rider.visiblePassword=pw
     const hashed=await hashPassword(pw,4)
     const auth=next.mobileAuth??=emptyMobileAuth()
     auth.credentials=auth.credentials.filter(c=>c.riderId!==id)
     auth.credentials.push({riderId:id,password:hashed})
    }
    auditChange(next,actor,'dev-rider-edit',id)
    await save(next);publish()
    return send(200,{ok:true,rider})
   }
   if(resource==='riders'&&id&&method==='DELETE'){
    const next=structuredClone(state)
    next.riders=next.riders.filter(r=>r.id!==id)
    if(next.mobileAuth){
     next.mobileAuth.credentials=next.mobileAuth.credentials.filter(c=>c.riderId!==id)
     next.mobileAuth.sessions=next.mobileAuth.sessions.filter(s=>s.riderId!==id)
     next.mobileAuth.devices=next.mobileAuth.devices.filter(d=>d.riderId!==id)
    }
    auditChange(next,actor,'dev-rider-force-delete',id)
    await save(next);publish()
    return send(200,{ok:true})
   }
   if(resource==='riders'&&id&&operation==='settle'&&method==='POST'){
    const next=structuredClone(state),now=Date.now()
    const rider=next.riders.find(r=>r.id===id)
    if(!rider)throw new HttpError(404,'المندوب غير موجود')
    const finance=next.finance??=emptyFinance()
    const details=walletDetails(next,id)
    if(details.cashMinor<=0)throw Error('لا توجد عهدة على المندوب للتصفير')
    const reqObj:FinancialRequest={id:'REM-'+randomUUID().slice(0,8).toUpperCase(),kind:'remittance',minor:details.cashMinor,reference:'DEV-'+id,reason:'تسوية عهدة مباشرة من لوحة المطور',partyId:id,created:now,updated:now,status:'pending'}
    finance.requests.push(reqObj)
    updateFinancialRequest(next,reqObj,'approve',now)
    updateFinancialRequest(next,reqObj,'post',now)
    auditChange(next,actor,'dev-rider-settle',id+':'+details.cashMinor)
    refreshTracking(next,now);tick(next,now);await save(next);publish()
    return send(200,{ok:true})
   }
   if(resource==='riders'&&id&&operation==='adjust'&&method==='POST'){
    const data=await parse(req),next=structuredClone(state),now=Date.now()
    const rider=next.riders.find(r=>r.id===id)
    if(!rider)throw new HttpError(404,'المندوب غير موجود')
    const kind=data.kind==='rider-deduction'?'rider-deduction':'rider-bonus'
    const amount=Number(data.amount)
    if(!Number.isFinite(amount)||amount<=0)throw Error('أدخل مبلغ صحيح أكبر من 0')
    const minor=Math.round(amount*100)
    const reason=typeof data.reason==='string'&&data.reason.trim()?data.reason.trim():(kind==='rider-bonus'?'مكافأة من لوحة المطور':'خصم من لوحة المطور')
    const finance=next.finance??=emptyFinance()
    const reqObj:FinancialRequest={id:'ADJ-'+randomUUID().slice(0,8).toUpperCase(),kind,minor,reference:'DEV-'+id,reason,partyId:id,created:now,updated:now,status:'pending'}
    finance.requests.push(reqObj)
    updateFinancialRequest(next,reqObj,'approve',now)
    updateFinancialRequest(next,reqObj,'post',now)
    auditChange(next,actor,'dev-rider-'+kind,id+':'+minor)
    await save(next);publish()
    return send(200,{ok:true})
   }
   if(resource==='riders'&&id&&operation==='shift'&&method==='POST'){
    const data=await parse(req),next=structuredClone(state),now=Date.now()
    const rider=next.riders.find(r=>r.id===id)
    if(!rider)throw new HttpError(404,'المندوب غير موجود')
    const action=data.action==='end'?'end':'start'
    change(next,'shifts',undefined,'POST',{riderId:id,action},now)
    rider.connected=action==='start'
    if(action==='start'){rider.heartbeat=now;rider.gpsEnabled=true;rider.available=true}
    auditChange(next,actor,'dev-rider-shift-'+action,id)
    refreshTracking(next,now);tick(next,now);await save(next);publish()
    return send(200,{ok:true})
   }
   if(resource==='restaurants'&&id&&operation==='rotate-code'&&method==='POST'){
    const next=structuredClone(state)
    if(!next.restaurants.some(r=>r.id===id))throw new HttpError(404,'المطعم غير موجود')
    next.codes[id]=randomUUID()
    auditChange(next,actor,'dev-rest-rotate-code',id)
    await save(next);publish()
    return send(200,{ok:true,code:next.codes[id]})
   }
   if(resource==='restaurants'&&id&&method==='PUT'){
    const data=await parse(req)
    const next=structuredClone(state)
    const rest=next.restaurants.find(r=>r.id===id)
    if(!rest)throw new HttpError(404,'المطعم غير موجود')
    if(typeof data.name==='string'&&data.name.trim())rest.name=data.name.trim()
    if(typeof data.phone==='string')rest.phone=data.phone.trim()||undefined
    if(typeof data.username==='string')rest.username=data.username.trim().toLowerCase()||undefined
    if(typeof data.formattedAddress==='string'&&data.formattedAddress.trim())rest.formattedAddress=data.formattedAddress.trim().slice(0,300)
    if(data.companySharePercent!==undefined&&data.companySharePercent!==''){
     const c=Number(data.companySharePercent)
     if(Number.isFinite(c)&&c>=0&&c<=100){rest.companySharePercent=c;rest.riderSharePercent=Math.round((100-c)*100)/100}
    }
    if(data.riderSharePercent!==undefined&&data.riderSharePercent!==''){
     const r=Number(data.riderSharePercent)
     if(Number.isFinite(r)&&r>=0&&r<=100){rest.riderSharePercent=r;if(data.companySharePercent===undefined||data.companySharePercent==='')rest.companySharePercent=Math.round((100-r)*100)/100}
    }
    if(data.baseIncludedKm!==undefined&&data.baseIncludedKm!==''&&Number.isFinite(Number(data.baseIncludedKm)))rest.baseIncludedKm=Math.max(0,Number(data.baseIncludedKm))
    if(data.extraKmFee!==undefined&&data.extraKmFee!==''&&Number.isFinite(Number(data.extraKmFee)))rest.extraKmFee=Math.max(0,Number(data.extraKmFee))
    if(data.outOfZoneKmFee!==undefined&&data.outOfZoneKmFee!==''&&Number.isFinite(Number(data.outOfZoneKmFee)))rest.outOfZoneKmFee=Math.max(0,Number(data.outOfZoneKmFee))
    if(data.extraDeliveryMinutes!==undefined&&data.extraDeliveryMinutes!==''&&Number.isFinite(Number(data.extraDeliveryMinutes)))rest.extraDeliveryMinutes=Math.max(0,Math.round(Number(data.extraDeliveryMinutes)))
    if(typeof data.password==='string'&&data.password.trim()){
     const pw=data.password.trim()
     rest.visiblePassword=pw
     const hashed=await hashPassword(pw,4)
     const auth=next.restaurantAuth??=emptyMobileAuth()
     auth.credentials=auth.credentials.filter(c=>c.riderId!==id)
     auth.credentials.push({riderId:id,password:hashed})
    }
    auditChange(next,actor,'dev-restaurant-edit',id)
    await save(next);publish()
    return send(200,{ok:true,restaurant:rest})
   }
   if(resource==='restaurants'&&id&&method==='DELETE'){
    const next=structuredClone(state)
    next.restaurants=next.restaurants.filter(r=>r.id!==id)
    delete next.codes[id]
    if(next.restaurantAuth){
     next.restaurantAuth.credentials=next.restaurantAuth.credentials.filter(c=>c.riderId!==id)
    }
    auditChange(next,actor,'dev-restaurant-force-delete',id)
    await save(next);publish()
    return send(200,{ok:true})
   }
   if(resource==='zones'&&id&&method==='DELETE'){
    const next=structuredClone(state)
    next.zones=next.zones.filter(z=>z.id!==id)
    auditChange(next,actor,'dev-zone-force-delete',id)
    await save(next);publish()
    return send(200,{ok:true})
   }
   if(resource==='customers'&&id&&method==='DELETE'){
    const next=structuredClone(state)
    next.customers=(next.customers??[]).filter(c=>c.id!==id)
    auditChange(next,actor,'dev-customer-delete',id)
    await save(next);publish()
    return send(200,{ok:true})
   }
   if(resource==='orders'&&id&&method==='PUT'){
    const data=await parse(req)
    const next=structuredClone(state),now=Date.now()
    const ord=next.orders.find(o=>o.id===id)
    if(!ord)throw new HttpError(404,'الطلب غير موجود')
    if(typeof data.riderId==='string'&&data.riderId.trim()){
     const rid=data.riderId.trim()
     const targetRider=next.riders.find(r=>r.id===rid)
     if(!targetRider)throw Error('المندوب غير موجود')
     if(ord.riderId&&ord.riderId!==targetRider.id){
      const oldRider=next.riders.find(r=>r.id===ord.riderId)
      if(oldRider)oldRider.available=true
     }
     ord.riderId=targetRider.id
     delete ord.offer
     if(ord.status==='queued'||ord.status==='offered'){
      ord.status='assigned'
      ord.acceptedAt??=now
     }
     if(!finished(ord))targetRider.available=false
    }
    if(data.pickupVerified===true&&!ord.pickupVerifiedAt)ord.pickupVerifiedAt=now
    if(data.distanceKm!==undefined&&Number.isFinite(Number(data.distanceKm)))ord.distanceKm=Number(data.distanceKm)
    if(data.actualDistanceKm!==undefined&&Number.isFinite(Number(data.actualDistanceKm)))ord.actualDistanceKm=Number(data.actualDistanceKm)
    if(data.deliveryFeeEgp!==undefined&&Number.isFinite(Number(data.deliveryFeeEgp))&&Number(data.deliveryFeeEgp)>0&&ord.financialStatus!=='posted'){
     const feeMinor=Math.round(Number(data.deliveryFeeEgp)*100)
     const rest=next.restaurants.find(r=>r.id===ord.restaurantId)
     const baseRule=ord.finance?.rule??pickRule(next,ord.restaurantId,now,true)!
     ord.finance={rule:{...baseRule,feeMinor,riderMinor:rest?calcRiderMinor(rest,feeMinor):Math.round(feeMinor*0.7),synthetic:false},codMinor:feeMinor}
    }
    const allowedStatuses=['queued','assigned','picked_up','delivered','cancelled','failed'] as const
    if(typeof data.status==='string'&&(allowedStatuses as readonly string[]).includes(data.status)&&data.status!==ord.status){
     const target=data.status as Order['status']
     if(target==='queued'){
      if(ord.riderId){const r=next.riders.find(x=>x.id===ord.riderId);if(r)r.available=true}
      delete ord.riderId;delete ord.offer;ord.status='queued'
     }else if(target==='assigned'){
      if(!ord.riderId)throw Error('اختر مندوب للطلب أولاً قبل تحويله إلى assigned')
      ord.status='assigned';ord.acceptedAt??=now
      const r=next.riders.find(x=>x.id===ord.riderId);if(r)r.available=false
     }else if(target==='picked_up'){
      if(!ord.riderId)throw Error('اختر مندوب للطلب أولاً')
      ord.pickupVerifiedAt??=now;ord.arrivedRestaurantAt??=now
      ord.status='assigned'
      advance(next,ord,'pickup',now)
     }else if(target==='delivered'){
      if(!ord.riderId)throw Error('اختر مندوب للطلب أولاً علشان أرباحه وعهدته تسمع عنده')
      ord.pickupVerifiedAt??=now;ord.arrivedRestaurantAt??=now;ord.pickedUp??=now;ord.arrivedCustomerAt??=now
      if(ord.status!=='picked_up')ord.status='picked_up'
      if(ord.finance&&ord.finance.codMinor>0&&ord.finance.collectedAt===undefined){
       collectCash(next,ord,now)
      }
      advance(next,ord,'deliver',now)
     }else if(target==='cancelled'||target==='failed'){
      endOrder(next,ord,target,String(data.reason||'إلغاء من لوحة المطور'),now)
     }
    }
    auditChange(next,actor,'dev-order-edit',id+':'+ord.status)
    refreshTracking(next,now);tick(next,now);await save(next);publish()
    return send(200,{ok:true,order:ord})
   }
   if(resource==='orders'&&id&&method==='DELETE'){
    const next=structuredClone(state)
    const target=next.orders.find(o=>o.id===id)
    if(target?.riderId&&!finished(target)){
     const r=next.riders.find(x=>x.id===target.riderId)
     if(r)r.available=true
    }
    next.orders=next.orders.filter(o=>o.id!==id)
    if(next.finance){
     next.finance.journal=next.finance.journal.filter(e=>e.reference!==id)
     next.finance.requests=next.finance.requests.filter(r=>r.partyId!==id&&r.reference!==id)
    }
    if(next.trackingEvents)next.trackingEvents=next.trackingEvents.filter(e=>e.orderId!==id)
    if(next.notices)next.notices=next.notices.filter(n=>n.reference!==id)
    auditChange(next,actor,'dev-order-force-delete',id)
    await save(next);publish()
    return send(200,{ok:true})
   }
   if(resource==='journal'&&id&&method==='DELETE'){
    const next=structuredClone(state)
    if(next.finance){
     next.finance.journal=next.finance.journal.filter(e=>e.id!==id)
    }
    auditChange(next,actor,'dev-journal-delete',id)
    await save(next);publish()
    return send(200,{ok:true})
   }
   if(resource==='clear-finance'&&method==='POST'){
    const next=structuredClone(state)
    next.entries=[]
    next.finance={...emptyFinance(),rules:next.finance?.rules??[]}
    auditChange(next,actor,'dev-clear-finance','all')
    await save(next);publish()
    return send(200,{ok:true})
   }
   throw new HttpError(404,'Unknown dev-console endpoint')
  }
  if(!versioned&&scope==='internal'&&resource==='mobile-offers'){
   const workerKey=process.env.ALALAMIA_PUSH_WORKER_KEY??''
   if(workerKey.length<32||!equal(workerKey,token))throw new HttpError(401,'Push worker authorization required')
   if(method==='GET'&&!id){
    const now=Date.now()
    const sent=new Set(state.offerPushAcks?.filter(row=>row.expiresAt>now).map(row=>row.id))
    return send(200,pendingOfferPush(state,state.mobileAuth,now).filter(job=>!sent.has(job.id)))
   }
   if(method==='POST'&&id==='ack'){
    const jobId=str(await parse(req),'jobId'),now=Date.now()
    const recent=(state.offerPushAcks??[]).filter(row=>row.expiresAt>now)
    if(recent.some(row=>row.id===jobId))return send(200,{ok:true})
    const job=pendingOfferPush(state,state.mobileAuth,now).find(candidate=>candidate.id===jobId)
    if(!job)throw new HttpError(409,'Offer push candidate expired or changed')
    await save({...state,offerPushAcks:[...recent,{id:jobId,expiresAt:job.expiresAt}]})
    return send(200,{ok:true})
   }
   throw new HttpError(404,'Unknown push worker endpoint')
  }
  if(versioned&&scope!=='rider')throw new HttpError(404,'Unknown mobile endpoint')
  const staffAuthScope=scope==='admin'&&!versioned
  if((versioned||staffAuthScope)&&resource==='auth'&&method==='POST'){
   if(staffAuthScope&&!allowedAdminOrigin(req.headers.origin,req.headers.host))throw new HttpError(403,'Admin origin is not allowed')
   const authKey=staffAuthScope?'staffAuth':'mobileAuth'
   const subjectKind=staffAuthScope?'staff':'rider'
   const active=(id:string)=>staffAuthScope?state.staffAccounts?.some(account=>account.id===id):state.riders.some(rider=>rider.id===id&&rider.active)
   const sessionView=(result:ReturnType<typeof issueSession>)=>{
    if(!staffAuthScope)return result
    const {riderId,...tokens}=result
    return {...tokens,staffId:riderId,role:state.staffAccounts?.find(account=>account.id===riderId)?.role}
   }
   const now=Date.now()
   const address=req.socket.remoteAddress??'unknown'
   if(id==='login'||id==='enroll'||id==='refresh'){
    for(const [source,window] of mobileAttempts)if(window.until<=now)mobileAttempts.delete(source)
    const window=mobileAttempts.get(address)??{count:0,until:now+60_000}
    if(window.count>=30)throw new HttpError(429,'Authentication rate limit exceeded')
    window.count++
    mobileAttempts.set(address,window)
   }
   const data=await parse(req)
   if(id==='refresh'||id==='logout'){
    const refresh=id==='refresh'
    const session=findSession(state[authKey],refresh?str(data,'refreshToken'):token,now,refresh)
    if(!session||!active(session.riderId))throw new HttpError(401,'Session expired or revoked')
    const next=structuredClone(state),auth=next[authKey]!
    if(refresh){
     const result=issueSession(auth,session.riderId,session.deviceId,now)
     await save(next)
     return send(200,sessionView(result))
    }
    auth.sessions=auth.sessions.filter(row=>row.accessHash!==session.accessHash)
    auth.devices=auth.devices.filter(row=>row.riderId!==session.riderId||row.deviceId!==session.deviceId)
    auditChange(next,session.riderId,subjectKind+'-logout',session.deviceId)
    await save(next);publish()
    return send(200,{ok:true})
   }
   if(id!=='login'&&id!=='enroll')throw new HttpError(404,'Unknown authentication action')
   const riderId=str(data,staffAuthScope?'staffId':'riderId'),deviceId=str(data,'deviceId')
   if(!/^[A-Za-z0-9._-]{1,100}$/.test(deviceId))throw Error('Invalid device identifier')
   if(typeof data.password!=='string')throw Error('Password required')
   const credential=state[authKey]?.credentials.find(row=>row.riderId===riderId)
   const enrollmentHash=id==='enroll'?tokenHash(str(data,'enrollmentCode')):undefined
   let password:string|undefined
   if(id==='enroll'){
    if(!credential?.enrollmentHash||credential.enrollmentHash!==enrollmentHash||(credential.enrollmentExpires??0)<=now)throw new HttpError(401,'Enrollment unavailable')
    password=await hashPassword(data.password)
   }else if(!await validPassword(data.password,credential?.password))throw new HttpError(401,'Invalid credentials')
   if(!active(riderId)||state[authKey]?.credentials.find(row=>row.riderId===riderId)?.[id==='enroll'?'enrollmentHash':'password']!==credential?.[id==='enroll'?'enrollmentHash':'password'])throw new HttpError(401,'Credentials changed')
   if(id==='enroll'&&(credential?.enrollmentExpires??0)<=Date.now())throw new HttpError(401,'Enrollment expired')
   const next=structuredClone(state),auth=next[authKey]!
   if(password){
    auth.credentials=auth.credentials.filter(row=>row.riderId!==riderId)
    auth.credentials.push({riderId,password})
   }
   const result=issueSession(auth,riderId,deviceId,Date.now())
   auditChange(next,riderId,subjectKind+(id==='enroll'?'-enrolled':'-login'),deviceId)
   await save(next)
   return send(200,sessionView(result))
  }
  if(scope==='admin'){
   if(!allowedAdminOrigin(req.headers.origin,req.headers.host))throw new HttpError(403,'Admin origin is not allowed')
   const role=staffRole(token)
   if(!role&&(token||!simulator||!equal(String(req.headers['x-local-admin']??''),key)))throw new HttpError(401,'Staff authentication required')
   const staffSession=findSession(state.staffAuth,token,Date.now())
   const actor=staffSession?'staff:'+staffSession.riderId:role?role+':'+tokenHash(token).slice(0,12):'local-admin'
   if(resource==='staff-enrollment'&&id&&(method==='POST'||method==='DELETE')){
    if(role!=='owner')throw new HttpError(403,'Owner authorization required')
    if(!/^[a-zA-Z0-9._-]{1,100}$/.test(id))throw Error('Invalid staff identifier')
    const data=method==='POST'?await parse(req):{}
    if(staffRole(token)!=='owner')throw new HttpError(403,'Owner authorization required')
    const next=structuredClone(state),auth=next.staffAuth??=emptyMobileAuth()
    next.staffAccounts=(next.staffAccounts??[]).filter(account=>account.id!==id)
    if(method==='POST'){
     if(!isStaffRole(data.role))throw Error('Invalid staff role')
     next.staffAccounts.push({id,role:data.role})
     const result=createEnrollment(auth,id,Date.now())
     auditChange(next,actor,'staff-enrollment-issued',id)
     await save(next);publish()
     return send(201,result)
    }
    auth.credentials=auth.credentials.filter(row=>row.riderId!==id)
    auth.sessions=auth.sessions.filter(row=>row.riderId!==id)
    auditChange(next,actor,'staff-account-revoked',id)
    await save(next);publish()
    return send(200,{ok:true})
   }
   if(method==='GET'&&resource==='audit'){
    if(role&&!permits(role,'accounts'))throw new HttpError(403,'Account administration required')
    return send(200,(state.securityAudit??[]).slice(-200).reverse())
   }
   if(method==='POST'&&resource==='rider-enrollment'&&id){
    if(role?!permits(role,'accounts'):!simulator)throw new HttpError(403,'Account administration required')
    if(!state.riders.some(r=>r.id===id&&r.active))throw new HttpError(404,'Active rider not found')
    const next=structuredClone(state)
    const result=createEnrollment(next.mobileAuth??=emptyMobileAuth(),id,Date.now())
    auditChange(next,actor,'rider-enrollment-issued',id)
    await save(next);publish()
    return send(201,result)
   }
   if(method==='GET'&&resource==='staff-session'){
    if(!role)throw new HttpError(401,'Staff authentication required')
    return send(200,{role,financeRead:permits(role,'finance-read'),financeApprove:permits(role,'finance-approve'),review:permits(role,'review')})
   }
   if(resource==='finance'){
    const area=method==='GET'?'finance-read':id==='requests'?'finance-request':'finance-approve'
    if(role?!permits(role,area):financeKey.length<16||!equal(String(req.headers['x-finance-key']??''),financeKey))throw new HttpError(403,'Finance authorization required')
    if(method==='GET'&&id==='documents'){
     const document=state.finance?.requests.find(item=>item.kind==='expense'&&item.id===operation)?.document
     if(!document)throw new HttpError(404,'Expense document unavailable')
     let bytes:Buffer
     try{bytes=readExpenseDocument(root,document)}catch{throw new HttpError(404,'Expense document unavailable')}
     res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="expense-document.'+document.split('.').at(-1)+'"','X-Content-Type-Options':'nosniff'})
     return res.end(bytes)
    }
    if(method==='GET')return send(200,{...financialReport(state.finance?.journal??[],...dateRange(url)),rules:state.finance?.rules??[],requests:state.finance?.requests??[],audit:state.finance?.audit??[],closedThrough:state.finance?.closedThrough??0,
     reconciliation:state.orders.filter(order=>order.status==='delivered'&&order.financialStatus!=='posted'&&!state.finance?.historicalReviews?.some(review=>review.orderId===order.id)).map(order=>order.id),historicalReviews:state.finance?.historicalReviews??[],legacyEntries:state.entries.length})
    if(method!=='POST')throw new HttpError(405,'Unsupported finance method')
    const data=await parse(req),next=structuredClone(state),now=Date.now()
    const finance=next.finance??=emptyFinance()
    const audit=(action:string,reference:string,reason?:string)=>(finance.audit??=[]).push({id:randomUUID(),action,reference,at:now,reason})
    if(id==='rules'){
     const ruleId=str(data,'id'),effectiveAt=num(data,'effectiveAt')
     if(!Number.isSafeInteger(effectiveAt)||effectiveAt<0||finance.rules.some(rule=>rule.id===ruleId))throw Error('Use a new rule ID and valid effective date')
     const restaurantId=data.restaurantId===undefined?undefined:str(data,'restaurantId')
     const zoneId=data.zoneId===undefined?undefined:str(data,'zoneId')
     if((restaurantId&&!next.restaurants.some(shop=>shop.id===restaurantId))||(zoneId&&!next.zones.some(zone=>zone.id===zoneId)))throw Error('Unknown rule scope')
     const allowCashRefund=data.allowCashRefund===undefined?false:bool(data,'allowCashRefund')
     const straightLineRateMinor=data.straightLineRateMinor===undefined?undefined:positiveMinor(data.straightLineRateMinor)
     const commissionBasisPoints=data.commissionBasisPoints===undefined?undefined:positiveMinor(data.commissionBasisPoints)
     if(commissionBasisPoints&&commissionBasisPoints>10_000)throw Error('Commission cannot exceed 100 percent')
     const feeMinor=data.feeMinor===0?0:positiveMinor(data.feeMinor)
     const riderMinor=data.riderMinor===0?0:positiveMinor(data.riderMinor)
     const optionalCharge=(value:unknown)=>value===undefined||value===0?value:positiveMinor(value)
     finance.rules.push({id:ruleId,effectiveAt,feeMinor,riderMinor,synthetic:false,restaurantId,zoneId,allowCashRefund,straightLineRateMinor,commissionBasisPoints,cancellationMinor:optionalCharge(data.cancellationMinor),returnMinor:optionalCharge(data.returnMinor)})
     audit('create-rule',ruleId)
    }else if(id==='requests'){
     const requestId=str(data,'id'),kind=str(data,'kind')
     const minor=positiveMinor(data.minor),reference=str(data,'reference'),reason=str(data,'reason')
     const partyId=data.partyId===undefined?undefined:str(data,'partyId')
     if(data.document!==undefined&&kind!=='expense')throw Error('Documents are accepted for expenses only')
     const attachment=data.document===undefined?undefined:parseExpenseDocument(data.document)
     const existing=finance.requests.find(request=>request.id===requestId)
     if(existing){
      if(existing.kind!==kind||existing.minor!==minor||existing.reference!==reference||existing.reason!==reason||existing.partyId!==partyId||existing.document!==attachment?.name)throw new HttpError(409,'Request ID already in use')
      return send(200,existing)
     }
     if(kind!=='remittance'&&kind!=='rider-payment'&&kind!=='restaurant-payment'&&kind!=='restaurant-receipt'&&kind!=='customer-refund'&&kind!=='expense'&&kind!=='rider-bonus'&&kind!=='rider-deduction')throw Error('Unknown financial request kind')
     const parties=kind==='customer-refund'?next.orders:kind==='restaurant-payment'||kind==='restaurant-receipt'?next.restaurants:next.riders
     if(kind!=='expense'&&!parties.some(party=>party.id===partyId))throw Error('Unknown settlement party')
     const document=attachment?storeExpenseDocument(root,attachment):undefined
     const request:FinancialRequest={id:requestId,kind,minor,reference,reason,partyId,document,created:now,updated:now,status:'pending'}
     finance.requests.push(request)
     audit('create-request',requestId,reason)
    }else if(id==='reconcile'&&operation){
     const order=next.orders.find(item=>item.id===operation)
     if(!order||order.status!=='delivered'||order.finance||order.financialStatus==='posted')throw new HttpError(409,'Order is not eligible for historical review')
     const reference=str(data,'reference'),reason=str(data,'reason'),disposition=data.disposition
     if(disposition!=='external-ledger-confirmed'&&disposition!=='no-posting-required')throw Error('Invalid reconciliation disposition')
     const reviews=finance.historicalReviews??=[]
     const existing=reviews.find(item=>item.orderId===operation)
     if(existing){
      if(existing.reference!==reference||existing.reason!==reason||existing.disposition!==disposition)throw new HttpError(409,'Order already reviewed')
      return send(200,{ok:true})
     }
     reviews.push({orderId:operation,reference,reason,disposition,reviewedAt:now})
     audit('historical-review',operation,reason)
    }else if(id==='close'){
     const through=num(data,'through')
     if(!Number.isSafeInteger(through)||through<=finance.closedThrough||through>now)throw Error('Invalid closing date')
     finance.closedThrough=through
     audit('close-period',String(through))
    }else if(id==='reopen'){
     const through=num(data,'through'),reason=str(data,'reason')
     if(!Number.isSafeInteger(through)||through<0||through>=finance.closedThrough)throw Error('Provide an earlier closing date to reopen the period')
     audit('reopen-period',String(finance.closedThrough)+' to '+through,reason)
     finance.closedThrough=through
    }else{
     const request=finance.requests.find(item=>item.id===id)
     if(!request||!operation)throw new HttpError(404,'Financial request unavailable')
     const previous=request.status
     updateFinancialRequest(next,request,operation,now)
     if(request.status!==previous)audit(operation,request.id)
    }
    auditChange(next,actor,'finance:'+id+(operation?':'+operation:''),operation??id??'finance')
    tick(next,now);await save(next);publish()
    return send(200,{ok:true})
   }
   if(resource==='analytics'&&method==='GET'){
    const [from,to]=dateRange(url)
    if(id==='history')return send(200,analytics.history(from,to,url.searchParams.get('query')??'',url.searchParams.get('tenant')??undefined))
    if(!id)return send(200,analytics.analytics(from,to))
    throw new HttpError(404,'Unknown analytics resource')
   }
   if(resource==='customer-center'){
    if(role?!permits(role,'review'):reviewerKey.length<16||!equal(String(req.headers['x-receipt-reviewer']??''),reviewerKey))throw new HttpError(403,'Separate receipt reviewer authorization required')
    if(id==='access'&&method==='GET')return send(200,{ok:true})
    const tenantId=url.searchParams.get('tenant')??''
    if(!tenantId)throw new HttpError(404,'Restaurant unavailable')
    if(id==='lookup'&&method==='POST'){
     const phone=normalizePhone(str(await parse(req),'phone'))
     if(!phone)throw Error('Provide a valid Egyptian mobile number')
     return send(200,receipts.lookup(tenantId,phone))
    }
    if(id)return receiptAction(tenantId,id,operation,method,'reviewer')
    throw new HttpError(404,'Receipt unavailable')
   }
   if(method==='GET'){
    if(resource==='notifications'&&id==='outbox'&&simulator&&process.env.ALALAMIA_DEVELOPMENT_WHATSAPP_OUTBOX==='1'){
     if(role&&!permits(role,'dispatch'))throw new HttpError(403,'Operations authorization required')
     return send(200,developmentWhatsAppOutbox.outbox(state.notices??[]))
    }
    if(resource==='dispatch-diagnostics'&&simulator){
     const order=id?state.orders.find(o=>o.id===id):undefined
     const restaurantId=order?.restaurantId??url.searchParams.get('restaurant')
     if((id&&!order)||!restaurantId)throw new HttpError(404,'Order or restaurant unavailable')
     return send(200,evaluateDispatch(state,order??{restaurantId},Date.now()))
    }
    if(resource==='state')return send(200,role&&!permits(role,'finance-read')?limitedSnapshot():snapshot())
    if(resource==='access'&&id&&state.codes[id]){
     if(role&&!permits(role,'accounts'))throw new HttpError(403,'Account administration required')
     return send(200,{token:state.codes[id]})
    }
    throw new HttpError(404,'Unknown endpoint')
   }
   if(resource==='settle-rider'&&id&&method==='POST'){
    if(role&&!permits(role,'finance-approve')&&!permits(role,'operations'))throw new HttpError(403,'Settlement authorization required')
    const data=await parse(req),next=structuredClone(state),now=Date.now()
    const rider=next.riders.find(r=>r.id===id)
    if(!rider)throw new HttpError(404,'Rider not found')
    const finance=next.finance??=emptyFinance()
    const action=data.action==='reject'?'reject':'confirm'
    const reqId=typeof data.requestId==='string'?data.requestId:undefined
    let request=finance.requests.find(r=>r.partyId===id&&r.kind==='remittance'&&(r.status==='pending'||r.status==='approved')&&(!reqId||r.id===reqId))
    if(action==='reject'){
     if(!request)throw new HttpError(404,'No pending settlement request found')
     updateFinancialRequest(next,request,'reject',now)
    }else{
     if(!request){
      const details=walletDetails(next,id)
      if(details.cashMinor<=0)throw Error('Rider has no cash balance to settle')
      request={id:'REM-'+randomUUID().slice(0,8).toUpperCase(),kind:'remittance',minor:details.cashMinor,reference:'ADMIN-'+id,reason:'Direct admin cash settlement',partyId:id,created:now,updated:now,status:'pending'}
      finance.requests.push(request)
     }
     if(request.status==='pending')updateFinancialRequest(next,request,'approve',now)
     updateFinancialRequest(next,request,'post',now)
    }
    auditChange(next,actor,'settle-rider:'+action,request.id)
    refreshTracking(next,now);tick(next,now);await save(next);publish()
    return send(200,{ok:true,request})
   }
   if(resource==='ops-settings'&&method==='PUT'){
    if(role&&!permits(role,'operations'))throw new HttpError(403,'Operations authorization required')
    const data=await parse(req),next=structuredClone(state)
    const cur=next.opsSettings??{}
    if(data.deliveryGeofenceMeters!==undefined){
     const m=Number(data.deliveryGeofenceMeters)
     if(!Number.isFinite(m)||m<20||m>5000)throw Error('مسافة التسليم يجب أن تكون بين 20 و 5000 متر')
     cur.deliveryGeofenceMeters=Math.round(m)
    }
    if(typeof data.enforceDeliveryGeofence==='boolean')cur.enforceDeliveryGeofence=data.enforceDeliveryGeofence
    if(data.pickupGeofenceMeters!==undefined){
     const m=Number(data.pickupGeofenceMeters)
     if(!Number.isFinite(m)||m<20||m>5000)throw Error('مسافة الاستلام يجب أن تكون بين 20 و 5000 متر')
     cur.pickupGeofenceMeters=Math.round(m)
    }
    if(typeof data.enforcePickupGeofence==='boolean')cur.enforcePickupGeofence=data.enforcePickupGeofence
    next.opsSettings=cur
    auditChange(next,actor,'ops-settings',JSON.stringify(cur))
    await save(next);publish()
    return send(200,{ok:true,opsSettings:cur})
   }
   const area=resource==='restaurants'?'accounts':['cancel-order','shifts','notices'].includes(resource)?'dispatch':'operations'
   if(role&&!permits(role,area))throw new HttpError(403,'Staff role cannot perform this action')
   const data=await parse(req),next=structuredClone(state),now=Date.now()
   tick(next,now);change(next,resource,id,method,data,now)
   if(resource==='riders'&&(method==='POST'||method==='PUT')&&typeof data.password==='string'&&data.password.trim()){
    const savedRider=id?next.riders.find(r=>r.id===id):next.riders.at(-1)
    if(savedRider){
     const hashed=await hashPassword(data.password.trim(),4)
     const auth=next.mobileAuth??=emptyMobileAuth()
     auth.credentials=auth.credentials.filter(row=>row.riderId!==savedRider.id)
     auth.credentials.push({riderId:savedRider.id,password:hashed})
    }
   }
   if(resource==='restaurants'&&(method==='POST'||method==='PUT')&&typeof data.password==='string'&&data.password.trim()){
    const savedRest=id?next.restaurants.find(r=>r.id===id):next.restaurants.at(-1)
    if(savedRest){
     const hashed=await hashPassword(data.password.trim(),4)
     const auth=next.restaurantAuth??=emptyMobileAuth()
     auth.credentials=auth.credentials.filter(row=>row.riderId!==savedRest.id)
     auth.credentials.push({riderId:savedRest.id,password:hashed})
    }
   }
   if(resource!=='tracking')auditChange(next,actor,method+' '+resource,id??resource)
   refreshTracking(next,now);tick(next,now);await save(next);publish()
   return send(200,{ok:true})
  }
  if(scope==='dev-rider'){
   if(!simulator||!demoOrigin(req.headers.origin)||!equal(String(req.headers['x-simulator-key']??''),simulatorKey))throw new HttpError(404,'Unknown endpoint')
   const demo=state.riders.filter(r=>demoIds.has(r.id)).map(({id,name,active})=>({id,name,active}))
   if(method==='GET'&&resource==='roster')return send(200,demo)
   if(method==='POST'&&resource==='session'){
    const id=str(await parse(req),'riderId')
    if(!demo.some(r=>r.id===id&&r.active))throw new HttpError(404,'Demo rider unavailable')
    const now=Date.now()
    for(const [key,value] of sessions)if(value.expires<=now)sessions.delete(key)
    if(sessions.size>=512)throw new HttpError(429,'Too many simulator sessions')
    const accessToken=randomUUID(),expires=now+8*60*60_000
    sessions.set(accessToken,{id,expires})
    return send(201,{accessToken,riderId:id,expires})
   }
   throw new HttpError(404,'Unknown endpoint')
  }
  if(scope==='rider'){
   const mobileSession=findSession(state.mobileAuth,token,Date.now())
   const identity=versioned===Boolean(mobileSession)?riderIdentity(token):undefined
   if(!identity)throw new HttpError(401,'Rider authentication required')
   const {id:riderId,simulated}=identity
   const view=()=>riderView(riderId,simulated)!
   if(versioned&&resource==='device'&&method==='PUT'){
    const data=await parse(req)
    const session=findSession(state.mobileAuth,token,Date.now())
    if(!session||!riderIdentity(token))throw new HttpError(401,'Session expired or revoked')
    const platform=data.platform,pushToken=data.pushToken
    if(platform!=='android'&&platform!=='ios')throw Error('Invalid device platform')
    if(pushToken!==undefined&&pushToken!==null&&(typeof pushToken!=='string'||!pushToken.length||pushToken.length>4096))throw Error('Invalid push token')
    const next=structuredClone(state),auth=next.mobileAuth!
    auth.devices=auth.devices.filter(row=>(row.riderId!==riderId||row.deviceId!==session.deviceId)&&(!pushToken||row.pushToken!==pushToken))
    auth.devices.push({riderId,deviceId:session.deviceId,platform,pushToken:pushToken??undefined})
    await save(next)
    return send(200,{deviceId:session.deviceId,platform,pushRegistered:Boolean(pushToken)})
   }
   if(method==='GET'){
    if(versioned&&resource==='sync')return send(200,{serverTime:Date.now(),...view()})
    if(versioned&&resource==='orders'&&id&&operation==='route'){
     const order=state.orders.find(item=>item.id===id&&item.riderId===riderId&&(item.status==='assigned'||item.status==='picked_up'))
     if(!order)throw new HttpError(404,'Active order unavailable')
     const rider=state.riders.find(item=>item.id===riderId)!
     const now=Date.now()
     if(!online(rider,now)||!rider.location)throw new HttpError(409,'A fresh GPS fix is required')
     const pickup=order.status==='assigned'||Boolean(order.returnTrip)
     const destination=pickup?state.restaurants.find(item=>item.id===order.restaurantId)?.position
      :parseCoordinatePair(receipts.deliveryContact(order.restaurantId,order.receiptId,order.id)?.coordinates??'')
     if(!destination)throw new HttpError(404,'Confirmed destination coordinates unavailable')
     const result={source:'straight-line',meters:Math.round(distance(rider.location,destination)),durationMs:straightLineEta(rider.location,destination)}
     if(routeProvider&&now-(routeAttempts.get(riderId)??0)>=10_000){
      routeAttempts.set(riderId,now)
      try{
       const route=await routeProvider.estimate(rider.location,destination)
       result.source='google-routes';result.meters=route.meters;result.durationMs=route.durationMs
      }catch{/* Return the labeled local estimate. */}
      if(!riderIdentity(token))throw new HttpError(401,'Session expired or revoked')
      if(!state.orders.some(item=>item.id===order.id&&item.riderId===riderId&&item.status===order.status&&Boolean(item.returnTrip)===Boolean(order.returnTrip)))throw new HttpError(409,'Order changed while estimating route')
     }
     return send(200,{...result,destination,estimatedAt:now})
    }
    if(versioned&&resource==='settlements')return send(200,(state.finance?.requests??[]).filter(row=>row.partyId===riderId&&(row.kind==='rider-payment'||row.kind==='remittance'||row.kind==='rider-bonus'||row.kind==='rider-deduction')).map(({id,kind,minor,status,updated,reference})=>({id,kind,minor,status,updated,reference})))
    if(resource==='tracking')return send(200,view())
    if(resource==='me')return send(200,view().rider)
    if(resource==='offers')return send(200,view().offers)
    if(resource==='wallet'&&id==='transactions')return send(200,view().entries)
    if(resource==='wallet'&&id==='ledger')return send(200,{balances:view().finances,journal:view().journal})
    if(resource==='notifications')return send(200,view().events)
    if(resource==='shifts')return send(200,state.shifts.filter(s=>s.riderId===riderId))
    if(resource==='orders'&&!id)return send(200,[...(view().delivery?[view().delivery]:[]),...view().history])
    if(resource==='orders'&&id&&operation==='contact'){
     const order=state.orders.find(o=>o.id===id&&o.riderId===riderId&&o.status==='picked_up')
     if(!order||!state.riders.some(r=>r.id===riderId&&r.active))throw new HttpError(404,'Delivery contact unavailable')
     return send(200,receipts.deliveryContact(order.restaurantId,order.receiptId,order.id))
    }
   }
   if((method==='PUT'&&resource==='location')||(method==='POST'&&['heartbeat','presence'].includes(resource))){
    const data=await parse(req)
    if(!riderIdentity(token))throw new HttpError(401,'Rider authentication expired')
    if(resource==='presence')return send(200,await applyRiderTracking(riderId,{action:bool(data,'online')?'heartbeat':'disconnect',gpsEnabled:view().rider.gpsEnabled!==false},simulated))
    return send(200,await applyRiderTracking(riderId,{...data,action:resource},simulated))
   }
   if(method==='POST'){
    const data=await parse(req)
    if(!riderIdentity(token))throw new HttpError(401,'Rider authentication expired')
    const next=structuredClone(state),now=Date.now()
    const actionKey=versioned?req.headers['idempotency-key']:undefined
    if(actionKey!==undefined){
     if(typeof actionKey!=='string'||!/^[A-Za-z0-9._-]{1,100}$/.test(actionKey))throw Error('Invalid Idempotency-Key')
     const fingerprint=tokenHash(url.pathname+'\n'+JSON.stringify(data))
     const recent=(next.mobileActions??[]).filter(action=>now-action.at<86400_000)
     const previous=recent.find(action=>action.riderId===riderId&&action.key===actionKey)
     if(previous){
      if(previous.fingerprint!==fingerprint)throw new HttpError(409,'Idempotency-Key already used for another action')
      return send(200,view())
     }
     if(recent.filter(action=>action.riderId===riderId).length>=1000||recent.length>=20_000)throw new HttpError(429,'Action retry storage limit reached')
     next.mobileActions=[...recent,{riderId,key:actionKey,fingerprint,at:now}]
    }
    if(resource==='shifts'&&!id){
     if(data.action==='end'&&next.orders.some(o=>o.riderId===riderId&&!finished(o)))throw new HttpError(409,'Finish your active delivery before ending the shift')
     change(next,'shifts',undefined,'POST',{riderId,action:data.action},now)
     if(data.action==='end')next.riders.find(r=>r.id===riderId)!.connected=false
    }else if(resource==='offers'&&id&&(operation==='accept'||operation==='reject')){
     const order=next.orders.find(o=>(o.offer?.id??o.id)===id&&o.offer?.riderId===riderId)
     if(!order)throw new HttpError(409,'Offer is no longer active')
     try{respond(next,order,riderId,operation==='accept',now)}catch(e){throw new HttpError(409,(e as Error).message)}
    }else if(resource==='orders'&&id&&operation){
     const order=next.orders.find(o=>o.id===id&&o.riderId===riderId)
     if(!order)throw new HttpError(404,'Assigned order unavailable')
     const coordinates=operation==='arrive-customer'&&!simulated&&order.status==='picked_up'
      ?receipts.deliveryContact(order.restaurantId,order.receiptId,order.id)?.coordinates:undefined
     const action=versioned&&operation==='fail'?'start-return':operation
     const reason=action==='start-return'?str(data,'reason'):undefined
     try{riderDeliveryAction(next,riderId,id,action,now,simulated,coordinates?parseCoordinatePair(coordinates):undefined,reason)}catch(e){throw new HttpError(409,(e as Error).message)}
    }else throw new HttpError(404,'Unknown rider endpoint')
    auditChange(next,riderId,'rider:'+resource+(operation?':'+operation:''),id??resource)
    refreshTracking(next,now);tick(next,now);await save(next);publish()
    return send(200,view())
   }
   throw new HttpError(404,'Unknown rider endpoint')
  }
  if(scope!=='restaurant')throw new HttpError(404,'Unknown endpoint')
  if(method==='GET'&&resource==='brand'&&id){
   const found=state.restaurants.find(r=>r.id===id)
   if(!found)throw new HttpError(404,'Restaurant unavailable')
   return send(200,{id:found.id,name:found.name,logo:found.logo??null})
  }
  if(method==='POST'&&resource==='login'){
   const body=await parse(req)
   const u=str(body,'username').toLowerCase()
   const p=str(body,'password')
   const found=state.restaurants.find(r=>(r.username&&r.username.toLowerCase()===u)||r.id.toLowerCase()===u)
   const cred=found?state.restaurantAuth?.credentials.find(c=>c.riderId===found.id):undefined
   if(!found||!cred?.password||!await validPassword(p,cred.password)){
    throw new HttpError(401,'اسم المستخدم أو كلمة المرور غير صحيحة')
   }
   const restToken=state.codes[found.id]
   if(!restToken)throw new HttpError(401,'رمز دخول المطعم غير مفعل')
   return send(200,{token:restToken,restaurant:found})
  }
  const restaurant=tenant(token)
  if(!restaurant)throw new HttpError(401,'Valid restaurant access code required')
  const data=method==='POST'?await parse(req):{}
  if(!tenant(token))throw new HttpError(401,'Restaurant access revoked')
  if(method==='GET'&&resource==='tracking')return send(200,trackingView(state,restaurant.id,Date.now()))
  if(method==='GET'&&resource==='session')return send(200,restaurant)
  if(method==='GET'&&resource==='orders')return send(200,state.orders.filter(o=>o.restaurantId===restaurant.id).map(publicOrder))
  if(method==='GET'&&resource==='customers'){
   const q=(url.searchParams.get('q')??'').trim().toLowerCase()
   const rows=(state.customers??[])
    .filter(c=>c.restaurantId===restaurant.id&&(!q||c.name.toLowerCase().includes(q)||c.phone.toLowerCase().includes(q)||c.address.toLowerCase().includes(q)))
    .sort((a,b)=>b.lastOrderAt-a.lastOrderAt)
    .slice(0,15)
   return send(200,rows)
  }
  if(resource==='manual-order'&&method==='POST'){
   const clean=(k:string)=>typeof data[k]==='string'&&data[k].trim()?data[k].trim():undefined
   const phone=clean('phone'),address=clean('address')
   if(!phone||!address)throw Error('يرجى إدخال رقم هاتف العميل وعنوان التوصيل')
   const feeNum=Number(clean('deliveryFee')??clean('cod')??clean('total')??0)
   if(!Number.isFinite(feeNum)||feeNum<=0)throw Error('يرجى إدخال سعر التوصيل بشكل صحيح')
   const feeMinor=Math.round(feeNum*100)
   const name=clean('name')
   const itemsText=clean('itemsText')
   const orderNoteTotal=clean('total')
   const orderTotalNum=orderNoteTotal?Number(orderNoteTotal):undefined
   const validOrderTotal=orderTotalNum!==undefined&&Number.isFinite(orderTotalNum)&&orderTotalNum>0?orderTotalNum:undefined
   const resolved=await resolveCustomerLocation(clean('mapsLink'),clean('coordinates'),address)
   const trip=await estimateRoadTrip(restaurant.position,resolved.location,restaurant.extraDeliveryMinutes??0)
   const now=Date.now()
   const distPrice=calcOrderDistancePricing(state,restaurant,feeMinor,resolved.location,trip.distanceKm)
   const baseRule=pickRule(state,restaurant.id,now,true)!
   const customRule={...baseRule,feeMinor:distPrice.finalFeeMinor,riderMinor:calcRiderMinor(restaurant,distPrice.finalFeeMinor),synthetic:false}
   const next=structuredClone(state)
   saveCustomer(next,restaurant.id,{name,phone,address,mapsLink:resolved.mapsLink,location:resolved.location},now)
   const order:Order={
    id:'ORD-'+randomUUID(),
    restaurantId:restaurant.id,
    receiptId:'MANUAL-'+randomUUID(),
    pickupCode:newPickupCode(),
    distanceKm:trip.distanceKm,
    actualDistanceKm:0,
    outOfZoneDelivery:distPrice.outOfZoneDelivery,
    extraKmChargeEgp:distPrice.extraKmChargeEgp,
    estimatedMinutes:trip.estimatedMinutes,
    estimate:trip.estimatedMinutes?trip.estimatedMinutes*60000:undefined,
    created:now,
    status:'queued',
    events:[],
    details:{
     customerName:name,
     customerPhone:phone,
     customerAddress:address,
     itemsText:itemsText??(orderNoteTotal?`قيمة الأوردر (للمعلومية): ${orderNoteTotal} ج`:undefined),
     mapsLink:resolved.mapsLink,
     customerLocation:resolved.location,
     orderTotal:validOrderTotal
    },
    // Alalamia Express tracks ONLY the delivery fee in courier wallet & company accounting
    finance:{rule:customRule,codMinor:distPrice.finalFeeMinor}
   }
   next.orders.push(order)
   tick(next,now)
   await save(next)
   publish()
   return send(201,{id:order.id,status:'ordered',order:publicOrder(next.orders.find(item=>item.id===order.id)!)})
  }
  if(resource==='receipt-scan'){
   if(method==='POST'&&!id){
    const receipt=await receipts.upload(restaurant.id,str(data,'image'))
    if(!tenant(token))throw new HttpError(401,'Restaurant access revoked')
    const fingerprint=receipts.fingerprint(restaurant.id,receipt.id)
    const matching=state.orders.find(order=>order.restaurantId===restaurant.id&&order.receiptFingerprint===fingerprint)
    if(matching)return send(200,{id:matching.receiptId,status:'ordered',progress:100,order:publicOrder(matching)})
    return send(202,{id:receipt.id,status:receipt.status,progress:receipt.progress})
   }
   if(method==='GET'&&id&&!operation){
    const existing=state.orders.find(order=>order.restaurantId===restaurant.id&&order.receiptId===id)
    const detail=receipts.detail(restaurant.id,id,'restaurant')
    const draft=extractSmartDraft(detail.text??'',detail.fields,detail.corrected??undefined)
    const flat={
     name:draft.name,
     phone:draft.phone,
     address:draft.address,
     itemsText:draft.itemsText,
     total:draft.total,
     deliveryFee:draft.deliveryFee,
     cod:draft.deliveryFee||draft.total,
     payment:detail.corrected?.payment??detail.fields.payment.value??'cash',
     coordinates:draft.coordinates,
     reference:draft.reference
    }
    return send(200,{id:detail.id,status:existing?'ordered':detail.status,progress:detail.progress,confidence:detail.confidence,fields:flat,rawText:detail.text??'',warnings:detail.warnings,order:existing?publicOrder(existing):undefined})
   }
   if(method==='POST'&&id&&operation==='confirm'){
    const existing=state.orders.find(order=>order.restaurantId===restaurant.id&&order.receiptId===id)
    if(existing)return send(200,{id,status:'ordered',order:publicOrder(existing)})
    const raw=(data.fields&&typeof data.fields==='object'&&!Array.isArray(data.fields)?data.fields:data) as Record<string,unknown>
    const clean=(k:string)=>typeof raw[k]==='string'&&raw[k].trim()?raw[k].trim():null
    const feeNum=Number(clean('deliveryFee')??clean('cod')??0)
    if(!Number.isFinite(feeNum)||feeNum<=0)throw Error('يرجى إدخال سعر التوصيل بشكل صحيح')
    const feeMinor=Math.round(feeNum*100)
    const feeStr=(feeMinor/100).toFixed(2)
    const fields={
     name:clean('name'),
     phone:clean('phone'),
     address:clean('address'),
     restaurant:restaurant.name,
     reference:clean('reference'),
     date:null,
     total:clean('total')??feeStr,
     cod:feeStr,
     food:null,
     deliveryFee:feeStr,
     payment:'cash',
     coordinates:clean('coordinates')
    }
    if(!fields.phone||!fields.address)throw Error('يرجى إدخال رقم هاتف العميل وعنوان التوصيل')
    const resolved=await resolveCustomerLocation(clean('mapsLink'),fields.coordinates,fields.address)
    const trip=await estimateRoadTrip(restaurant.position,resolved.location,restaurant.extraDeliveryMinutes??0)
    if(!fields.coordinates&&resolved.location){
     fields.coordinates=`${resolved.location.lat.toFixed(6)}, ${resolved.location.lng.toFixed(6)}`
    }
    receipts.review(restaurant.id,id,'approve',fields,'restaurant')
    const order=await createOrder(restaurant.id,id,Date.now())
    const next=structuredClone(state)
    const created=next.orders.find(item=>item.id===order.id)
    if(created){
     const baseRule=created.finance?.rule??pickRule(next,restaurant.id,Date.now(),true)!
     const distPrice=calcOrderDistancePricing(next,restaurant,feeMinor,resolved.location,trip.distanceKm)
     // Alalamia Express tracks ONLY the delivery fee in courier wallet & company accounting
     created.finance={rule:{...baseRule,feeMinor:distPrice.finalFeeMinor,riderMinor:calcRiderMinor(restaurant,distPrice.finalFeeMinor),synthetic:false},codMinor:distPrice.finalFeeMinor}
     if(trip.distanceKm!==undefined)created.distanceKm=trip.distanceKm
     created.actualDistanceKm=0
     created.outOfZoneDelivery=distPrice.outOfZoneDelivery
     created.extraKmChargeEgp=distPrice.extraKmChargeEgp
     if(trip.estimatedMinutes!==undefined){created.estimatedMinutes=trip.estimatedMinutes;created.estimate=trip.estimatedMinutes*60000}
     const rawTotalNum=clean('total')?Number(clean('total')):undefined
     const validOrderTotal=rawTotalNum!==undefined&&Number.isFinite(rawTotalNum)&&rawTotalNum>0?rawTotalNum:undefined
     created.details={
      customerName:fields.name??undefined,
      customerPhone:fields.phone??undefined,
      customerAddress:fields.address??undefined,
      itemsText:clean('itemsText')??undefined,
      mapsLink:resolved.mapsLink,
      customerLocation:resolved.location,
      orderTotal:validOrderTotal
     }
     saveCustomer(next,restaurant.id,{name:fields.name??undefined,phone:fields.phone??undefined,address:fields.address??undefined,mapsLink:resolved.mapsLink,location:resolved.location},Date.now())
    }
    tick(next,Date.now())
    await save(next)
    publish()
    return send(201,{id,status:'ordered',order:publicOrder(next.orders.find(item=>item.id===order.id)!)})
   }
  }
  if(resource==='request-rider'){
   if(method==='GET'&&id)return send(200,requestView(restaurant.id,id))
   if(method==='GET')return send(200,(state.receiptRequests??[]).filter(request=>request.restaurantId===restaurant.id).map(request=>requestView(restaurant.id,request.receiptId)))
   if(method==='POST'&&!id){
    const receipt=await receipts.upload(restaurant.id,str(data,'image'))
    if(!tenant(token))throw new HttpError(401,'Restaurant access revoked')
    const fingerprint=receipts.fingerprint(restaurant.id,receipt.id)
    const matching=state.orders.find(order=>order.restaurantId===restaurant.id&&order.receiptFingerprint===fingerprint)
    if(matching)return send(202,{id:matching.receiptId,status:'ordered',order:publicOrder(matching)})
    if(!state.orders.some(order=>order.restaurantId===restaurant.id&&order.receiptId===receipt.id)&&!state.receiptRequests?.some(request=>request.receiptId===receipt.id)){
     await save({...state,receiptRequests:[...(state.receiptRequests??[]),{restaurantId:restaurant.id,receiptId:receipt.id,created:Date.now()}]})
    }
    await processReceiptRequests();publish()
    return send(202,requestView(restaurant.id,receipt.id))
   }
  }
  if(method==='GET'&&resource==='statement'){
   const [from,to]=dateRange(url)
   const restaurantJournal=(state.finance?.journal??[]).filter(entry=>entry.restaurantId===restaurant.id&&entry.at<to)
   const rows=restaurantJournal.filter(entry=>entry.at>=from)
    .map(({id,at,reference,kind,lines})=>{
     const ord=state.orders.find(o=>o.id===reference&&o.restaurantId===restaurant.id)
     return {id,at,reference,kind,orderTotal:ord?.details?.orderTotal,customerName:ord?.details?.customerName,lines:lines.filter(line=>line.account==='restaurant_payable'||line.account==='restaurant_receivable')}
    })
   const format=url.searchParams.get('format')
   const balances=(through:number)=>{
    const journal=restaurantJournal.filter(entry=>entry.at<through)
    return {receivableMinor:accountBalance(journal,'restaurant_receivable'),payableMinor:0-accountBalance(journal,'restaurant_payable')}
   }
   const opening=balances(from),closing=balances(to)
   if(format==='xlsx'){
    const entries=rows.flatMap(row=>row.lines.map(line=>[new Date(row.at).toISOString(),row.reference,row.kind,line.account,line.minor]))
    const summary=[['','','Opening balance','restaurant_receivable',opening.receivableMinor],['','','Opening balance','restaurant_payable',-opening.payableMinor],
     ['','','Closing balance','restaurant_receivable',closing.receivableMinor],['','','Closing balance','restaurant_payable',-closing.payableMinor]]
    res.writeHead(200,{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="restaurant-statement.xlsx"'})
    return res.end(statementWorkbook([['Posted (UTC)','Reference','Movement','Account','Amount (signed EGP piastres)'],...entries,...summary]))
   }
   if(format==='csv'){
    const cell=(value:string)=>'"'+(/^[\s]*[=+@-]/.test(value)?"'":'')+value.replaceAll('"','""')+'"'
    const lines=rows.flatMap(row=>row.lines.map(line=>[row.at,cell(row.reference),cell(row.kind),cell(line.account),line.minor].join(',')))
    res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="restaurant-statement.csv"'})
    return res.end(['posted_epoch_ms,reference,kind,account,egp_minor',...lines].join('\r\n'))
   }
   return send(200,url.searchParams.get('balances')==='1'?{rows,opening,closing}:rows)
  }
  if(method==='POST'&&resource==='receipts'){
   if(id)throw new HttpError(403,'Receipt review requires internal authorization')
   if(data.authorized!==true)throw Error('Confirm authorization to process the receipt')
   const receipt=await receipts.upload(restaurant.id,str(data,'image'))
   return send(202,{id:receipt.id,status:receipt.status})
  }
  if(resource==='receipts'&&id){
   if(method==='GET'&&operation==='status')return send(200,requestView(restaurant.id,id))
   throw new HttpError(403,'Receipt review requires internal authorization')
  }
  if(method==='POST'&&resource==='orders'&&id&&operation==='verify-pickup'){
   const entered=str(data,'code').replace(/\s+/g,'').toUpperCase()
   const next=structuredClone(state)
   const order=next.orders.find(o=>o.id===id&&o.restaurantId===restaurant.id)
   if(!order)throw new HttpError(404,'الطلب غير موجود')
   if(order.status!=='assigned')throw new HttpError(409,'لا يمكن تأكيد الكود إلا عند تعيين المندوب قبل الاستلام')
   const expected=(order.pickupCode??order.id.replace(/[^A-Za-z0-9]/g,'').slice(-4)).toUpperCase()
   if(entered!==expected)throw new HttpError(400,'كود الاستلام غير صحيح — تأكد من الكود الظاهر على موبايل المندوب')
   order.pickupVerifiedAt=Date.now()
   await save(next)
   publish()
   return send(200,{ok:true,pickupVerifiedAt:order.pickupVerifiedAt,order:publicOrder(order)})
  }
  if(method==='POST'&&resource==='orders'){
   const receiptId=str(data,'receiptId')
   const existing=state.orders.find(o=>o.restaurantId===restaurant.id&&o.receiptId===receiptId)
   if(existing){
    // An operations commit can succeed before a receipt link is written. A repeated request repairs it.
    try{receipts.link(restaurant.id,receiptId,existing.id)}catch{/* An expired or legacy receipt leaves the existing order intact. */}
    return send(200,publicOrder(existing))
   }
   receipts.authorize(restaurant.id,receiptId)
   const order=await createOrder(restaurant.id,receiptId,Date.now())
   const next=structuredClone(state)
   if(tick(next,Date.now()))await save(next)
   publish()
   return send(201,publicOrder(state.orders.find(item=>item.id===order.id)!))
  }
  throw new HttpError(404,'Unknown endpoint')
 }catch(e){
  send(e instanceof ReceiptRateLimit?429:e instanceof HttpError?e.status:400,{error:e instanceof Error?e.message:'Request failed'})
 }
 async function receiptAction(tenantId:string,id:string,operation:string|undefined,method:string,actor:string,data?:Data){
  try{
   if(method==='GET'&&operation==='image')return sendImage(await receipts.image(tenantId,id,actor))
   if(method==='GET'&&operation==='status')return send(200,receipts.status(tenantId,id))
   if(method==='GET'&&!operation)return send(200,receipts.detail(tenantId,id,actor))
   if(method==='DELETE'&&!operation){receipts.delete(tenantId,id,actor);return send(200,{ok:true})}
   if(method==='POST'&&operation==='retry')return send(202,receipts.retry(tenantId,id,actor))
   if(method==='POST'&&['approve','correct','reject'].includes(operation??'')){
    const payload=data??await parse(req)
    const reviewed=receipts.review(tenantId,id,operation as 'approve'|'correct'|'reject',payload.fields,actor)
    await processReceiptRequests();publish()
    return send(200,reviewed)
   }
   throw new HttpError(404,'Unknown receipt operation')
  }catch(e){
   send(e instanceof ReceiptRateLimit?429:e instanceof HttpError?e.status:e instanceof Error&&e.message==='Receipt unavailable'?404:400,{error:e instanceof Error?e.message:'Request failed'})
  }
 }
}
function authorizeRealtime(req:IncomingMessage){
 const path=new URL(req.url??'/','http://localhost').pathname
 const protocols=String(req.headers['sec-websocket-protocol']??'').split(',').map(p=>p.trim())
 if(!protocols.includes('alalamia.v1'))return undefined
 const credential=protocols.find(p=>p.startsWith('auth.'))?.slice(5)??String(req.headers.authorization??'').replace(/^Bearer /,'')
 if(path==='/api/admin/live'&&allowedAdminOrigin(req.headers.origin,req.headers.host)){
  const role=staffRole(credential)
  if(role)return {snapshot:()=>staffRole(credential)!==role?undefined:permits(role,'finance-read')?snapshot():limitedSnapshot()}
  if(!credential&&simulator&&equal(String(req.headers['x-local-admin']??''),key))return {snapshot}
 }
 if(path==='/api/restaurant/live'&&tenant(credential))return {snapshot:()=>{
  const restaurant=tenant(credential)
  return restaurant?trackingView(state,restaurant.id,Date.now()):undefined
 }}
 if(path==='/api/rider/live'||path==='/api/v1/rider/live'){
  if(path.includes('/v1/')!==Boolean(findSession(state.mobileAuth,credential,Date.now())))return undefined
  const identity=riderIdentity(credential)
  if(identity)return {snapshot:()=>riderIdentity(credential)?riderView(identity.id,identity.simulated):undefined,receive:async(message:unknown)=>{
   if(!riderIdentity(credential))throw Error('Access revoked')
   if(!message||typeof message!=='object'||Array.isArray(message))throw Error('Invalid tracking message')
   await applyRiderTracking(identity.id,message as Data,identity.simulated)
  }}
 }
 return undefined
}
const flutterDeps:FlutterBridgeDeps={
 getState:()=>state,
 save:async(next)=>{await save(next as Store)},
 publish:()=>publish(),
 simulator,
 demoFinance,
 getDeliveryContact:(restaurantId,receiptId,orderId)=>receipts.deliveryContact(restaurantId,receiptId,orderId)
}
const server=createServer(handleRequest)
const flutterWs=attachFlutterWebSocket(flutterDeps)
server.on('upgrade',(req,socket,head)=>{flutterWs.handleUpgrade(req,socket,head)})
const publishLocal=attachRealtime(server,authorizeRealtime)
const mobileHost=process.env.ALALAMIA_MOBILE_TLS_HOST
let publishMobile:ReturnType<typeof attachRealtime>|undefined
let mobileServer:ReturnType<typeof createHttpsServer>|undefined
if(mobileHost){
 const [a,b]=mobileHost.split('.').map(Number)
 if(!isIPv4(mobileHost)||!(a===10||a===192&&b===168||a===172&&b>=16&&b<=31))throw Error('Mobile TLS listener requires an explicit private IPv4 address')
 const tlsPort=Number(process.env.ALALAMIA_MOBILE_TLS_PORT??8443)
 const cert=process.env.ALALAMIA_MOBILE_TLS_CERT,keyFile=process.env.ALALAMIA_MOBILE_TLS_KEY
 if(!Number.isInteger(tlsPort)||tlsPort<1024||tlsPort>65535||!cert||!keyFile)throw Error('Mobile TLS listener requires certificate, key and a valid unprivileged port')
 mobileServer=createHttpsServer({cert:readFileSync(cert),key:readFileSync(keyFile),minVersion:'TLSv1.2'},(req,res)=>{
  let path:string
  try{path=new URL(req.url??'/','http://localhost').pathname}catch{res.writeHead(400);res.end();return}
  if(!path.startsWith('/api/v1/rider/')){res.writeHead(404);res.end();return}
  void handleRequest(req,res)
 })
 publishMobile=attachRealtime(mobileServer,req=>req.url==='/api/v1/rider/live'?authorizeRealtime(req):undefined)
 mobileServer.listen(tlsPort,mobileHost,()=>console.log('Rider TLS API at https://'+mobileHost+':'+tlsPort))
}
function publish(){publishLocal();publishMobile?.();flutterWs.notifyAll()}
const port=Number(process.env.PORT??process.env.ALALAMIA_BACKEND_PORT??4170)
const backendBind=process.env.ALALAMIA_BACKEND_BIND??(process.env.NODE_ENV==='production'?'0.0.0.0':'127.0.0.1')
if(backendBind!=='127.0.0.1'&&backendBind!=='0.0.0.0')throw Error('Backend bind address must be 127.0.0.1 or 0.0.0.0')
server.listen(port,backendBind,()=>console.log('API listening at '+backendBind+':'+port))
let stopping=false
async function shutdown(){
 if(stopping)return
 stopping=true
 clearInterval(deliveryTimer);clearInterval(receiptTimer)
 publishLocal.close();publishMobile?.close();flutterWs.close()
 const servers=mobileServer?[server,mobileServer]:[server]
 try{
  await Promise.all(servers.map(listener=>new Promise<void>((resolve,reject)=>{
   listener.close(error=>error?reject(error):resolve())
  })))
  await receipts.close()
  await operations.close()
 }catch(error){console.error(error);process.exitCode=1}
}
process.on('SIGINT',()=>void shutdown())
process.on('SIGTERM',()=>void shutdown())
