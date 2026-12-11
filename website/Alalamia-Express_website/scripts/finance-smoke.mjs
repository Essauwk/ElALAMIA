import assert from 'node:assert/strict'
import {Buffer} from 'node:buffer'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'
import {WebSocket} from 'ws'
import {dataUrl,receiptFixture} from '../receipt-service/fixtures.ts'
const {fetch}=globalThis
const reservation=createServer()
await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve))
const {port}=reservation.address()
await new Promise(resolve=>reservation.close(resolve))
const base='http://127.0.0.1:'+port
const root=mkdtempSync('.runtime/finance-smoke-')
const admin={'x-local-admin':randomUUID()},finance={...admin,'x-finance-key':randomUUID()}
const reviewer={...admin,'x-receipt-reviewer':randomUUID()}
const simulator={'x-simulator-key':randomUUID()}
const ownerToken=randomUUID(),dispatcherToken=randomUUID(),accountantToken=randomUUID()
const environment={...process.env,NODE_ENV:'development',ALALAMIA_DATABASE_URL:process.env.ALALAMIA_TEST_DATABASE_URL??'',ALALAMIA_MOBILE_TLS_HOST:'',ALALAMIA_BACKEND_PORT:String(port),ALALAMIA_DATA_DIR:root,
 ALALAMIA_ADMIN_KEY:admin['x-local-admin'],ALALAMIA_FINANCE_KEY:finance['x-finance-key'],
 ALALAMIA_SIMULATOR_KEY:simulator['x-simulator-key'],ALALAMIA_RECEIPT_REVIEW_KEY:reviewer['x-receipt-reviewer'],ALALAMIA_DEMO_FINANCE:'1',ALALAMIA_OCR_AUTO_CONFIDENCE:'80',
 ALALAMIA_STAFF_TOKENS:JSON.stringify({[ownerToken]:'owner',[dispatcherToken]:'dispatcher',[accountantToken]:'accountant'})}
