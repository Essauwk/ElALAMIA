import assert from 'node:assert/strict'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {WebSocket} from 'ws'
import {dataUrl,receiptFixture} from '../receipt-service/fixtures.ts'
const {fetch,process}=globalThis
const [backendPort,adminPort,restaurantPort,riderPort]=(process.env.ALALAMIA_DEV_PORTS??'4170,5173,5174,5175').split(',')
const local=port=>'http://127.0.0.1:'+port
const admin=local(adminPort),restaurant=local(restaurantPort),sim=local(riderPort)
async function call(base,path,{method='GET',body,token,status=200}={}){
 const res=await fetch(base+'/api/'+path,{method,headers:{Origin:base,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)})
 const data=await res.json()
 assert.equal(res.status,status,JSON.stringify({path,expected:status,actual:res.status,error:data.error}))
 return data
}
const state=await call(admin,'admin/state')
assert.equal(state.orders.length,0,'Use a fresh isolated runtime directory')
assert.equal(state.shifts.length,0,'Use a fresh isolated runtime directory')
assert.match(await (await fetch(sim)).text(),/Rider Simulator/)
assert.equal((await fetch(local(backendPort)+'/api/dev-rider/roster')).status,404)
await call(sim,'rider/tracking',{status:401})
const roster=await call(sim,'dev-rider/roster')
assert.equal(roster.length,5)
const a=await call(sim,'dev-rider/session',{method:'POST',body:{riderId:'R-103'},status:201})
const b=await call(sim,'dev-rider/session',{method:'POST',body:{riderId:'R-102'},status:201})
assert.notEqual(a.accessToken,b.accessToken)
const r=(session,path,body,method='POST',status=200)=>call(sim,'rider/'+path,{token:session.accessToken,body,method,status})
const {token}=await call(admin,'admin/access/REST-01')
const shop=state.restaurants[0]
const atRestaurant=shop.position,secondPoint={lat:atRestaurant.lat,lng:atRestaurant.lng+.0006}
const fix=(session,point)=>r(session,'location',{...point,accuracy:10,heading:0,speed:0,timestamp:Date.now(),riderId:'R-999'},'PUT')
const sockets=[]
function watch(base,scope,credential){
 const wire=new WebSocket(base.replace('http:','ws:')+'/api/'+scope+'/live',credential?['alalamia.v1','auth.'+credential]:'alalamia.v1',{origin:base,handshakeTimeout:4000})
 const latest={value:undefined}
 wire.on('message',bytes=>{const data=JSON.parse(String(bytes));if(data.type==='snapshot')latest.value=data.data})
 wire.on('error',()=>{})
 sockets.push(wire)
 return {wire,latest}
}
async function wait(watcher,predicate,ms=7000){
 const deadline=Date.now()+ms
 while(Date.now()<deadline){const data=watcher.latest.value;if(data&&predicate(data))return data;await delay(50)}
 throw Error('Timed out waiting for expected WebSocket snapshot')
}
async function order(language,format){
 const image=dataUrl(await receiptFixture(language,format),format)
 const receipt=await call(restaurant,'restaurant/request-rider',{method:'POST',body:{image},token,status:202})
 const url='restaurant/request-rider/'+receipt.id
 for(let i=0;i<80;i++){
  const status=await call(restaurant,url,{token})
  if(status.status==='ordered'){
   assert.equal((await call(restaurant,'restaurant/request-rider',{method:'POST',body:{image},token,status:202})).order.id,status.order.id)
   return status.order
  }
  assert.equal(status.status,'preparing')
  await delay(250)
 }
 throw Error('Expected OCR approval and automatic order creation')
}

