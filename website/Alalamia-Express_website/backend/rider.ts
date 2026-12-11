import {cairo,distance,insideZone,onShift,online} from '../shared/geo.ts'
import {finished,walletDetails,type Coordinate,type Order,type State} from '../shared/model.ts'
import type {RiderDelivery,RiderPickup,RiderSnapshot} from '../shared/rider.ts'
import {collectCash} from './finance.ts'
import {advance,endOrder} from './dispatch.ts'

function pickup(state:State,order:Order):RiderPickup|undefined{
 const restaurant=state.restaurants.find(r=>r.id===order.restaurantId)
 if(restaurant)return {name:restaurant.name,address:restaurant.formattedAddress,position:restaurant.position,synthetic:restaurant.positionSource==='synthetic'}
}

export function simulationDestination(state:State,order:Order){
 const place=pickup(state,order)?.position??cairo
 const restaurant=state.restaurants.find(r=>r.id===order.restaurantId)
 const polygon=state.zones.find(z=>z.id===restaurant?.zone)?.polygon??[]
 const north=Math.max(place.lat,...polygon.map(p=>p.lat))
 return {lat:Math.min(89.99,north+.003),lng:place.lng}
}

const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',dateStyle:'short'})
export function riderSnapshot(state:State,id:string,now:number,simulated:boolean):RiderSnapshot|undefined{
 const rider=state.riders.find(r=>r.id===id)
 if(!rider)return undefined
 const zone=state.zones.find(z=>z.id===rider.zone)
 const assigned=state.orders.filter(o=>o.riderId===id)
 const current=assigned.find(o=>!finished(o))
 const delivery=(order:Order):RiderDelivery=>({
  id:order.id,status:order.status,acceptedAt:order.acceptedAt,arrivedRestaurantAt:order.arrivedRestaurantAt,pickedUp:order.pickedUp,returnTrip:order.returnTrip,
  arrivedCustomerAt:order.arrivedCustomerAt,delivered:order.delivered,arrivalAt:order.arrivalAt,pickup:pickup(state,order),cashDueMinor:order.finance?.codMinor,cashCollectedAt:order.finance?.collectedAt,
  ...(simulated&&order.status==='picked_up'&&!order.returnTrip?{simulatedDestination:simulationDestination(state,order)}:{})
 })
 const offers=state.orders.flatMap(order=>{
  const place=pickup(state,order)
  if(!place||order.offer?.riderId!==id||order.offer.expires<=now)return []
  return [{id:order.offer.id??order.id,orderId:order.id,expires:order.offer.expires,pickup:place,distanceMeters:rider.location?Math.round(distance(rider.location,place.position)):null}]
 })
 const history=assigned.filter(finished).sort((a,b)=>(b.delivered??b.endedAt??0)-(a.delivered??a.endedAt??0))
 const shift=state.shifts.filter(s=>s.riderId===id).at(-1)
 const connected=online(rider,now)
 const onDuty=onShift(state,id)
 const finances=walletDetails(state,id)
 const balance=-finances.liabilityMinor/100
 return {rider:{id,name:rider.name,active:rider.active,available:rider.available,location:rider.location,gpsEnabled:rider.gpsEnabled,connected:rider.connected,presence:rider.presence,zoneState:rider.zoneState},
  zone,shift,online:connected,onShift:onDuty,available:rider.active&&rider.available&&onDuty&&connected&&!current&&!offers.length&&insideZone(rider,zone)&&finances.remainingMinor>0,
  balance,finances,journal:(state.finance?.journal??[]).filter(entry=>entry.riderId===id).slice(-100).reverse(),completedToday:history.filter(o=>o.delivered!==undefined&&day.format(o.delivered)===day.format(now)).length,offers,delivery:current?delivery(current):undefined,
  history:history.slice(0,100).map(delivery),entries:state.entries.filter(e=>e.kind==='wallet'&&e.riderId===id).slice(-100).reverse(),
  events:(state.trackingEvents??[]).filter(e=>e.riderId===id).slice(-100).reverse()}
}
export function riderDeliveryAction(state:State,id:string,orderId:string,action:string,now:number,simulated:boolean,destination?:Coordinate,reason?:string){
 const rider=state.riders.find(r=>r.id===id)
 const order=state.orders.find(o=>o.id===orderId&&o.riderId===id)
 if(!rider||!order||!rider.active)throw Error('Assigned order unavailable')
 if(action==='delivery'&&order.status==='delivered')return
 if(action==='fail'&&order.status==='failed')return
 if(action==='start-return'&&order.returnTrip)return
 if(action==='confirm-return'&&order.returnTrip?.receivedAt!==undefined)return
 if(action==='collect-cash'&&order.finance?.collectedAt!==undefined)return
 if(!online(rider,now)||!onShift(state,id))throw Error('Start a shift and publish a fresh location')
 const requireNear=(point:Coordinate|undefined)=>{
  if(!point||distance(rider.location!,point)>250)throw Error('Move within 250 metres before confirming arrival')
 }
 if(action==='confirm-return'&&order.status==='picked_up'&&order.returnTrip){
  requireNear(pickup(state,order)?.position)
  order.returnTrip.receivedAt=now
  endOrder(state,order,'failed',order.returnTrip.reason,now)
 }else if(order.returnTrip){
  throw Error('Complete the return to the restaurant')
 }else if(action==='start-return'&&order.status==='picked_up'){
  if(!reason||reason.length>240)throw Error('Provide a return reason of up to 240 characters')
  if(order.finance?.collectedAt!==undefined)throw Error('Collected cash requires finance review')
  order.returnTrip={requestedAt:now,reason}
 }else if(action==='arrive-restaurant'&&order.status==='assigned'&&!order.arrivedRestaurantAt){
  requireNear(pickup(state,order)?.position)
  order.arrivedRestaurantAt=now
 }else if(action==='pickup'&&order.arrivedRestaurantAt&&order.status==='assigned'){
  advance(state,order,'pickup',now)
 }else if(action==='arrive-customer'&&order.status==='picked_up'&&!order.arrivedCustomerAt){
  if(simulated)requireNear(simulationDestination(state,order))
  else if(destination)requireNear(destination)
  order.arrivedCustomerAt=now
 }else if(action==='fail'&&order.arrivedCustomerAt){
  endOrder(state,order,'failed','Rider reported failed delivery',now)
 }else if(action==='collect-cash'&&order.arrivedCustomerAt&&order.status==='picked_up'){
  collectCash(state,order,now)
 }else if(action==='delivery'&&order.arrivedCustomerAt&&order.status==='picked_up'){
  advance(state,order,'deliver',now)
 }else throw Error('Invalid delivery transition')
}
