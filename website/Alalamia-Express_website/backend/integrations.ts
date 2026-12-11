import {distance} from '../shared/geo.ts'
import type {Coordinate,Notice} from '../shared/model.ts'
import type {State} from '../shared/model.ts'
import type {MobileAuth} from './mobile-auth.ts'

export interface RouteProvider {
 estimate(from:Coordinate,to:Coordinate):Promise<{meters:number;durationMs:number}>
}
export const straightLineEta=(from:Coordinate,to:Coordinate)=>Math.max(60_000,Math.round(distance(from,to)/7*1000))
export function googleRoutesProvider(key:string):RouteProvider {
 return {async estimate(from,to){
  const waypoint=(point:Coordinate)=>({location:{latLng:{latitude:point.lat,longitude:point.lng}}})
  const response=await fetch('https://routes.googleapis.com/directions/v2:computeRoutes',{
   method:'POST',signal:AbortSignal.timeout(4000),
   headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':'routes.distanceMeters,routes.duration'},
   body:JSON.stringify({origin:waypoint(from),destination:waypoint(to),travelMode:'DRIVE'})
  })
  if(!response.ok)throw Error('Google Routes request failed')
  const data=await response.json() as {routes?:{distanceMeters:number;duration:string}[]}
  const route=data.routes?.[0],seconds=Number(route?.duration?.replace(/s$/,''))
  if(!route||!Number.isFinite(seconds)||!Number.isFinite(route.distanceMeters))throw Error('Google Routes returned no usable route')
  return {meters:route.distanceMeters,durationMs:Math.round(seconds*1000)}
 }}
}
export interface WhatsAppNotificationProvider {
 outbox(events:Notice[]):{eventId:string;kind:Notice['kind'];queuedAt:number;status:'development-only'}[]
}
export const developmentWhatsAppOutbox:WhatsAppNotificationProvider={
 outbox(events){return events.map(event=>({eventId:event.id,kind:event.kind,queuedAt:event.at,status:'development-only'}))}
}
export type RiderPushJob={id:string;platform:'android'|'ios';pushToken:string;offerId:string;expiresAt:number}
export interface RiderOfferPushProvider{
 sendOffer(job:RiderPushJob):Promise<void>
}
export function pendingOfferPush(state:State,auth:MobileAuth|undefined,now:number):RiderPushJob[]{
 return state.orders.flatMap(order=>{
  const offer=order.offer
  if(order.status!=='offered'||!offer||offer.expires<=now||!state.riders.some(r=>r.id===offer.riderId&&r.active))return []
  const offerId=offer.id??order.id
  return (auth?.devices??[]).flatMap(device=>{
   if(device.riderId!==offer.riderId||!device.pushToken||!auth?.sessions.some(session=>session.riderId===device.riderId&&session.deviceId===device.deviceId&&session.refreshExpiresAt>now))return []
   return [{id:offerId+':'+device.riderId+':'+device.deviceId,platform:device.platform,pushToken:device.pushToken,offerId,expiresAt:offer.expires}]
  })
 })
}
