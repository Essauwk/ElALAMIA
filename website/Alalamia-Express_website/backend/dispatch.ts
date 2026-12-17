import {randomUUID} from 'node:crypto'
import {finished,walletDetails,type State,type Order} from '../shared/model.ts'
import {distance,freshness,insideZone,isCoordinate,onShift,online} from '../shared/geo.ts'
import type {DispatchBlocker,DispatchDiagnostic} from '../shared/dispatch-diagnostics.ts'
import {orderEvent,record} from './tracking.ts'
import {postDelivery,postOrderException} from './finance.ts'
import {straightLineEta} from './integrations.ts'
import {demoLocation,demoPolygon} from './geography.ts'

export function seed():State {
 return {
  riders:['Omar Hassan','Mariam Adel','Youssef Ali','Nour Ahmed','Karim Samir'].map((name,i)=>({id:'R-'+(101+i),name,username:name.split(' ')[0].toLowerCase(),zone:'Z-01',location:demoLocation({lat:30.0564-i*0.0054,lng:31.2197+i*0.0096}),active:true,available:true,debtLimit:500})),
  restaurants:[{id:'REST-01',name:'Alalamia Kitchen',zone:'Z-01',position:{lat:30.0456,lng:31.2341},formattedAddress:'Synthetic Cairo location',positionSource:'synthetic'}],
  zones:[{id:'Z-01',name:'Central Cairo',polygon:structuredClone(demoPolygon),active:true,positionSource:'synthetic'}],
  orders:[],entries:[],shifts:[]
 }
}

