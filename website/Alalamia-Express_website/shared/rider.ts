import type {Coordinate,Entry,Location,Order,Shift,TrackingEvent,Zone} from './model.ts'

export type RiderPickup={name:string;address:string;position:Coordinate;synthetic:boolean}
export type RiderOffer={id:string;orderId:string;expires:number;pickup:RiderPickup;distanceMeters:number|null}
import type {Journal,riderMoney} from './finance.ts'
export type RiderDelivery=Pick<Order,'id'|'status'|'acceptedAt'|'arrivedRestaurantAt'|'pickedUp'|'arrivedCustomerAt'|'delivered'|'arrivalAt'|'returnTrip'> & {cashDueMinor?:number;cashCollectedAt?:number;pickup?:RiderPickup;simulatedDestination?:Coordinate}
export type RiderSnapshot={
 rider:{id:string;name:string;active:boolean;available:boolean;location?:Location;gpsEnabled?:boolean;connected?:boolean;presence?:'online'|'offline'|'stale';zoneState?:'inside'|'outside'}
 zone?:Zone;shift?:Shift;online:boolean;onShift:boolean;available:boolean;balance:number;finances:ReturnType<typeof riderMoney>;journal:Journal[];completedToday:number
 offers:RiderOffer[];delivery?:RiderDelivery;history:RiderDelivery[];entries:Entry[];events:TrackingEvent[]
}
export type CustomerDeliveryContact={name:string|null;phone:string|null;address:string|null;coordinates?:string|null}
