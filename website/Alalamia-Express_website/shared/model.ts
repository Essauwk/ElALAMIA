import {riderMoney,type FinanceState,type OrderFinance} from './finance.ts'
export type Coordinate={lat:number;lng:number}
export type Location=Coordinate & {accuracy:number;heading:number;speed:number;timestamp:number;source:'gps'|'simulation'}
export type TrackingStatus='available'|'delivering'|'outside'|'offline'|'off_shift'|'busy'
export type TrackingEvent={id:string;riderId:string;zoneId:string;kind:'zone_exit'|'zone_entry'|'stale'|'offline'|'online'|'return_required'|'assigned'|'pickup'|'delivery';at:number;orderId?:string;duration?:number;location?:Location}
export type Zone={id:string;name:string;active:boolean;polygon:Coordinate[];positionSource:'selected'|'synthetic'}
type ZoneMember={id:string;name:string;zone:string}
export type RestaurantPosition={position:Coordinate;formattedAddress:string;positionSource:'selected'|'synthetic'}
export type Restaurant=ZoneMember & RestaurantPosition & {logo?:string;phone?:string;username?:string;visiblePassword?:string;companySharePercent?:number;riderSharePercent?:number;baseIncludedKm?:number;extraKmFee?:number;outOfZoneKmFee?:number;extraDeliveryMinutes?:number}
export type Rider=ZoneMember & {active:boolean;available:boolean;debtLimit:number;username?:string;visiblePassword?:string;phone?:string;location?:Location;heartbeat?:number;connected?:boolean;gpsEnabled?:boolean;outsideSince?:number;presence?:'online'|'offline'|'stale';zoneState?:'inside'|'outside';trackedZone?:string}
export type Shift={id:string;riderId:string;start:number;end?:number}
export type Entry={id:string;kind:'wallet'|'revenue'|'expense';amount:number;note:string;riderId?:string;at:number}
type BaseOrder={finance?:OrderFinance;financialStatus?:'posted'|'unconfigured'|'pending';id:string;restaurantId:string;receiptId:string;receiptFingerprint?:string;pickupCode?:string;pickupVerifiedAt?:number;distanceKm?:number;actualDistanceKm?:number;outOfZoneDelivery?:boolean;extraKmChargeEgp?:number;estimatedMinutes?:number;created:number;status:'queued'|'offered'|'assigned'|'picked_up'|'delivered'|'cancelled'|'failed';endedAt?:number;endReason?:string;offer?:{id?:string;riderId:string;expires:number};riderId?:string;events:{riderId:string;kind:'accepted'|'rejected'|'timeout';at:number}[];pickedUp?:number;delivered?:number;estimate?:number;actual?:number;arrivalAt?:number;acceptedAt?:number;arrivedRestaurantAt?:number;arrivedCustomerAt?:number;pickupLocation?:Location;deliveryLocation?:Location}
export const finished=(order:Order)=>order.status==='delivered'||order.status==='cancelled'||order.status==='failed'
export type ReturnTrip={requestedAt:number;reason:string;receivedAt?:number}
export type OrderDetails={customerName?:string;customerPhone?:string;customerAddress?:string;itemsText?:string;mapsLink?:string;customerLocation?:Coordinate;orderTotal?:number}
export type Order=BaseOrder & {returnTrip?:ReturnTrip;details?:OrderDetails}
export type Notice={id:string;kind:'waiting_rider'|'late_pickup'|'late_delivery'|'wallet_limit'|'receipt_review'|'settlement_pending'|'settlement_approved'|'finance_unconfigured'|'finance_pending';at:number;reference:string;riderId?:string}
export type CustomerRecord={id:string;restaurantId:string;name:string;phone:string;address:string;mapsLink?:string;location?:Coordinate;orderCount:number;lastOrderAt:number;createdAt:number}
export type OpsSettings={deliveryGeofenceMeters?:number;enforceDeliveryGeofence?:boolean;pickupGeofenceMeters?:number;enforcePickupGeofence?:boolean}
export type State={finance?:FinanceState;receiptRequests?:{restaurantId:string;receiptId:string;created:number}[];notices?:Notice[];noticeReadThrough?:number;riders:Rider[];restaurants:Restaurant[];zones:Zone[];shifts:Shift[];entries:Entry[];orders:Order[];trackingEvents?:TrackingEvent[];customers?:CustomerRecord[];opsSettings?:OpsSettings}
export type RestaurantTracking={restaurant:Restaurant;orders:(Pick<Order,'id'|'status'|'arrivalAt'|'pickupVerifiedAt'> & {riderName?:string;approaching?:boolean;location?:Location;customerLocation?:Coordinate;customerName?:string;customerAddress?:string})[]}
export const wallet=(state:State,id:string)=>state.entries.filter(e=>e.kind==='wallet'&&e.riderId===id).reduce((sum,e)=>sum+Math.round(e.amount*100),0)/100
export function walletDetails(state:State,id:string){
 const rider=state.riders.find(r=>r.id===id)
 return riderMoney(state.finance?.journal??[],id,Math.round(wallet(state,id)*100),Math.round((rider?.debtLimit??0)*100))
}
export function totals(entries:Entry[]){
 const sum=(kind:Entry['kind'])=>entries.filter(e=>e.kind===kind).reduce((total,e)=>total+Math.round(e.amount*100),0)
 const revenue=sum('revenue'),expenses=sum('expense')
 return {revenue:revenue/100,expenses:expenses/100,profit:(revenue-expenses)/100}
}
