import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {collectCash,pickRule,postDelivery,priceReceipt,retryPendingDeliveries,updateFinancialRequest} from './finance.ts'
import {emptyFinance,financialReport,type FinancialRequest} from '../shared/finance.ts'
import {walletDetails,type Order} from '../shared/model.ts'
import {advance,endOrder,evaluateDispatch,respond,seed,tick} from './dispatch.ts'
import {openOperations} from './operations-store.ts'

test('cash collection and delivery reconcile without duplicate posting; remittance restores dispatch',()=>{
 const state=seed(),now=Date.now(),rider=state.riders[0],restaurant=state.restaurants[0]
 rider.location={...rider.location!,...restaurant.position,timestamp:now}
 rider.heartbeat=now;rider.connected=true;rider.debtLimit=100
 state.shifts.push({id:'shift',riderId:rider.id,start:now})
 const rule=pickRule(state,restaurant.id,now,true)!
 const order:Order={id:'cash',riderId:rider.id,restaurantId:restaurant.id,receiptId:'receipt',status:'picked_up',created:now,events:[],finance:{rule,codMinor:12550}}
 assert.throws(()=>postDelivery(state,order,now),/cash collection/)
 collectCash(state,order,now);collectCash(state,order,now)
 postDelivery(state,order,now);postDelivery(state,order,now)
 assert.equal(state.finance!.journal.length,2)
 assert.deepEqual(walletDetails(state,rider.id),{cashMinor:12550,earningsMinor:1500,liabilityMinor:12550,remainingMinor:0,legacyMinor:0})
 assert.ok(evaluateDispatch(state,order,now).riders[0].reasons.includes('debt_limit'))
 const request:FinancialRequest={id:'settle',kind:'remittance',minor:12550,partyId:rider.id,reference:'synthetic settlement',reason:'test',created:now,updated:now,status:'pending'}
 updateFinancialRequest(state,request,'approve',now)
 assert.equal(walletDetails(state,rider.id).cashMinor,12550)
 updateFinancialRequest(state,request,'post',now);updateFinancialRequest(state,request,'post',now)
 assert.equal(evaluateDispatch(state,order,now).nextRiderId,rider.id)
 const report=financialReport(state.finance!.journal)
 assert.equal(report.imbalanceMinor,0)
 assert.equal(report.revenueMinor,2500)
 assert.equal(report.netMinor,1000)
 assert.equal(report.cashMovementMinor,12550)
 assert.equal(report.trialBalance.find(item=>item.account==='restaurant_payable')?.minor,-12550)
 const prepaid={...order,id:'prepaid',finance:{rule,codMinor:0}}
 postDelivery(state,prepaid,now)
 assert.equal(walletDetails(state,rider.id).cashMinor,0)
 assert.equal(walletDetails(state,rider.id).earningsMinor,3000)
 updateFinancialRequest(state,request,'reverse',now)
 assert.equal(walletDetails(state,rider.id).cashMinor,12550)
 assert.ok(state.finance!.journal.every(entry=>entry.lines.reduce((sum,line)=>sum+line.minor,0)===0))
})

test('operations migration preserves legacy input and rejects stale writes',async()=>{
 const root=mkdtempSync(join('.runtime','migration-test-'))
 const path=join(root,'operations.json')
 const legacy={orders:[{id:'historical'}],codes:{shop:'synthetic-code'}}
 writeFileSync(path,JSON.stringify(legacy))
 const init=(value?:string)=>JSON.parse(value!) as typeof legacy
 const first=await openOperations(root,init)
 assert.deepEqual(first.initial,legacy)
 assert.deepEqual(JSON.parse(readFileSync(path+'.pre-sqlite','utf8')),legacy)
 const stale=await openOperations(root,init)
 first.save({...legacy,orders:[...legacy.orders,{id:'new'}]})
 assert.throws(()=>stale.save(legacy),/another process/)
 assert.equal((await openOperations(root,init)).initial.orders.length,2)
 assert.deepEqual(JSON.parse(readFileSync(path,'utf8')),legacy)
})

