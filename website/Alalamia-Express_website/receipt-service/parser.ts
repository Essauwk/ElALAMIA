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
