export type DispatchBlocker='restaurant_missing'|'restaurant_coordinates'|'zone_unavailable'|'inactive'|'off_shift'|'unavailable'|'offline'|'gps_disabled'|'gps_missing'|'gps_stale'|'wrong_zone'|'outside_zone'|'debt_limit'|'busy'|'offer_reserved'|'previously_rejected'|'previous_timeout'
export type DispatchDiagnostic={orderId?:string;restaurantId:string;zoneId?:string;selectedRiderId?:string;nextRiderId?:string;riders:{id:string;name:string;zone:string;onShift:boolean;online:boolean;available:boolean;fixAgeMs:number|null;balance:number;finances?:ReturnType<typeof riderMoney>;debtLimit:number;distanceMeters:number|null;reasons:DispatchBlocker[]}[]}

import type {riderMoney} from './finance.ts'
