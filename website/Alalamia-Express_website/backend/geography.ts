import {cairo,isCoordinate,validPolygon} from '../shared/geo.ts'
import type {Coordinate,Location,State} from '../shared/model.ts'

export const demoPolygon:Coordinate[]=[
 {lat:30.0744,lng:31.1957},{lat:30.0744,lng:31.2757},
 {lat:30.0144,lng:31.2757},{lat:30.0144,lng:31.1957}
]
export const demoLocation=(position:Coordinate):Location=>({...position,accuracy:20,heading:0,speed:0,timestamp:0,source:'simulation'})
// Legacy grid values are offsets in a synthetic Cairo fixture, never GPS fixes.
function legacyPosition(x:unknown,y:unknown):Coordinate {
 const offset=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?Math.max(-250,Math.min(250,value))-50:0
 return {lat:cairo.lat-offset(y)*0.0006,lng:cairo.lng+offset(x)*0.0008}
}
type LegacyRestaurant=Omit<State['restaurants'][number],'position'|'formattedAddress'|'positionSource'> & Partial<State['restaurants'][number]> & {x?:number;y?:number}
type LegacyZone=Pick<State['zones'][number],'id'|'name'> & Partial<State['zones'][number]> & {minX?:number;maxX?:number;minY?:number;maxY?:number}
type LegacyRider=State['riders'][number] & {x?:number;y?:number;position?:Coordinate}
type LegacyState=Omit<State,'restaurants'|'zones'|'riders'> & {restaurants:LegacyRestaurant[];zones:LegacyZone[];riders:LegacyRider[]}
export function migrateGeography<T extends LegacyState>(stored:T):State & Omit<T,keyof State>{
 return {
  ...stored,
  restaurants:stored.restaurants.map(({x,y,position,formattedAddress,positionSource,...restaurant})=>{
   const demo=legacyPosition(x,y)
   const explicit=isCoordinate(position)
   const matchesDemo=explicit&&Math.abs(position.lat-demo.lat)<1e-9&&Math.abs(position.lng-demo.lng)<1e-9
   const source=!explicit?'synthetic':positionSource??(matchesDemo?'synthetic':'selected')
   return {...restaurant,position:explicit?position:demo,positionSource:source,formattedAddress:formattedAddress??(source==='synthetic'?'Synthetic Cairo location':'')}
  }),
  zones:stored.zones.map(({minX,maxX,minY,maxY,polygon,positionSource,...zone})=>{
   const corners=[legacyPosition(minX??0,minY??0),legacyPosition(maxX??100,minY??0),legacyPosition(maxX??100,maxY??100),legacyPosition(minX??0,maxY??100)]
   const explicit=validPolygon(polygon)
   const matchesDemo=explicit&&polygon.length===4&&polygon.every((p,i)=>Math.abs(p.lat-corners[i].lat)<1e-9&&Math.abs(p.lng-corners[i].lng)<1e-9)
   return {...zone,active:zone.active??true,polygon:explicit?polygon:validPolygon(corners)?corners:structuredClone(demoPolygon),positionSource:explicit?positionSource??(matchesDemo?'synthetic':'selected'):'synthetic'}
  }),
  riders:stored.riders.map(({x,y,position,location,...rider})=>({...rider,location:location??demoLocation(isCoordinate(position)?position:legacyPosition(x,y))})),
  trackingEvents:stored.trackingEvents??[]
 }
}
