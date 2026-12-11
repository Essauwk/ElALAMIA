import assert from 'node:assert/strict'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {setTimeout as delay} from 'node:timers/promises'
import {dataUrl,receiptFixture} from '../receipt-service/fixtures.ts'
const {fetch,process}=globalThis
const reviewer=process.env.ALALAMIA_RECEIPT_REVIEW_KEY
assert.ok(reviewer?.length>=16,'Configure ALALAMIA_RECEIPT_REVIEW_KEY on both the launcher and this smoke process')
const [backendPort,adminPort,restaurantPort]=(process.env.ALALAMIA_DEV_PORTS??'4170,5173,5174,5175').split(',')
const backend='http://127.0.0.1:'+backendPort
const admin='http://127.0.0.1:'+adminPort
const portal='http://127.0.0.1:'+restaurantPort
const image=dataUrl(await receiptFixture())
async function call(base,path,{token,reviewer,method='GET',data,expected=200}={}){
 const response=await fetch(base+'/api/'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(reviewer?{'X-Receipt-Reviewer':reviewer}:{}),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined})
 const value=await response.json()
 assert.equal(response.status,expected,JSON.stringify(value))
 return value
}
assert.match(await (await fetch(admin)).text(),/Alalamia Express/)
assert.match(await (await fetch(portal)).text(),/Restaurant Portal/)
assert.equal((await fetch(portal+'/api/admin/state')).headers.get('content-type')?.includes('application/json')??false,false)
const getState=()=>call(admin,'admin/state')
const before=await getState()
assert.equal(before.restaurants.length,1,'Run against an isolated, empty data directory')
assert.equal(before.riders.length,5)
assert.equal(before.orders.length+before.entries.length+before.shifts.length,0)
assert.equal(before.restaurants[0].positionSource,'synthetic')
assert.ok(before.restaurants[0].formattedAddress)
assert.equal('x' in before.restaurants[0]||'y' in before.riders[0]||'minX' in before.zones[0],false)
const polygon=[{lat:30.04,lng:31.22},{lat:30.04,lng:31.24},{lat:30.05,lng:31.24},{lat:30.05,lng:31.22}]
await call(admin,'admin/zones',{method:'POST',data:{name:'Polygon smoke zone',polygon}})
const zone=(await getState()).zones.find(item=>item.name==='Polygon smoke zone')
assert.deepEqual(zone.polygon,polygon)
await call(admin,'admin/zones/'+zone.id,{method:'PUT',data:{name:zone.name,polygon,active:false}})
assert.equal((await getState()).zones.find(item=>item.id===zone.id).active,false)
await call(admin,'admin/zones/'+zone.id,{method:'DELETE'})
await call(backend,'admin/state',{expected:401})
await call(backend,'rider/tracking',{expected:401})
const mobileToken=process.env.ALALAMIA_SMOKE_RIDER_TOKEN
if(mobileToken){
 const location={lat:30.0444,lng:31.2357,accuracy:8,heading:0,speed:0,timestamp:Date.now(),riderId:'R-102'}
 const result=await call(backend,'rider/location',{token:mobileToken,method:'PUT',data:location})
 assert.equal(result.rider.id,'R-101')
 assert.equal(result.rider.location.source,'gps')
 await call(backend,'rider/location',{token:mobileToken,method:'PUT',data:location,expected:400})
 const socket=new WebSocket(backend.replace('http:','ws:')+'/api/rider/live','alalamia.v1',{headers:{Authorization:'Bearer '+mobileToken},handshakeTimeout:4000})
 await once(socket,'message')
 const next=once(socket,'message')
 socket.send(JSON.stringify({action:'heartbeat',gpsEnabled:false}))
 assert.equal(JSON.parse(String((await next)[0])).data.rider.gpsEnabled,false)
 socket.close()
}
const {token}=await call(admin,'admin/access/REST-01')
await call(portal,'restaurant/orders',{expected:401})
await call(admin,'admin/restaurants',{method:'POST',data:{name:'Invalid location',zone:'Z-01',position:{lat:91,lng:31.2357},formattedAddress:'Invalid',positionSource:'selected'},expected:400})
await call(admin,'admin/restaurants',{method:'POST',data:{name:'Second Demo',zone:'Z-01',position:{lat:30.0444,lng:31.2357},formattedAddress:'Synthetic Cairo test address',positionSource:'synthetic'}})
const second=(await getState()).restaurants.find(r=>r.name==='Second Demo')
assert.deepEqual(second.position,{lat:30.0444,lng:31.2357})
await call(admin,'admin/restaurants/'+second.id,{method:'PUT',data:{...second,formattedAddress:'Updated Cairo test address'}})
const other=(await call(admin,'admin/access/'+second.id)).token
async function connect(base,scope,token){
 const url=base.replace('http:','ws:')+'/api/'+scope+'/live'
 const socket=new WebSocket(url,token?['alalamia.v1','auth.'+token]:'alalamia.v1',{handshakeTimeout:4000,origin:base})
 const [raw]=await once(socket,'message')
 return {socket,snapshot:JSON.parse(String(raw)).data}
}
const initial=await connect(admin,'admin')
assert.equal(initial.snapshot.riders.length,5)
initial.socket.close()
const isolated=await connect(portal,'restaurant',other)
assert.deepEqual(isolated.snapshot.orders,[])
assert.equal(isolated.snapshot.restaurant.formattedAddress,'Updated Cairo test address')
isolated.socket.close()
const track=(riderId,data)=>call(admin,'admin/tracking/'+riderId,{method:'POST',data})
const location=(lat,lng)=>({action:'location',lat,lng,accuracy:15,speed:0,heading:0,timestamp:Date.now()})
for(const rider of before.riders){
 await call(admin,'admin/shifts',{method:'POST',data:{riderId:rider.id,action:'start'}})
 await track(rider.id,location(rider.location.lat,rider.location.lng))
}
await call(portal,'restaurant/receipts',{token,method:'POST',data:{image},expected:400})
const receipt=await call(portal,'restaurant/receipts',{token,method:'POST',data:{image,authorized:true},expected:202})
assert.equal((await call(portal,'restaurant/receipts',{token,method:'POST',data:{image,authorized:true},expected:202})).id,receipt.id)
await call(portal,'restaurant/receipts/'+receipt.id,{token:other,expected:403})
await call(portal,'restaurant/receipts/'+receipt.id+'/image',{token:other,expected:403})
await call(admin,'admin/customer-center/'+receipt.id+'?tenant=REST-01',{expected:403})
await call(portal,'restaurant/orders',{token,method:'POST',data:{receiptId:receipt.id},expected:400})
const path='admin/customer-center/'+receipt.id
const tenant='?tenant=REST-01'
let status=receipt
for(let i=0;i<80&&['processing','queued'].includes(status.status);i++){
 await delay(400)
 status=await call(admin,path+'/status'+tenant,{reviewer})
}
assert.equal(status.status,'review')
const detail=await call(admin,path+tenant,{reviewer})
assert.equal(detail.fields.phone.value,'+201100000023')
assert.equal(detail.fields.total.value,'125.50')
const img=await fetch(admin+'/api/'+path+'/image'+tenant,{headers:{'X-Receipt-Reviewer':reviewer}})
assert.ok(img.ok)
assert.match(img.headers.get('content-type'),/image\/png/)
assert.equal((await call(admin,path+'/approve'+tenant,{reviewer,method:'POST',data:{}})).status,'approved')
if(reviewer){
 assert.ok((await call(admin,'admin/customer-center/access',{reviewer})).ok)
 assert.equal((await call(admin,'admin/customer-center/'+receipt.id+'?tenant=REST-01',{reviewer})).fields.phone.value,'+201100000023')
 assert.equal((await call(admin,'admin/customer-center/lookup?tenant=REST-01',{reviewer,method:'POST',data:{phone:'01100000023'}})).addresses.length,1)
 assert.equal(await call(admin,'admin/customer-center/lookup?tenant='+second.id,{reviewer,method:'POST',data:{phone:'01100000023'}}),null)
}
const historyRows=await call(admin,'admin/analytics/history?query='+receipt.id)
assert.equal(historyRows.length,1)
assert.equal('text' in historyRows[0]||'fields' in historyRows[0],false)
// Refresh fixes in case OCR initialization took longer than the presence window.
for(const rider of before.riders)await track(rider.id,location(rider.location.lat,rider.location.lng))
const data={receiptId:receipt.id}
const order=await call(portal,'restaurant/orders',{token,method:'POST',data,expected:201})
assert.equal((await call(portal,'restaurant/orders',{token,method:'POST',data})).id,order.id)
assert.deepEqual(await call(portal,'restaurant/orders',{token:other}),[])
const simulate=async(action,riderId,expected)=>call(admin,'admin/simulate/'+order.id,{method:'POST',data:{action,riderId},expected})
const first=(await getState()).orders.find(o=>o.id===order.id)
assert.ok(first.offer)
const offered=await call(portal,'restaurant/tracking',{token})
assert.equal(offered.orders[0].location,undefined)
await simulate('reject',first.offer.riderId)
const secondOffer=(await getState()).orders.find(o=>o.id===order.id).offer
assert.notEqual(secondOffer.riderId,first.offer.riderId)
await simulate('accept',secondOffer.riderId)
await simulate('accept',secondOffer.riderId,400)
const assigned=await connect(portal,'restaurant',token)
assert.ok(assigned.snapshot.orders[0].location)
assert.ok(assigned.snapshot.orders[0].arrivalAt)
const pushed=once(assigned.socket,'message')
await track(secondOffer.riderId,location(30.086,31.2357))
const [update]=await pushed
assert.equal(JSON.parse(String(update)).data.orders[0].location.lat,30.086)
assigned.socket.close()
const reconnected=await connect(portal,'restaurant',token)
assert.equal(reconnected.snapshot.orders[0].location.lat,30.086)
reconnected.socket.close()
assert.deepEqual((await call(portal,'restaurant/tracking',{token:other})).orders,[])
await simulate('pickup')
await simulate('deliver')
const tracked=(await getState()).trackingEvents
assert.ok(tracked.some(e=>e.kind==='zone_exit'&&e.riderId===secondOffer.riderId))
assert.ok(tracked.some(e=>e.kind==='return_required'&&e.orderId===order.id))
assert.equal((await call(portal,'restaurant/tracking',{token})).orders[0].location,undefined)
const history=await call(portal,'restaurant/orders',{token})
assert.equal(history[0].status,'delivered')
assert.ok(history[0].delivered>=history[0].pickedUp)
assert.ok(history[0].estimate>0)
assert.equal((await call(admin,'admin/analytics')).customers,1)
const rider=(await getState()).riders.find(r=>r.id===secondOffer.riderId)
assert.equal(rider.available,true)
await call(admin,'admin/riders/'+rider.id,{method:'PUT',data:{...rider,active:false}})
assert.equal((await getState()).riders.find(r=>r.id===rider.id).available,false)
await call(admin,'admin/entries',{method:'POST',data:{kind:'wallet',amount:-25,riderId:rider.id,note:'Synthetic debt'},expected:403})
assert.equal((await getState()).entries.length,0)
console.log('Receipt review, dispatch, geofence, restaurant isolation, WebSocket reconnect and legacy wallet write protection passed.')