test('pricing uses saved rule versions, explicit food subtotal and approved coordinates',()=>{
 const state=seed(),now=Date.now(),restaurant=state.restaurants[0]
 state.finance=emptyFinance()
 const base={id:'base',effectiveAt:now-1,feeMinor:2500,riderMinor:1500,commissionBasisPoints:500,straightLineRateMinor:200,synthetic:false}
 const specific={...base,id:'specific',restaurantId:restaurant.id}
 state.finance.rules.push(base,specific,{...specific,id:'future',effectiveAt:now+1000,feeMinor:8000})
 assert.equal(pickRule(state,restaurant.id,now,false)?.id,'specific')
 const fields={name:null,phone:null,address:null,restaurant:null,reference:null,date:null,total:'200.00',cod:'125.50',food:'100.00',coordinates:'30.0556, 31.2341'}
 assert.equal(priceReceipt(specific,{...fields,food:null},restaurant.position),undefined)
 assert.equal(priceReceipt(specific,{...fields,coordinates:null},restaurant.position),undefined)
 const finance=priceReceipt(specific,fields,restaurant.position)!
 assert.equal(finance.commissionMinor,500)
 assert.equal(finance.codMinor,12550)
 assert.equal(finance.distanceFeeMinor,222)
 const order:Order={id:'priced',restaurantId:restaurant.id,riderId:state.riders[0].id,receiptId:'receipt',created:now,status:'picked_up',events:[],finance}
 collectCash(state,order,now+1001)
 postDelivery(state,order,now+1002)
 assert.equal(pickRule(state,restaurant.id,now+1002,false)?.id,'future')
 const report=financialReport(state.finance.journal)
 assert.equal(report.revenueMinor,3222)
 assert.equal(report.imbalanceMinor,0)
})

test('delivery retains pending finance after posting failure and retries once the period reopens',()=>{
 const state=seed(),now=Date.now(),restaurant=state.restaurants[0]
 state.finance={...emptyFinance(),closedThrough:now}
 const rule=pickRule(state,restaurant.id,now,true)!
 const order:Order={id:'closing-day',restaurantId:restaurant.id,riderId:state.riders[0].id,receiptId:'receipt',created:now-60_000,status:'picked_up',pickedUp:now-30_000,events:[],finance:{rule,codMinor:0}}
 state.orders.push(order)
 advance(state,order,'deliver',now)
 assert.equal(order.financialStatus,'pending')
 assert.equal(order.status,'delivered')
 assert.equal(retryPendingDeliveries(state),false)
 state.finance.closedThrough=now-1
 assert.equal(retryPendingDeliveries(state),true)
 assert.equal(retryPendingDeliveries(state),false)
 assert.equal(state.finance.journal[0].at,now)
 assert.equal(state.finance.journal.length,1)
})

