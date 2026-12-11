import {receiptFields,type ExtractedFields,type FieldKey,type ReceiptFields} from '../shared/receipts.ts'
import {lineKey} from './ocr.ts'
import {parseCoordinatePair} from '../shared/coordinate-paste.ts'
const labels:Record<FieldKey,string[]>={
 food:['food amount','food subtotal','قيمة الطعام'],
 deliveryFee:['delivery fee','delivery charge','رسوم التوصيل'],
 payment:['payment method','payment','طريقة الدفع'],
 coordinates:['delivery coordinates','customer coordinates','إحداثيات التوصيل'],
 name:['customer name','customer','recipient','اسم العميل','اسم الزبون','العميل','الزبون','اسم المستلم'],
 phone:['customer mobile','customer mobile number','customer phone','customer phone number','customer telephone','recipient phone','delivery phone','هاتف العميل','تليفون العميل','رقم هاتف العميل','رقم تليفون العميل','رقم العميل','موبايل العميل','رقم موبايل العميل','جوال العميل'],
 address:['delivery address','customer address','address','عنوان التوصيل','عنوان العميل','العنوان'],
 restaurant:['restaurant name','restaurant','store name','المطعم','اسم المطعم'],
 reference:['external order reference','order reference','order number','order no','order id','ref','رقم الطلب','مرجع الطلب'],
 date:['receipt date','order date','date and time','date','التاريخ والوقت','تاريخ الطلب','التاريخ'],
 total:['order total','grand total','total','الإجمالي','اجمالي الطلب','اجمالي','المجموع'],
 cod:['cash on delivery','cod amount','cod','الدفع عند الاستلام','التحصيل عند الاستلام','تحصيل','المبلغ عند الاستلام']
}
export const digits=(value:string)=>value.replace(/[٠-٩۰-۹]/g,digit=>String(digit.charCodeAt(0)&15)).replace(/[\u200e\u200f\u202a-\u202e]/g,'')
export function normalizePhone(value:string){
 let phone=digits(value).trim().replace(/[\s().-]/g,'')
 if(phone.startsWith('+20'))phone='0'+phone.slice(3)
 else if(phone.startsWith('0020'))phone='0'+phone.slice(4)
 else if(/^20[0-9]{10}$/.test(phone))phone='0'+phone.slice(2)
 return /^01[0125][0-9]{8}$/.test(phone)?'+20'+phone.slice(1):null
}
function labelKey(value:string){
 return digits(value.toLowerCase()).normalize('NFKC').replace(/[أإآ]/g,'ا').replace(/[\u064b-\u065fـ]/g,'').trim().replace(/[\s.#_-]+/g,' ')
}
const lookup=new Map(Object.entries(labels).flatMap(([field,names])=>names.map(name=>[labelKey(name),field as FieldKey] as const)))
export const emptyFields=()=>Object.fromEntries(receiptFields.map(key=>[key,{raw:null,value:null,confidence:null}])) as ExtractedFields
function normalize(key:FieldKey,raw:string):string|null{
 const clean=digits(raw).trim()
 if(key==='phone')return normalizePhone(clean)
 if(key==='coordinates'){
  const point=parseCoordinatePair(clean)
  return point?point.lat+', '+point.lng:null
 }
 if(key==='date'){
  const parts=/^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:\s+(\d{1,2}):(\d{2}))?$/.exec(clean)
  if(!parts||(parts[1].length!==4&&parts[3].length!==4))return null
  const [year,day]=parts[1].length===4?[Number(parts[1]),Number(parts[3])]:[Number(parts[3]),Number(parts[1])]
  const month=Number(parts[2]),hours=Number(parts[4]??0),minutes=Number(parts[5]??0)
  const check=new Date(Date.UTC(year,month-1,day))
  if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day||hours>23||minutes>59)return null
  const pad=(n:number)=>String(n).padStart(2,'0')
  return year+'-'+pad(month)+'-'+pad(day)+(parts[4]?' '+pad(hours)+':'+pad(minutes):'')
 }
 if(key==='payment'){
  const method=labelKey(clean)
  if(['cash','cod','cash on delivery','نقدي','الدفع عند الاستلام'].includes(method))return 'cash'
  if(['prepaid','paid online','online payment','مدفوع مسبقا','دفع الكتروني'].includes(method))return 'prepaid'
  return null
 }
 if(key==='total'||key==='cod'||key==='food'||key==='deliveryFee'){
  const amount=clean.replace(/(?:EGP|جنيه|ج\.?\s*م\.?)\s*$/i,'').replace(/^(?:EGP)\s*/i,'').replace(/٬/g,',').replace(/٫/g,'.').trim()
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amount))return null
  const number=Number(amount.replace(/,/g,''))
  return Number.isFinite(number)&&number<=1_000_000?number.toFixed(2):null
 }
 if((key==='name'||key==='restaurant')&&!/\p{L}/u.test(clean))return null
 return clean.length>=2&&clean.length<=400?clean:null
}
function splitLabel(line:string){
 const separators=[...line.matchAll(/[:：]/g)]
 const left=separators[0]?.index,right=separators.at(-1)?.index
 if(left!==undefined&&right!==undefined){
  const prefix=lookup.get(labelKey(line.slice(0,left)))
  if(prefix)return {field:prefix,raw:line.slice(left+1).trim()}
  const suffix=lookup.get(labelKey(line.slice(right+1)))
  if(suffix)return {field:suffix,raw:line.slice(0,right).trim()}
  return undefined
 }
 const words=[...line.matchAll(/\S+/g)]
 for(let size=Math.min(5,words.length-1);size>=1;size--){
  const end=words[size].index
  const field=lookup.get(labelKey(line.slice(0,end)))
  if(field)return {field,raw:line.slice(end).trim()}
 }
 return undefined
}
export function parseReceipt(text:string,confidence:number,lineConfidence:Record<string,number>={}){
 const fields=emptyFields()
 const warnings:string[]=[]
 const candidates=new Map<FieldKey,{raw:string;score:number}[]>()
 // A customer phone must have an explicit customer-side label. Unlabeled and restaurant numbers are never promoted.
 for(const line of text.split(/\r?\n/).map(line=>line.trim())){
  const part=splitLabel(line)
  if(part?.raw)candidates.set(part.field,[...(candidates.get(part.field)??[]),{raw:part.raw,score:lineConfidence[lineKey(line)]??confidence}])
 }
 for(const key of receiptFields){
  const values=candidates.get(key)??[]
  if(!values.length){warnings.push('missing:'+key);continue}
  const unique=new Set(values.map(({raw})=>normalize(key,raw)))
  const score=Math.round(Math.min(...values.map(value=>value.score)))
  const value=unique.size===1&&score>=50?[...unique][0]:null
  fields[key]={raw:values.map(({raw})=>raw).join(' | '),value,confidence:score}
  if(value===null)warnings.push('uncertain:'+key)
 }
 return {fields,warnings}
}
export function reviewFields(input:unknown):ReceiptFields{
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Provide receipt review fields')
 const values=input as Record<string,unknown>
 return Object.fromEntries(receiptFields.map(key=>{
  const value=values[key]
  if(value==null||value==='')return [key,null]
  if(typeof value!=='string'||value.length>400)throw Error('Invalid receipt field: '+key)
  const normalized=normalize(key,value)
  if(normalized===null)throw Error('Invalid receipt field: '+key)
  return [key,normalized]
 })) as ReceiptFields
}
export const fieldValues=(fields:ExtractedFields):ReceiptFields=>Object.fromEntries(receiptFields.map(key=>[key,fields[key].value])) as ReceiptFields

