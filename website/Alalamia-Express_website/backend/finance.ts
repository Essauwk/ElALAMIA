import {accountBalance,emptyFinance,type FinancialRequest,type Journal,type JournalLine,type Pricing} from '../shared/finance.ts'
import type {Coordinate,Order,State} from '../shared/model.ts'
import type {OrderFinance} from '../shared/finance.ts'
import type {ReceiptFields} from '../shared/receipts.ts'
import {distance} from '../shared/geo.ts'
import {parseCoordinatePair} from '../shared/coordinate-paste.ts'

export function positiveMinor(value:unknown){
 if(typeof value!=='number'||!Number.isSafeInteger(value)||value<=0||value>100_000_000)throw Error('Provide a positive integer amount in EGP minor units')
 return value
}
export function receiptMinor(value:string|null|undefined){
 if(value==null||!/^\d{1,7}(?:\.\d{1,2})?$/.test(value))return undefined
 const [whole,fraction='']=value.split('.')
 return Number(whole)*100+Number(fraction.padEnd(2,'0'))
}
export function priceReceipt(rule:Pricing|undefined,fields:ReceiptFields|null,pickup:Coordinate|undefined):OrderFinance|undefined{
 if(!rule||!fields)return undefined
 const cod=receiptMinor(fields.cod)
 const codMinor=fields.payment==='prepaid'?(cod===undefined||cod===0?0:undefined):cod
 if(codMinor===undefined)return undefined
 const result:OrderFinance={rule,codMinor}
 if(rule.straightLineRateMinor){
  const destination=fields.coordinates?parseCoordinatePair(fields.coordinates):undefined
  if(!destination||!pickup)return undefined
  result.distanceFeeMinor=Math.round(Math.round(distance(pickup,destination))*rule.straightLineRateMinor/1000)
 }
 if(rule.commissionBasisPoints){
  const food=receiptMinor(fields.food)
  if(food===undefined)return undefined
  result.commissionMinor=Math.round(food*rule.commissionBasisPoints/10_000)
 }
 return result
}
class JournalPostingError extends Error {}
function post(state:State,entry:Journal){
 const finance=state.finance??=emptyFinance()
 if(finance.journal.some(e=>e.id===entry.id))return
 if(entry.at<=finance.closedThrough)throw new JournalPostingError('Accounting period is closed')
 if(!entry.lines.every(line=>Number.isSafeInteger(line.minor))||entry.lines.reduce((sum,line)=>sum+line.minor,0)!==0)throw new JournalPostingError('Journal entry must balance')
 if(entry.lines.some(line=>line.minor!==0))finance.journal.push({...entry,lines:entry.lines.filter(line=>line.minor!==0)})
}
export function pickRule(state:State,restaurantId:string,now:number,demo:boolean):Pricing|undefined{
 const zone=state.restaurants.find(r=>r.id===restaurantId)?.zone
 const priority=(r:Pricing)=>r.restaurantId?2:r.zoneId?1:0
 return state.finance?.rules.filter(r=>r.effectiveAt<=now&&(!r.synthetic||demo)&&(!r.restaurantId||r.restaurantId===restaurantId)&&(!r.zoneId||r.zoneId===zone))
  .sort((a,b)=>priority(b)-priority(a)||b.effectiveAt-a.effectiveAt).at(0)
  ??(demo?{id:'synthetic-demo-v1',effectiveAt:0,feeMinor:2500,riderMinor:1500,synthetic:true,allowCashRefund:true}:undefined)
}
export function collectCash(state:State,order:Order,now:number){
 const finance=order.finance
 if(!finance||finance.codMinor<=0)throw Error('This order has no configured cash collection')
 if(finance.rule.synthetic&&process.env.NODE_ENV==='production')throw Error('Synthetic finance cannot post in production')
 if(finance.collectedAt!==undefined)return
 post(state,{id:order.id+':collection',at:now,reference:order.id,kind:'collection',riderId:order.riderId,restaurantId:order.restaurantId,
  lines:[{account:'rider_cash',minor:finance.codMinor},{account:'restaurant_payable',minor:-finance.codMinor}]})
 finance.collectedAt=now
}
export function postDelivery(state:State,order:Order,now:number){
 const finance=order.finance
 if(!finance){order.financialStatus='unconfigured';return}
 if(finance.rule.synthetic&&process.env.NODE_ENV==='production')throw Error('Synthetic finance cannot post in production')
 if(finance.codMinor>0&&finance.collectedAt===undefined)throw Error('Confirm cash collection before delivery')
 const feeMinor=finance.rule.feeMinor+(finance.distanceFeeMinor??0)
 const riderMinor=finance.rule.riderMinor,commission=finance.commissionMinor??0
 try{
  post(state,{id:order.id+':delivery',at:now,reference:order.id,kind:'delivery',riderId:order.riderId,restaurantId:order.restaurantId,
   lines:[{account:'restaurant_receivable',minor:feeMinor+commission},{account:'delivery_revenue',minor:-feeMinor},{account:'commission_revenue',minor:-commission},{account:'rider_compensation',minor:riderMinor},{account:'rider_payable',minor:-riderMinor}]})
  order.financialStatus='posted'
 }catch(error){
  if(!(error instanceof JournalPostingError))throw error
  order.financialStatus='pending'
 }
}
export function retryPendingDeliveries(state:State){
 let changed=false
 for(const order of state.orders){
  if(order.financialStatus!=='pending')continue
  if(order.finance?.rule.synthetic&&process.env.NODE_ENV==='production')continue
  if(order.status==='delivered'&&order.delivered!==undefined)postDelivery(state,order,order.delivered)
  else if(order.endedAt!==undefined)postOrderException(state,order,order.endedAt)
  if(order.financialStatus!=='pending')changed=true
 }
 return changed
}
export function postOrderException(state:State,order:Order,now:number){
 const rule=order.finance?.rule
 const minor=order.status==='cancelled'?rule?.cancellationMinor:order.returnTrip?.receivedAt!==undefined?rule?.returnMinor:undefined
 if(minor===undefined||rule?.synthetic&&process.env.NODE_ENV==='production'){order.financialStatus='unconfigured';return}
 try{
  post(state,{id:order.id+':exception',at:now,reference:order.id,kind:order.status==='cancelled'?'cancellation-charge':'return-charge',restaurantId:order.restaurantId,
   lines:[{account:'restaurant_receivable',minor},{account:'delivery_revenue',minor:-minor}]})
  order.financialStatus='posted'
 }catch(error){
  if(!(error instanceof JournalPostingError))throw error
  order.financialStatus='pending'
 }
}
export function updateFinancialRequest(state:State,request:FinancialRequest,action:string,now:number){
 const journal=state.finance?.journal??[]
 if(action==='approve'&&request.status==='pending')request.status='approved'
 else if(action==='reject'&&request.status==='pending')request.status='rejected'
 else if(action==='post'&&request.status==='approved'){
  const {kind,minor,partyId,id}=request
  const riderId=kind==='remittance'||kind==='rider-payment'||kind==='rider-bonus'||kind==='rider-deduction'?partyId:undefined
  const order=kind==='customer-refund'?state.orders.find(item=>item.id===partyId):undefined
  const restaurantId=kind==='restaurant-payment'||kind==='restaurant-receipt'?partyId:order?.restaurantId
  const partyEntries=journal.filter(entry=>riderId?entry.riderId===riderId:entry.restaurantId===restaurantId)
  const lines:JournalLine[]=kind==='expense'?[{account:'operating_expense',minor},{account:'company_cash',minor:-minor}]
   :kind==='rider-bonus'?[{account:'rider_compensation',minor},{account:'rider_payable',minor:-minor}]
   :kind==='rider-deduction'?[{account:'rider_payable',minor},{account:'rider_compensation',minor:-minor}]
   :kind==='remittance'?[{account:'company_cash',minor},{account:'rider_cash',minor:-minor}]
   :kind==='restaurant-receipt'?[{account:'company_cash',minor},{account:'restaurant_receivable',minor:-minor}]
   :[{account:kind==='rider-payment'?'rider_payable':'restaurant_payable',minor},{account:'company_cash',minor:-minor}]
  if(kind==='customer-refund'){
   const financial=order?.finance
   if(order?.status!=='delivered'||financial?.collectedAt===undefined||!financial.rule.allowCashRefund||
    (financial.rule.synthetic&&process.env.NODE_ENV==='production'))throw Error('Refund policy unavailable for this order')
   const refunds=(state.finance?.requests??[]).filter(item=>item.kind===kind&&item.partyId===order.id&&item.status==='posted')
   if(minor+refunds.reduce((total,item)=>total+item.minor,0)>financial.codMinor)throw Error('Refund exceeds collected cash')
   if(partyEntries.some(entry=>entry.kind==='restaurant-payment'&&entry.at>=financial.collectedAt!))throw Error('Restaurant payment requires refund reconciliation')
   if(accountBalance(journal,'company_cash')<minor)throw Error('Insufficient company cash to confirm the refund')
  }
  if(kind!=='expense'&&kind!=='rider-bonus'){
   const available=kind==='remittance'?accountBalance(partyEntries,'rider_cash')
    :kind==='restaurant-receipt'?accountBalance(partyEntries,'restaurant_receivable')
    :-accountBalance(partyEntries,kind==='rider-payment'||kind==='rider-deduction'?'rider_payable':'restaurant_payable')
   if(minor>available)throw Error('Amount exceeds the posted outstanding balance')
  }
  post(state,{id,at:now,reference:order?.id??request.reference,kind,riderId,restaurantId,lines})
  request.status='posted'
 }else if(action==='reverse'&&request.status==='posted'){
  const entry=journal.find(entry=>entry.id===request.id)
  if(!entry)throw Error('Posted journal entry unavailable')
  post(state,{...entry,id:entry.id+':reversal',kind:'reversal',at:now,lines:entry.lines.map(line=>({...line,minor:-line.minor}))})
  request.status='reversed'
 }else if(!((action==='approve'&&request.status==='approved')||(action==='reject'&&request.status==='rejected')||(action==='post'&&request.status==='posted')||(action==='reverse'&&request.status==='reversed')))throw Error('Invalid financial request transition')
 else return
 request.updated=now
}