test('simulated day reconciles 30 orders across five riders, three restaurants and two zones',()=>{
 const state=seed(),start=Date.now()
 const north=(lat:number)=>lat+.07
 const restaurant=state.restaurants[0],zone=state.zones[0]
 state.zones.push({...zone,id:'north',polygon:zone.polygon.map(point=>({...point,lat:north(point.lat)}))})
 state.restaurants.push({...restaurant,id:'south-2'}, {...restaurant,id:'north-1',zone:'north',position:{...restaurant.position,lat:north(restaurant.position.lat)}})
 state.riders.slice(3).forEach(rider=>{rider.zone='north'})
 for(const rider of state.riders){
  rider.connected=true;rider.debtLimit=140
  state.shifts.push({id:'shift-'+rider.id,riderId:rider.id,start})
 }
 const recheck=(now:number,turn:number)=>{
  for(const [index,rider] of state.riders.entries()){
   const point=state.restaurants.find(shop=>shop.zone===rider.zone)!.position
   const bias=(index+turn)%state.riders.length
   rider.location={...rider.location!,...point,lng:point.lng+bias*.0002,timestamp:now}
   rider.heartbeat=now
  }
 }
 const reconcile=(kind:FinancialRequest['kind'],minor:number,now:number,partyId?:string)=>{
  const id=kind+':'+now+':'+(partyId??'company')
  const request:FinancialRequest={id,kind,minor,partyId,reference:id,reason:'Synthetic simulation',created:now,updated:now,status:'pending'}
  updateFinancialRequest(state,request,'approve',now)
  updateFinancialRequest(state,request,'post',now)
 }
 let debtEvents=0,cashTotal=0,completed=0,rejected=0,expired=0,cancelled=0
 const served=new Set<string>()
 for(let index=0;index<30;index++){
  let now=start+index*60_000
  recheck(now,index)
  const restaurant=state.restaurants[index%state.restaurants.length]
  const rule=pickRule(state,restaurant.id,now,true)!
  const codMinor=index%4===0?0:12550
  const order:Order={id:'order-'+index,restaurantId:restaurant.id,receiptId:'receipt-'+index,created:now,status:'queued',events:[],finance:{rule,codMinor}}
  state.orders.push(order)
  tick(state,now)
  if(index%7===0){endOrder(state,order,'cancelled','Synthetic cancellation',now);cancelled++;continue}
  const first=order.offer!
  assert.ok(first)
  if(index%7===1){respond(state,order,first.riderId,false,now);rejected++}
  if(index%7===2){
   now=first.expires
   recheck(now,index)
   tick(state,now);expired++
   assert.throws(()=>respond(state,order,first.riderId,true,now),/no longer active/)
  }
  const riderId=order.offer!.riderId
  if(index%7===1||index%7===2)assert.notEqual(riderId,first.riderId)
  respond(state,order,riderId,true,now)
  advance(state,order,'pickup',now)
  if(codMinor){collectCash(state,order,now);cashTotal+=codMinor}
  advance(state,order,'deliver',now)
  served.add(riderId)
  completed++
  const wallet=walletDetails(state,riderId)
  if(wallet.remainingMinor===0){
   debtEvents++
   assert.ok(evaluateDispatch(state,{restaurantId:restaurant.id},now).riders.find(rider=>rider.id===riderId)?.reasons.includes('debt_limit'))
   reconcile('remittance',wallet.cashMinor,now,riderId)
   assert.ok(walletDetails(state,riderId).remainingMinor>0)
  }
 }
 const closing=start+31*60_000
 for(const rider of state.riders){
  const money=walletDetails(state,rider.id)
  if(money.cashMinor)reconcile('remittance',money.cashMinor,closing,rider.id)
  if(money.earningsMinor)reconcile('rider-payment',money.earningsMinor,closing,rider.id)
 }
 for(const restaurant of state.restaurants){
  const journal=state.finance!.journal.filter(entry=>entry.restaurantId===restaurant.id)
  const payable=financialReport(journal).outstanding.restaurantPayables
  if(payable)reconcile('restaurant-payment',payable,closing,restaurant.id)
 }
 reconcile('expense',5000,closing)
 const report=financialReport(state.finance!.journal)
 assert.equal(served.size,5)
 assert.equal(completed+cancelled,30)
 assert.ok(debtEvents>0&&rejected>0&&expired>0)
 assert.equal(report.imbalanceMinor,0)
 assert.equal(report.balanceSheet.differenceMinor,0)
 assert.equal(report.outstanding.riderPayables,0)
 assert.equal(report.outstanding.restaurantPayables,0)
 assert.equal(report.cashFlow.inflowsMinor,cashTotal)
 assert.equal(report.netMinor,completed*1000-5000)
 assert.equal(new Set(report.journal.map(entry=>entry.id)).size,report.journal.length)
 assert.ok(state.riders.every(rider=>walletDetails(state,rider.id).cashMinor===0))
 assert.ok(report.journal.every(entry=>entry.lines.reduce((sum,line)=>sum+line.minor,0)===0))
 state.finance!.closedThrough=closing
 assert.throws(()=>reconcile('expense',1000,closing-1),/closed/)
 console.log({orders:30,completed,cancelled,rejected,expired,debtEvents,cashTotal,posted:report.journal.length,netMinor:report.netMinor})
})