export type SmartReceiptDraft={
 name:string
 phone:string
 address:string
 itemsText:string
 total:string
 deliveryFee:string
 reference:string
 coordinates:string
}

function cleanLineVal(line:string,re:RegExp){
 const m=re.exec(line)
 if(!m)return ''
 return m[1].replace(/^[\s:：\-–—.=•،]+/,'').replace(/[\s:：\-–—.=]+$/,'').trim()
}

function lastNumberOnLine(line:string){
 const nums=[...digits(line).replace(/٬/g,',').replace(/٫/g,'.').matchAll(/(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?/g)]
 if(!nums.length)return ''
 const val=Number(nums[nums.length-1][0].replace(/,/g,''))
 return Number.isFinite(val)&&val>0&&val<100000?String(val):''
}

export function extractSmartDraft(text:string,extracted:ExtractedFields,corrected?:ReceiptFields):SmartReceiptDraft{
 const lines=text.split(/\r?\n/).map(l=>digits(l).replace(/\s+/g,' ').trim()).filter(Boolean)
 const usedLines=new Set<number>()

 let phone=corrected?.phone??extracted.phone.value??(extracted.phone.raw?normalizePhone(extracted.phone.raw)??extracted.phone.raw:'')??''
 let phoneLineIdx=-1
 if(phone){
  const localPhone=phone.startsWith('+20')?'0'+phone.slice(3):phone
  phoneLineIdx=lines.findIndex(l=>l.replace(/[\s().-]+/g,'').includes(localPhone))
  if(phoneLineIdx>=0)usedLines.add(phoneLineIdx)
 }else{
  for(let i=0;i<lines.length;i++){
   const line=lines[i]
   if(/(?:مطعم|restaurant|hotline|الخط الساخن|شكاوى|اداره|إدارة)/i.test(line))continue
   const compact=line.replace(/[\s().-]+/g,'')
   const m=/(?:\+?20|0020)?(0?1[0125]\d{8})/.exec(compact)
   if(m){
    const local=m[1].startsWith('0')?m[1]:'0'+m[1]
    phone=local
    phoneLineIdx=i
    usedLines.add(i)
    break
   }
  }
 }
 if(phone.startsWith('+20'))phone='0'+phone.slice(3)

 let name=corrected?.name??extracted.name.value??extracted.name.raw??''
 if(!name){
  const nameRe=/(?:اسم\s*العميل|سم\s*العميل|اسم\s*الزبون|العميل|عميل|الزبون|الاسم|اسم\s*المستلم|المستلم|customer\s*name|customer|client|recipient|name)\s*[:：\-–—.]?\s*(.+)$/i
  for(let i=0;i<lines.length;i++){
   const val=cleanLineVal(lines[i],nameRe)
   if(val&&val.length>=2&&val.length<=80&&/\p{L}/u.test(val)&&!/(?:01[0125]\d{7}|توصيل|اجمالي|إجمالي|فاتور|total|phone|address)/i.test(val)){
    name=val
    usedLines.add(i)
    break
   }
  }
 }
 // Fallback: if name is still empty, check the line directly above the customer phone line
 if(!name&&phoneLineIdx>0&&!usedLines.has(phoneLineIdx-1)){
  const prev=lines[phoneLineIdx-1]
  if(!/\d{4,}/.test(prev)&&!/(?:مطعم|restaurant|تاريخ|date|فاتور|invoice|هاتف|phone|توصيل|اجمالي|total)/i.test(prev)){
   const afterColon=prev.includes(':')?prev.split(':').slice(1).join(':').trim():prev.trim()
   if(afterColon.length>=3&&afterColon.length<=60&&/\p{L}/u.test(afterColon)){
    name=afterColon
    usedLines.add(phoneLineIdx-1)
   }
  }
 }
 name=name.replace(/^[\s:：\-–—.=•،]+/,'').trim()

 let address=corrected?.address??extracted.address.value??extracted.address.raw??''
 if(address){
  const addrIdx=lines.findIndex(l=>l.includes(address.slice(0,Math.min(12,address.length))))
  if(addrIdx>=0)usedLines.add(addrIdx)
 }else{
  const addrLabelRe=/(?:عنوان\s*التوصيل|عنوان\s*العميل|العنوان|عنوان|delivery\s*address|customer\s*address|address)\s*[:：\-–—.]?\s*(.+)$/i
  const addrHintRe=/(?:شارع|ش\/|ش\s|عمارة|عماره|برج|دور|الدور|شقة|شقه|بجوار|امام|أمام|خلف|ميدان|منطقة|منطقه|حي\s|مدينة|مدينه|طريق|كوبري|كوبرى|دسوق|كفر|القاهرة|الجيزة|الاسكندرية|المعادي|نصر|street|st\.|bldg|floor|apt)/i
  const parts:string[]=[]
  for(let i=0;i<lines.length;i++){
   const line=lines[i]
   const labeled=cleanLineVal(line,addrLabelRe)
   if(labeled&&labeled.length>=3){
    parts.push(labeled)
    usedLines.add(i)
    if(i+1<lines.length&&addrHintRe.test(lines[i+1])&&!/01[0125]\d{8}/.test(lines[i+1])){
     parts.push(lines[i+1])
     usedLines.add(i+1)
    }
    break
   }
   // Catch garbled "عنوان التوصيل: <address text>" where OCR corrupted "عنوان" but kept "التوصيل:" followed by non-numeric text
   const garbledAddr=/التوصيل\s*[:：\-–—.]\s*(.+)$/.exec(line)
   if(garbledAddr&&garbledAddr[1].trim().length>=8&&/\p{L}{3,}/u.test(garbledAddr[1])){
    parts.push(garbledAddr[1].trim())
    usedLines.add(i)
    break
   }
  }
  if(!parts.length){
   for(let i=0;i<lines.length;i++){
    if(usedLines.has(i))continue
    if(addrHintRe.test(lines[i])&&lines[i].length>=5&&lines[i].length<=160){
     parts.push(lines[i])
     usedLines.add(i)
     if(parts.length>=2)break
    }
   }
  }
  address=parts.join(' - ')
 }

 let deliveryFee=corrected?.deliveryFee??extracted.deliveryFee.value??extracted.deliveryFee.raw??''
 if(!deliveryFee){
  for(let i=0;i<lines.length;i++){
   if(/(?:رسوم\s*التوصيل|التوصيل|توصيل|دليفري|دليفرى|شحن|delivery|shipping)/i.test(lines[i])){
    // Only treat as delivery fee line if it's NOT the address line (address has long Arabic text)
    if(usedLines.has(i))continue
    const num=lastNumberOnLine(lines[i])
    if(num){deliveryFee=num;usedLines.add(i);break}
   }
  }
 }

 let total=corrected?.total??extracted.total.value??corrected?.cod??extracted.cod.value??extracted.total.raw??''
 if(!total){
  for(let i=lines.length-1;i>=0;i--){
   if(/(?:الإجمالي|الاجمالى|اجمالي|المطلوب|الصافي|الصافى|صافي|المجموع|الحساب|grand\s*total|net\s*total|total|amount\s*due)/i.test(lines[i])){
    const num=lastNumberOnLine(lines[i])
    if(num){total=num;usedLines.add(i);break}
   }
  }
 }

 let reference=corrected?.reference??extracted.reference.value??extracted.reference.raw??''
 if(!reference){
  const refRe=/(?:رقم\s*الطلب|رقم\s*الفاتورة|رقم\s*الفاتوره|فاتورة|فاتوره|أوردر|اوردر|طلب|order\s*(?:no|#|id|ref)?|invoice\s*(?:no|#)?|ref)[\s:：#\-–—]+([A-Za-z0-9-]{2,20})/i
  for(let i=0;i<lines.length;i++){
   const m=refRe.exec(lines[i])
   if(m){reference=m[1];usedLines.add(i);break}
  }
 }

 const anyMetaKeywordRe=/(?:المطعم|اسم\s*المطعم|تاريخ|التاريخ|الوقت|date|time|كاشير|cashier|فرع|branch|شكراً|شكرا|thank|welcome|أهلاً|اهلا|ضريبة|ضريبه|vat|tax|خصم|discount|نقدي|نقدى|cash|مدفوع|paid|باقي|الباقي|change|هاتف|تليفون|موبايل|phone|tel|mobile|عميل|العميل|اسم\s*العميل|عنوان|العنوان|رسوم|توصيل|التوصيل|دليفري|اجمالي|إجمالي|الإجمالي|الاجمالى|المجموع|الصافي|الصافى|صافي|المطلوب|التحصيل|restaurant|customer|order\s*(?:id|no|ref|total|date)|delivery|grand\s*total|net\s*total|total|subtotal|invoice|receipt|فاتورة|رقم\s*الطلب|رقم\s*الفاتور)/i
 const itemLines:string[]=[]
 for(let i=0;i<lines.length;i++){
  if(usedLines.has(i))continue
  const line=lines[i]
  if(line.length<3||line.length>90)continue
  if(splitLabel(line))continue
  if(anyMetaKeywordRe.test(line))continue
  if(/(?:01[0125]\d{7}|https?:\/\/|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})/i.test(line))continue
  // Keep lines that contain letters AND a number (qty or price), which strongly indicates an order item
  if(/\p{L}/u.test(line)&&/\d/.test(line)){
   itemLines.push(line)
   if(itemLines.length>=12)break
  }
 }

 return {
  name,
  phone,
  address,
  itemsText:itemLines.join('\n'),
  total,
  deliveryFee,
  reference,
  coordinates:corrected?.coordinates??extracted.coordinates.value??''
 }
}
