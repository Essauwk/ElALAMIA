import test from 'node:test'
import assert from 'node:assert/strict'
import {evaluateDispatch,respond,seed,tick} from './dispatch.ts'
import {riderDeliveryAction,riderSnapshot,simulationDestination} from './rider.ts'
import {refreshTracking,updateLocation} from './tracking.ts'
import type {Coordinate,Order} from '../shared/model.ts'

test('scopes rider snapshots and enforces arrival, pickup, delivery and return-to-zone',()=>{
 const state=seed(),restaurant=state.restaurants[0],rider=state.riders[0],other=state.riders[1]
 const now=100_000
 const order:Order={id:'test-order',receiptId:'hidden-receipt',restaurantId:restaurant.id,created:now,status:'queued',events:[]}
 state.orders.push(order)
 const fix=(position:Coordinate,at:number)=>updateLocation(rider,{...position,timestamp:at,accuracy:10,heading:0,speed:0},at,'simulation')
 state.shifts.push({id:'shift',riderId:rider.id,start:now})
 fix(restaurant.position,now)
 tick(state,now)
 assert.equal(riderSnapshot(state,rider.id,now,true)?.offers[0].orderId,order.id)
 assert.equal(riderSnapshot(state,other.id,now,true)?.offers.length,0)
 assert.throws(()=>riderDeliveryAction(state,rider.id,order.id,'pickup',now,true))
 respond(state,order,rider.id,true,now+1)
 assert.equal(order.acceptedAt,now+1)
 assert.throws(()=>respond(state,order,rider.id,true,now+2))
 assert.throws(()=>riderDeliveryAction(state,other.id,order.id,'arrive-restaurant',now+2,true))
 assert.throws(()=>riderDeliveryAction(state,rider.id,order.id,'pickup',now+2,true))
 riderDeliveryAction(state,rider.id,order.id,'arrive-restaurant',now+2,true)
 riderDeliveryAction(state,rider.id,order.id,'pickup',now+3,true)
 assert.throws(()=>riderDeliveryAction(state,rider.id,order.id,'delivery',now+4,true))
 assert.throws(()=>riderDeliveryAction(state,rider.id,order.id,'arrive-customer',now+4,true))
 assert.equal(riderSnapshot(state,rider.id,now+4,false)?.delivery?.simulatedDestination,undefined)
 assert.equal('receiptId' in riderSnapshot(state,rider.id,now+4,true)!.delivery!,false)
 fix(simulationDestination(state,order),now+5)
 refreshTracking(state,now+5)
 riderDeliveryAction(state,rider.id,order.id,'arrive-customer',now+6,true)
 riderDeliveryAction(state,rider.id,order.id,'delivery',now+7,true)
 assert.equal(riderSnapshot(state,rider.id,now+7,true)?.completedToday,1)
 assert.equal(riderSnapshot(state,rider.id,now+7,true)?.available,false)
 fix(restaurant.position,now+8)
 refreshTracking(state,now+8)
 assert.equal(riderSnapshot(state,rider.id,now+8,true)?.available,true)
 assert.equal(state.entries.length,0)
})

test('queued orders wait for genuine eligibility and an expired offer can recover after the rider reconnects',()=>{
 const state=seed(),rider=state.riders[0],restaurant=state.restaurants[0]
 const order:Order={id:'waiting-order',receiptId:'receipt',restaurantId:restaurant.id,created:100_000,status:'queued',events:[]}
 state.orders.push(order)
 assert.equal(tick(state,100_000),false)
 assert.ok(evaluateDispatch(state,order,100_000).riders.every(r=>r.reasons.includes('off_shift')))
 state.shifts.push({id:'shift',riderId:rider.id,start:100_000})
 const fix=(now:number)=>updateLocation(rider,{...restaurant.position,timestamp:now,accuracy:10,heading:0,speed:0},now,'simulation')
 fix(100_001);refreshTracking(state,100_001);tick(state,100_001)
 assert.equal(order.offer?.riderId,rider.id)
 assert.equal(order.offer?.expires,130_001)
 fix(125_000);refreshTracking(state,125_000)
 tick(state,130_001)
 assert.equal(order.status,'queued')
 assert.ok(evaluateDispatch(state,order,130_001).riders[0].reasons.includes('previous_timeout'))
 rider.connected=false;refreshTracking(state,130_002)
 fix(130_003);refreshTracking(state,130_003);tick(state,130_003)
 assert.equal(order.offer?.riderId,rider.id)
 assert.ok(order.offer?.id)
 assert.equal(order.offer?.expires,160_003)
 assert.equal(tick(state,130_004),false)
 assert.equal(state.orders.length,1)
})
