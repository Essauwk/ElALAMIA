import {randomUUID} from 'node:crypto'
import {distance,freshness,insideZone,isCoordinate,onShift,online} from '../shared/geo.ts'
import {finished,type Location,type Order,type Rider,type State,type TrackingEvent} from '../shared/model.ts'

export function record(state:State,rider:Rider,kind:TrackingEvent['kind'],at:number,details:Partial<Pick<TrackingEvent,'orderId'|'duration'|'location'>>={}){
 ;(state.trackingEvents??=[]).push({id:randomUUID(),riderId:rider.id,zoneId:rider.zone,kind,at,...details})
}
export function refreshTracking(state:State,now:number){
 let changed=false
 for(const rider of state.riders){
  if(!rider.active||!onShift(state,rider.id)){
   if(rider.presence||rider.zoneState||rider.outsideSince!==undefined){
    delete rider.presence;delete rider.zoneState;delete rider.outsideSince;delete rider.trackedZone
    changed=true
   }
   continue
  }
  const presence=online(rider,now)?'online':rider.connected===false||rider.heartbeat===undefined||now-rider.heartbeat>=freshness?'offline':'stale'
  if(presence!==rider.presence){
   record(state,rider,presence,now)
   rider.presence=presence
   changed=true
  }
  if(presence!=='online')continue
  if(rider.trackedZone!==rider.zone){
   delete rider.zoneState;delete rider.outsideSince
   rider.trackedZone=rider.zone
   changed=true
  }
  const current=insideZone(rider,state.zones.find(z=>z.id===rider.zone))?'inside':'outside'
  if(current!==rider.zoneState){
   const order=state.orders.find(o=>o.riderId===rider.id&&!finished(o))
   if(current==='outside'){
    rider.outsideSince=now
    record(state,rider,'zone_exit',now,{orderId:order?.id})
   }else{
    record(state,rider,'zone_entry',now,{duration:rider.outsideSince===undefined?undefined:now-rider.outsideSince})
    delete rider.outsideSince
   }
   rider.zoneState=current
   changed=true
  }
 }
 return changed
}
export function updateLocation(rider:Rider,value:Record<string,unknown>,now:number,source:Location['source']){
 const {accuracy,heading,speed,timestamp}=value
 if(!isCoordinate(value)||typeof accuracy!=='number'||!Number.isFinite(accuracy)||accuracy<0||accuracy>200||
  typeof heading!=='number'||!Number.isFinite(heading)||heading<0||heading>=360||
  typeof speed!=='number'||!Number.isFinite(speed)||speed<0||speed>100||
  typeof timestamp!=='number'||!Number.isSafeInteger(timestamp)||timestamp<now-freshness||timestamp>now+5000||
  timestamp<=(rider.location?.timestamp??0))throw Error('Invalid, stale or out-of-order location')
 rider.location={lat:value.lat,lng:value.lng,accuracy,heading,speed,timestamp,source}
 rider.heartbeat=now
 rider.connected=true
 rider.gpsEnabled=true
}
export function trackingView(state:State,restaurantId:string,now:number){
 const restaurant=state.restaurants.find(r=>r.id===restaurantId)
 if(!restaurant)return undefined
 const orders=state.orders.filter(o=>o.restaurantId===restaurantId).map(o=>{
  const rider=o.status==='assigned'||o.status==='picked_up'?state.riders.find(r=>r.id===o.riderId):undefined
  const location=rider&&online(rider,now)?rider.location:undefined
  const approaching=o.status==='assigned'&&Boolean(location&&distance(location,restaurant.position)<=250)
  return {id:o.id,status:o.status,arrivalAt:o.arrivalAt,pickupVerifiedAt:o.pickupVerifiedAt,riderName:rider?.name,approaching,location,customerLocation:o.details?.customerLocation,customerName:o.details?.customerName,customerAddress:o.details?.customerAddress}
 })
 return {restaurant,orders}
}
export function orderEvent(state:State,rider:Rider,order:Order,kind:'assigned'|'pickup'|'delivery',now:number){
 record(state,rider,kind,now,{orderId:order.id,location:online(rider,now)?rider.location:undefined})
}
