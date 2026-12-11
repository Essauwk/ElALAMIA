import test from 'node:test'
import assert from 'node:assert/strict'
import {advance,respond,seed,tick} from './dispatch.ts'
import {refreshTracking,trackingView,updateLocation} from './tracking.ts'
import {inPolygon,validPolygon,online,distance} from '../shared/geo.ts'
import type {Order} from '../shared/model.ts'

const fix=(timestamp:number,lng=31.2357)=>({lat:30.0444,lng,timestamp,accuracy:12,heading:30,speed:4})
test('validates coordinates, accuracy and temporal ordering',()=>{
 const rider=seed().riders[0]
 updateLocation(rider,fix(100_000),100_000,'gps')
 assert.equal(rider.location?.source,'gps')
 for(const input of [{...fix(100_001),lat:100},{...fix(100_001),accuracy:250},{...fix(100_001),speed:-1},{...fix(100_001),heading:360},fix(100_000),fix(120_000)]){
  assert.throws(()=>updateLocation(rider,input,100_001,'gps'))
 }
 assert.equal(rider.location?.timestamp,100_000)
})
test('validates concave polygons, includes boundaries, and rejects bow ties',()=>{
 const path=[{lat:0,lng:0},{lat:0,lng:4},{lat:4,lng:4},{lat:2,lng:2},{lat:4,lng:0}]
 assert.ok(validPolygon(path))
 assert.ok(inPolygon({lat:2,lng:0},path))
 assert.ok(inPolygon({lat:1,lng:2},path))
 assert.equal(inPolygon({lat:3,lng:2},path),false)
 assert.equal(validPolygon([path[0],path[2],path[1],path[4]]),false)
 assert.ok(distance({lat:0,lng:0},{lat:0,lng:1})>111_000)
})
test('records geofence transitions and outside duration and distinguishes stale from offline',()=>{
 const state=seed(),rider=state.riders[0]
 state.shifts.push({id:'shift',riderId:rider.id,start:1})
 updateLocation(rider,fix(100_000),100_000,'simulation');refreshTracking(state,100_000)
 updateLocation(rider,fix(101_000,31.31),101_000,'simulation');refreshTracking(state,101_000)
 assert.equal(rider.outsideSince,101_000)
 updateLocation(rider,fix(106_000),106_000,'simulation');refreshTracking(state,106_000)
 assert.equal(state.trackingEvents?.at(-1)?.duration,5000)
 rider.heartbeat=135_000
 refreshTracking(state,136_000)
 assert.equal(online(rider,136_000),false)
 assert.equal(state.trackingEvents?.at(-1)?.kind,'stale')
 rider.connected=false;refreshTracking(state,136_001)
 assert.equal(state.trackingEvents?.at(-1)?.kind,'offline')
})
test('dispatch requires valid shift, active zone and recent fix; authorized exits carry no penalty',()=>{
 const state=seed(),rider=state.riders[0],now=100_000
 const order:Order={id:'O',restaurantId:'REST-01',receiptId:'X',created:now,status:'queued',events:[]}
 state.orders.push(order)
 updateLocation(rider,fix(now),now,'gps')
 assert.equal(tick(state,now),false)
 state.shifts.push({id:'s',riderId:rider.id,start:now})
 state.zones[0].active=false
 assert.equal(tick(state,now),false)
 state.zones[0].active=true
 tick(state,now)
 assert.equal(order.offer?.riderId,rider.id)
 assert.ok(inPolygon(rider.location!,state.zones[0].polygon))
 respond(state,order,rider.id,true,now)
 advance(state,order,'pickup',now+1)
 updateLocation(rider,fix(now+2,31.32),now+2,'gps')
 refreshTracking(state,now+2)
 assert.equal(state.trackingEvents?.at(-1)?.orderId,order.id)
 advance(state,order,'deliver',now+3)
 assert.equal(state.trackingEvents?.at(-1)?.kind,'return_required')
 assert.equal(state.entries.length,0)
 assert.equal(trackingView(state,'REST-01',now+3)?.orders[0].location,undefined)
})
test('restaurant tracking only shows the tenant assigned active rider',()=>{
 const state=seed(),now=100_000
 const [rider,other]=state.riders
 state.restaurants.push({...state.restaurants[0],id:'OTHER'})
 updateLocation(rider,fix(now),now,'gps')
 updateLocation(other,fix(now,31.2557),now,'gps')
 state.orders.push({id:'own',restaurantId:'REST-01',receiptId:'secret',created:now,status:'assigned',riderId:rider.id,events:[]},{id:'other',restaurantId:'OTHER',receiptId:'secret',created:now,status:'offered',offer:{riderId:other.id,expires:now+30000},events:[]})
 const view=trackingView(state,'REST-01',now)!
 assert.deepEqual(view.orders.map(o=>o.id),['own'])
 assert.deepEqual(view.orders[0].location,rider.location)
 assert.equal('receiptId' in view.orders[0],false)
 assert.equal(trackingView(state,'OTHER',now)?.orders[0].location,undefined)
 assert.equal(trackingView(state,'REST-01',now+30_000)?.orders[0].location,undefined)
})