let child,wire
async function waitFor(read,timeout=15_000){
 const deadline=Date.now()+timeout
 while(Date.now()<deadline){
  const value=await read()
  if(value)return value
  await delay(100)
 }
 throw Error('Timed out waiting for expected state')
}
async function start(production=false){
 child=spawn(process.execPath,['backend/server.ts'],{env:{...environment,...(production?{NODE_ENV:'production'}:{})},stdio:['ignore','ignore','inherit']})
 await waitFor(async()=>fetch(base+'/api/health').then(result=>result.ok).catch(()=>false))
}
async function stop(){
 if(child?.exitCode===null&&child.signalCode===null){
  const exited=once(child,'exit')
  child.kill()
  await exited
 }
}
async function call(path,headers={},body,expected=200,method=body===undefined?'GET':'POST'){
 const response=await fetch(base+'/api/'+path,{method,headers:{...headers,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
 const result=await response.json()
 assert.equal(response.status,expected,JSON.stringify({path,result}))
 return result
}
const bearer=token=>({Authorization:'Bearer '+token})
try{
 await start()
 const shop=bearer((await call('admin/access/REST-01',admin)).token)
 const state=await call('admin/state',admin)
 const position=state.restaurants[0].position
 const rider=bearer((await call('dev-rider/session',simulator,{riderId:'R-103'},201)).accessToken)
 const other=bearer((await call('dev-rider/session',simulator,{riderId:'R-104'},201)).accessToken)
 const move=point=>call('rider/location',rider,{...point,accuracy:10,heading:0,speed:0,timestamp:Date.now()},200,'PUT')
 await call('admin/riders/R-103',admin,{...state.riders[2],debtLimit:100},200,'PUT')
 await call('rider/shifts',rider,{action:'start'})
 await move(position)
 let live
 wire=new WebSocket(base.replace('http','ws')+'/api/rider/live',['alalamia.v1','auth.'+rider.Authorization.slice(7)])
 wire.on('message',bytes=>{const message=JSON.parse(String(bytes));if(message.type==='snapshot')live=message.data})
 await once(wire,'open')
 const image=dataUrl(await receiptFixture())
 const request=await call('restaurant/request-rider',shop,{image},202)
 const duplicate=await call('restaurant/request-rider',shop,{image},202)
 assert.equal(request.id,duplicate.id)
 await call('restaurant/receipts/'+request.id,shop,undefined,403)
 const offer=await waitFor(()=>live?.offers[0])
 assert.deepEqual(await call('rider/offers',other),[])
 await call('rider/offers/'+offer.id+'/accept',rider,{})
 const prefix='rider/orders/'+offer.orderId+'/'
 await call(prefix+'arrive-restaurant',rider,{})
 const pickup=await call(prefix+'pickup',rider,{})
 await move(pickup.delivery.simulatedDestination)
 await call(prefix+'arrive-customer',rider,{})
 await call(prefix+'delivery',rider,{},409)
 await call(prefix+'collect-cash',rider,{})
 await call(prefix+'collect-cash',rider,{})
 await call(prefix+'delivery',rider,{})
 await call(prefix+'delivery',rider,{})
 await waitFor(()=>live?.finances.cashMinor===12550&&live?.finances.earningsMinor===1500)
 await move(position)
 assert.equal((await call('rider/tracking',rider)).available,false)
 assert.equal((await call('restaurant/orders',shop)).length,1)
 assert.equal((await call('restaurant/statement',shop)).length,2)
 const statement=await call('restaurant/statement?balances=1',shop)
 assert.deepEqual(statement.opening,{payableMinor:0,receivableMinor:0})
 assert.deepEqual(statement.closing,{payableMinor:12550,receivableMinor:2500})
 const workbook=await fetch(base+'/api/restaurant/statement?format=xlsx',{headers:shop})
 assert.equal(workbook.status,200)
 assert.match(workbook.headers.get('content-disposition'),/restaurant-statement\.xlsx/)
 const workbookBytes=Buffer.from(await workbook.arrayBuffer())
 assert.equal(workbookBytes.readUInt32LE(),0x04034b50)
 writeFileSync(root+'/statement.xlsx',workbookBytes)
 await call('admin/finance',admin,undefined,403)
 await call('admin/finance/requests',finance,{id:'remittance',kind:'remittance',minor:12550,partyId:'R-103',reference:'Synthetic remittance',reason:'Smoke test'})
 await call('admin/finance/remittance/approve',finance,{})
 await call('admin/finance/remittance/post',finance,{})
 await call('admin/finance/remittance/post',finance,{})
 await waitFor(()=>live?.available&&live.finances.cashMinor===0)
 const report=await call('admin/finance',finance)
 assert.equal(report.journal.length,3)
 assert.equal(report.imbalanceMinor,0)
 assert.equal(report.netMinor,1000)
 const blank=dataUrl(await receiptFixture('blank'))
 const review=await call('restaurant/request-rider',shop,{image:blank},202)
 const blankStatus=await waitFor(async()=>{
  const status=await call('restaurant/request-rider/'+review.id,shop)
  return status.status==='replace'&&status
 })
 assert.deepEqual(Object.keys(blankStatus).sort(),['id','status'])
 const correction={fields:{phone:'01100000023',address:'Synthetic delivery address',payment:'prepaid',total:'125.50'}}
 const approve='admin/customer-center/'+review.id+'/approve?tenant=REST-01'
 await call(approve,admin,correction,403)
 await call(approve,reviewer,correction)
 const prepaid=await waitFor(()=>live?.offers[0])
 await call('rider/offers/'+prepaid.id+'/accept',rider,{})
 const prepaidPath='rider/orders/'+prepaid.orderId+'/'
 await call(prepaidPath+'arrive-restaurant',rider,{})
 const prepaidPickup=await call(prepaidPath+'pickup',rider,{})
 await move(prepaidPickup.delivery.simulatedDestination)
 await call(prepaidPath+'arrive-customer',rider,{})
 await call(prepaidPath+'collect-cash',rider,{},409)
 const prepaidDelivery=await call(prepaidPath+'delivery',rider,{})
 assert.equal(prepaidDelivery.finances.cashMinor,0)
 assert.equal(prepaidDelivery.finances.earningsMinor,3000)
 const third=await call('restaurant/request-rider',shop,{image:dataUrl(await receiptFixture('ar'))},202)
 const cancelled=await waitFor(async()=>(await call('restaurant/request-rider/'+third.id,shop)).order)
 await call('admin/cancel-order/'+cancelled.id,admin,{reason:'Synthetic cancellation'})
 assert.equal((await call('restaurant/orders',shop)).find(order=>order.id===cancelled.id).status,'cancelled')
 await call('admin/finance/requests',finance,{id:'refund',kind:'customer-refund',minor:1250,partyId:offer.orderId,reference:'Synthetic refund',reason:'Smoke test'})
 await call('admin/finance/refund/approve',finance,{})
 await call('admin/finance/refund/post',finance,{})
 const refunded=await call('admin/finance',finance)
 assert.equal(refunded.outstanding.restaurantPayables,11300)
 assert.equal(refunded.revenueMinor,5000)
 assert.equal(refunded.cashMovementMinor,11300)
 await call('admin/finance/refund/reverse',finance,{})
 await call('admin/finance/refund/reverse',finance,{})
 const expense={id:'attachment-audit',kind:'expense',minor:100,reference:'Synthetic attachment audit',reason:'Regression check',document:image}
 await call('admin/finance/requests',finance,expense)
 await call('admin/finance/requests',finance,expense)
 await call('admin/finance/requests',finance,{...expense,document:dataUrl(await receiptFixture('en','png',{number:901,prepaid:true}))},409)
 const attachment=await fetch(base+'/api/admin/finance/documents/'+expense.id,{headers:finance})
 assert.ok(attachment.ok)
 assert.match(attachment.headers.get('content-disposition'),/^attachment/)
 assert.equal(dataUrl(Buffer.from(await attachment.arrayBuffer())),image)
 await call('admin/finance/documents/'+expense.id,bearer(dispatcherToken),undefined,403)
 const finalReport=await call('admin/finance',finance)
 assert.equal(finalReport.journal.length,6)
 assert.equal(finalReport.outstanding.restaurantPayables,12550)
 assert.equal(finalReport.netMinor,2000)
 assert.equal(finalReport.imbalanceMinor,0)
 wire.close()
 await stop()
 await start(true)
 await call('dev-rider/roster',simulator,undefined,404)
 await call('admin/state',admin,undefined,401)
 assert.deepEqual(await call('admin/staff-session',bearer(dispatcherToken)),{role:'dispatcher',financeRead:false,financeApprove:false,review:false})
 await call('admin/finance',bearer(dispatcherToken),undefined,403)
 await call('admin/finance/refund/approve',bearer(accountantToken),{},403)
 assert.equal('finance' in await call('admin/state',bearer(dispatcherToken)),false)
 assert.deepEqual((await call('admin/finance',bearer(ownerToken))).journal,finalReport.journal)
 assert.equal((await call('restaurant/orders',shop))[0].status,'delivered')
 console.log(JSON.stringify({orders:3,delivered:2,cancelled:1,journals:6,trialBalanceDifferenceMinor:0,netProfitMinor:2000,retainedRiderCashMinor:0,refundReversed:true,restarted:true}))
}finally{wire?.terminate();await stop()}