try{
 const wa=watch(sim,'rider',a.accessToken),ops=watch(admin,'admin'),portal=watch(restaurant,'restaurant',token)
 let wb=watch(sim,'rider',b.accessToken)
 await wait(wa,x=>x.rider.id===a.riderId)
 await wait(wb,x=>x.rider.id===b.riderId)
 const first=await order('en','png')
 assert.equal(first.status,'queued')
 const diagnostic=await call(admin,'admin/dispatch-diagnostics/'+first.id)
 assert.ok(diagnostic.riders.every(r=>r.reasons.includes('off_shift')))
 assert.equal(diagnostic.selectedRiderId,undefined)
 for(const [session,point] of [[a,atRestaurant],[b,secondPoint]]){
  await r(session,'shifts',{action:'start'})
  const snapshot=await fix(session,point)
  assert.equal(snapshot.rider.id,session.riderId)
  assert.equal(snapshot.rider.location.source,'simulation')
  assert.ok(snapshot.available||snapshot.offers.some(offer=>offer.orderId===first.id))
 }
 const aOffer=(await wait(wa,x=>x.offers.some(o=>o.id===first.id))).offers[0]
 assert.ok(aOffer.distanceMeters<=1&&aOffer.expires>Date.now())
 assert.equal(wb.latest.value.offers.length,0)
 await r(b,'offers/'+first.id+'/accept',{},'POST',409)
 await r(a,'offers/'+first.id+'/reject',{})
 const pending=(await wait(wb,x=>x.offers.some(o=>o.id===first.id))).offers[0]
 const closeBeforeAcceptance=once(wb.wire,'close')
 wb.wire.close()
 await closeBeforeAcceptance
 wb=watch(sim,'rider',b.accessToken)
 const recovered=(await wait(wb,x=>x.offers.some(o=>o.id===first.id))).offers[0]
 assert.deepEqual(recovered,pending)
 assert.ok(recovered.expires>Date.now())
 console.log(first.id+' created as queued, offered to '+a.riderId+', then recovered by '+b.riderId+' after reconnect with the same expiry.')
 const restRecovery=await r(b,'tracking',undefined,'GET')
 assert.deepEqual(restRecovery.offers[0],pending)
 await r(b,'orders/'+first.id+'/pickup',{},'POST',404)
 const contenders=await Promise.all([200,409].map(async()=>{
  const response=await fetch(sim+'/api/rider/offers/'+first.id+'/accept',{method:'POST',headers:{Authorization:'Bearer '+b.accessToken}})
  return response.status
 }))
 assert.deepEqual(contenders.sort(),[200,409])
 const delivery='orders/'+first.id+'/'
 await wait(ops,x=>x.orders.some(o=>o.id===first.id&&o.riderId===b.riderId))
 await wait(portal,x=>x.orders.some(o=>o.id===first.id&&o.location?.source==='simulation'))
 await r(b,delivery+'contact',undefined,'GET',404)
 await r(b,delivery+'pickup',{},'POST',409)
 await r(b,delivery+'arrive-restaurant',{})
 const picked=await r(b,delivery+'pickup',{})
 assert.ok(picked.delivery.pickedUp&&picked.delivery.simulatedDestination)
 assert.equal('receiptId' in picked.delivery,false)
 assert.equal((await r(b,delivery+'contact',undefined,'GET')).phone,'+201100000023')
 await r(a,delivery+'contact',undefined,'GET',404)
 await r(b,delivery+'delivery',{},'POST',409)
 await fix(b,picked.delivery.simulatedDestination)
 await r(b,delivery+'arrive-customer',{})
 const delivered=await r(b,delivery+'delivery',{})
 assert.equal(delivered.completedToday,1)
 assert.equal(delivered.available,false)
 assert.equal(delivered.entries.length,0)
 assert.ok(delivered.history[0].arrivedRestaurantAt&&delivered.history[0].arrivedCustomerAt)
 await r(b,delivery+'contact',undefined,'GET',404)
 await wait(portal,x=>x.orders.some(o=>o.id===first.id&&o.status==='delivered'&&!o.location))
 assert.equal((await fix(b,secondPoint)).available,true)
 assert.ok((await r(b,'tracking',undefined,'GET')).events.some(e=>e.kind==='return_required'))
 const closed=once(wb.wire,'close')
 wb.wire.close()
 await closed
 const resumed=watch(sim,'rider',b.accessToken)
 assert.equal((await wait(resumed,x=>x.history.length===1)).rider.id,b.riderId)
 await fix(a,atRestaurant)
 const second=await order('both','webp')
 const offer=(await wait(wa,x=>x.offers.some(o=>o.id===second.id))).offers[0]
 const started=Date.now()
 let nextOffer
 do{
  await delay(Math.min(6500,Math.max(20,offer.expires-Date.now()+100)))
  await fix(a,atRestaurant)
  await fix(b,secondPoint)
  nextOffer=resumed.latest.value?.offers.find(o=>o.id===second.id)
 }while(!nextOffer&&Date.now()<offer.expires+5000)
 assert.ok(nextOffer)
 assert.ok(Date.now()>=offer.expires)
 assert.ok(Date.now()-started>=27_000)
 await r(a,'offers/'+second.id+'/accept',{},'POST',409)
 const opsFinal=await wait(ops,x=>x.orders.some(o=>o.id===second.id&&o.offer?.riderId===b.riderId))
 const expired=opsFinal.orders.find(o=>o.id===second.id).events.find(e=>e.kind==='timeout')
 assert.deepEqual(expired,{riderId:a.riderId,kind:'timeout',at:offer.expires})
 await r(b,'offers/'+second.id+'/accept',{})
 console.log('Rider lifecycle and isolation passed, including a real '+((Date.now()-started)/1000).toFixed(1)+' s timeout and reassignment.')
}finally{for(const socket of sockets)socket.terminate()}
