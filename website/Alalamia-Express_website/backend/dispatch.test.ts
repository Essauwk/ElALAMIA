import test from 'node:test'
import assert from 'node:assert/strict'
import {advance,respond,seed,tick} from './dispatch.ts'
import {totals,type Order} from '../shared/model.ts'
const order=(id:string):Order=>({id,restaurantId:'REST-01',receiptId:id,created:0,status:'queued',events:[]})
function ready(){
 const state=seed()
 state.shifts=state.riders.map(r=>({id:r.id,riderId:r.id,start:0}))
 for(const rider of state.riders){
  rider.connected=true
  rider.heartbeat=1000
  rider.location={...rider.location!,timestamp:1000}
 }
 return state
}

test('nearest rider, rejection, precise timeout and delivery transitions',()=>{
 const state=ready()
 const first=order('A')
 state.orders.push(first)
 tick(state,1000)
 assert.deepEqual(first.offer,{riderId:'R-103',expires:31000})
 respond(state,first,'R-103',false,2000)
 assert.equal(first.offer?.riderId,'R-102')
 for(const rider of state.riders){rider.heartbeat=30000;rider.location!.timestamp=30000}
 assert.equal(tick(state,31999),false)
 assert.throws(()=>respond(state,first,'R-102',true,32000))
 tick(state,32000)
 assert.equal(first.events[1].kind,'timeout')
 const rider=first.offer!.riderId
 respond(state,first,rider,true,33000)
 assert.throws(()=>respond(state,first,rider,true,33001))
 assert.throws(()=>advance(state,first,'deliver',34000))
 advance(state,first,'pickup',35000)
 advance(state,first,'deliver',95000)
 assert.equal(first.actual,60000)
 assert.equal(first.delivered,95000)
 assert.ok(first.estimate)
 assert.equal(state.riders.find(r=>r.id===rider)?.available,true)
})
test('excludes suspended, unavailable, out-of-zone and debt-limit riders and reserves open offers',()=>{
 const state=ready()
 state.riders[0].active=false
 state.riders[1].available=false
 Object.assign(state.riders[2].location!,{lat:30.0444,lng:31.28})
 state.entries.push({id:'e',kind:'wallet',amount:-500,note:'Debt',riderId:'R-104',at:0})
 const first=order('A'),second=order('B')
 state.orders.push(first,second)
 tick(state,0)
 assert.equal(first.offer?.riderId,'R-105')
 assert.equal(second.status,'queued')
 respond(state,first,'R-105',true,1)
 tick(state,2)
 assert.equal(second.status,'queued')
 advance(state,first,'pickup',3)
 advance(state,first,'deliver',4)
 assert.equal(second.offer?.riderId,'R-105')
})
test('profit uses cent arithmetic and excludes rider wallets',()=>{
 const entries=[{id:'a',kind:'revenue' as const,amount:40.31,note:'a',at:0},{id:'b',kind:'expense' as const,amount:10.29,note:'b',at:0},{id:'c',kind:'wallet' as const,amount:-50,note:'c',at:0}]
 assert.deepEqual(totals(entries),{revenue:40.31,expenses:10.29,profit:30.02})
})