export function evaluateDispatch(state:State,order:Pick<Order,'restaurantId'> & Partial<Pick<Order,'id'|'events'|'offer'|'riderId'>>,now:number):DispatchDiagnostic{
 const restaurant=state.restaurants.find(r=>r.id===order.restaurantId)
 const zone=state.zones.find(z=>z.id===restaurant?.zone)
 const origin=restaurant?.position
 const riders=state.riders.map(r=>{
  const reasons:DispatchBlocker[]=[]
  const shift=onShift(state,r.id),finances=walletDetails(state,r.id)
  const fixAgeMs=isCoordinate(r.location)&&r.location.timestamp>0?Math.max(0,now-r.location.timestamp):null
  if(!restaurant)reasons.push('restaurant_missing')
  else if(!isCoordinate(origin))reasons.push('restaurant_coordinates')
  if(!zone?.active)reasons.push('zone_unavailable')
  if(!r.active)reasons.push('inactive')
  if(!shift)reasons.push('off_shift')
  if(!r.available)reasons.push('unavailable')
  if(!r.connected||r.heartbeat===undefined||now-r.heartbeat>=freshness)reasons.push('offline')
  if(r.gpsEnabled===false)reasons.push('gps_disabled')
  if(fixAgeMs===null)reasons.push('gps_missing')
  else if(fixAgeMs>=freshness)reasons.push('gps_stale')
  if(zone&&r.zone!==zone.id)reasons.push('wrong_zone')
  const enforceZone=process.env.NODE_ENV==='production'
   ?true
   :((state as {devOptions?:{enforceZone?:boolean}}).devOptions?.enforceZone??process.env.ALALAMIA_RELAX_DEV_ZONE!=='1')
  if(enforceZone&&zone?.active&&isCoordinate(r.location)&&!insideZone(r,zone))reasons.push('outside_zone')
  if(finances.remainingMinor===0)reasons.push('debt_limit')
  if(state.orders.some(o=>o.id!==order.id&&o.riderId===r.id&&!finished(o)))reasons.push('busy')
  if(state.orders.some(o=>o.id!==order.id&&o.offer?.riderId===r.id&&o.offer.expires>now))reasons.push('offer_reserved')
  const previous=order.events?.filter(e=>e.riderId===r.id)??[]
  if(previous.some(e=>e.kind==='rejected'||e.kind==='accepted'))reasons.push('previously_rejected')
  const timeout=previous.filter(e=>e.kind==='timeout').at(-1)
  if(timeout&&!state.trackingEvents?.some(e=>e.riderId===r.id&&e.kind==='online'&&e.at>=timeout.at))reasons.push('previous_timeout')
  return {id:r.id,name:r.name,zone:r.zone,onShift:shift,online:online(r,now),available:r.available,fixAgeMs,balance:-finances.liabilityMinor/100,finances,debtLimit:r.debtLimit,distanceMeters:isCoordinate(r.location)&&isCoordinate(origin)?distance(r.location,origin):null,reasons}
 })
 const next=riders.filter(r=>!r.reasons.length).sort((a,b)=>a.distanceMeters!-b.distanceMeters!||a.id.localeCompare(b.id))[0]
 return {orderId:order.id,restaurantId:order.restaurantId,zoneId:zone?.id,selectedRiderId:order.offer&&order.offer.expires>now?order.offer.riderId:order.riderId,nextRiderId:next?.id,riders}
}
export function tick(state:State,now:number){
 let changed=false
 for(const order of state.orders){
  if(order.offer&&order.offer.expires<=now){
   order.events.push({riderId:order.offer.riderId,kind:'timeout',at:order.offer.expires})
   delete order.offer
   order.status='queued'
   changed=true
  }
  if(order.status!=='queued'||state.receiptRequests?.some(request=>request.receiptId===order.receiptId&&request.restaurantId===order.restaurantId))continue
  const {nextRiderId}=evaluateDispatch(state,order,now)
  if(nextRiderId){
   const reoffer=order.events.some(event=>event.riderId===nextRiderId)
   order.offer={riderId:nextRiderId,expires:now+30_000,...(reoffer?{id:randomUUID()}:{})}
   order.status='offered'
   changed=true
  }
 }
 return changed
}
export function respond(state:State,order:Order,id:string,accept:boolean,now:number){
 if(order.status!=='offered'||order.offer?.riderId!==id||order.offer.expires<=now)throw Error('Offer is no longer active')
 const rider=state.riders.find(r=>r.id===id)
 if(accept&&(!rider||evaluateDispatch(state,order,now).riders.find(r=>r.id===id)?.reasons.length))throw Error('Rider is no longer eligible')
 order.events.push({riderId:id,kind:accept?'accepted':'rejected',at:now})
 delete order.offer
 order.status=accept?'assigned':'queued'
 if(accept&&rider){
  const restaurant=state.restaurants.find(r=>r.id===order.restaurantId)!
  order.riderId=id
  order.acceptedAt=now
  order.arrivalAt=now+straightLineEta(rider.location!,restaurant.position)
  if(order.estimatedMinutes===undefined){
   order.estimate=order.arrivalAt-now
  }
  rider.available=false
  orderEvent(state,rider,order,'assigned',now)
 }
 tick(state,now)
}
export function advance(state:State,order:Order,action:'pickup'|'deliver',now:number){
 const rider=state.riders.find(r=>r.id===order.riderId)
 if(action==='pickup'&&order.status==='assigned'){
  order.status='picked_up'
  order.pickedUp=now
  order.pickupLocation=rider&&online(rider,now)?rider.location:undefined
  const rest=state.restaurants.find(r=>r.id===order.restaurantId)
  const extra=rest?.extraDeliveryMinutes??0
  if(order.estimatedMinutes!==undefined){
   order.estimate=order.estimatedMinutes*60000
  }else if(rest&&order.details?.customerLocation){
   const km=(distance(rest.position,order.details.customerLocation)*1.25)/1000
   const mins=Math.max(4,Math.round((km/25)*60))+extra
   order.estimatedMinutes=mins
   order.estimate=mins*60000
  }else if(order.estimate===undefined||order.estimate<180000){
   const mins=15+extra
   order.estimatedMinutes=mins
   order.estimate=mins*60000
  }
  if(rider)orderEvent(state,rider,order,'pickup',now)
 }else if(action==='deliver'&&order.status==='picked_up'&&order.pickedUp!==undefined&&!order.returnTrip){
  postDelivery(state,order,now)
  order.status='delivered'
  order.delivered=now
  order.actual=now-order.pickedUp
  if(rider){
   rider.available=rider.active&&onShift(state,rider.id)
   order.deliveryLocation=online(rider,now)?rider.location:undefined
   orderEvent(state,rider,order,'delivery',now)
   if(rider.zoneState==='outside'||(online(rider,now)&&!insideZone(rider,state.zones.find(z=>z.id===rider.zone))))record(state,rider,'return_required',now,{orderId:order.id})
  }
  tick(state,now)
 }else throw Error('Invalid delivery transition')
}
export function endOrder(state:State,order:Order,status:'cancelled'|'failed',reason:string,now:number){
 if(order.status===status)return
 if(finished(order)||order.finance?.collectedAt!==undefined||(status==='cancelled'&&order.status==='picked_up')||(status==='failed'&&order.status!=='picked_up'))throw Error('Order cannot end in this state')
 order.status=status
 order.endedAt=now
 order.endReason=reason
 postOrderException(state,order,now)
 delete order.offer
 const rider=state.riders.find(item=>item.id===order.riderId)
 if(rider)rider.available=rider.active&&onShift(state,rider.id)
 tick(state,now)
}
