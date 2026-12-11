import type {Coordinate,Order,Rider,State,TrackingStatus,Zone} from './model.ts'

export const cairo={lat:30.0444,lng:31.2357}
export const freshness=30_000
export function isCoordinate(value:unknown):value is Coordinate {
 if(!value||typeof value!=='object')return false
 const {lat,lng}=value as Partial<Coordinate>
 return typeof lat==='number'&&Number.isFinite(lat)&&Math.abs(lat)<=90&&typeof lng==='number'&&Number.isFinite(lng)&&Math.abs(lng)<=180
}
function cross(a:Coordinate,b:Coordinate,p:Coordinate){
 return (b.lng-a.lng)*(p.lat-a.lat)-(b.lat-a.lat)*(p.lng-a.lng)
}
function onSegment(a:Coordinate,b:Coordinate,p:Coordinate){
 const epsilon=1e-10
 return Math.abs(cross(a,b,p))<epsilon&&p.lat>=Math.min(a.lat,b.lat)-epsilon&&p.lat<=Math.max(a.lat,b.lat)+epsilon&&p.lng>=Math.min(a.lng,b.lng)-epsilon&&p.lng<=Math.max(a.lng,b.lng)+epsilon
}
export function inPolygon(point:Coordinate,polygon:Coordinate[]){
 let inside=false
 for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const a=polygon[j],b=polygon[i]
  if(onSegment(a,b,point))return true
  if((a.lat>point.lat)!==(b.lat>point.lat)&&point.lng<(b.lng-a.lng)*(point.lat-a.lat)/(b.lat-a.lat)+a.lng)inside=!inside
 }
 return inside
}
export function validPolygon(value:unknown):value is Coordinate[]{
 if(!Array.isArray(value)||value.length<3||value.length>100||!value.every(isCoordinate))return false
 const points:Coordinate[]=value
 if(new Set(points.map(p=>p.lat+','+p.lng)).size!==points.length)return false
 const area=points.reduce((sum,p,i)=>sum+cross(points[0],p,points[(i+1)%points.length]),0)
 if(Math.abs(area)<1e-10)return false
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length]
  for(let j=i+2;j<points.length;j++){
   if(i===0&&j===points.length-1)continue
   const c=points[j],d=points[(j+1)%points.length]
   if(onSegment(a,b,c)||onSegment(a,b,d)||onSegment(c,d,a)||onSegment(c,d,b))return false
   if(cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)return false
  }
 }
 return true
}
export function distance(a:Coordinate,b:Coordinate){
 const rad=Math.PI/180
 const s=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2
 return 12_742_000*Math.asin(Math.sqrt(Math.min(1,s)))
}
export const onShift=(state:Pick<State,'shifts'>,riderId:string)=>state.shifts.some(s=>s.riderId===riderId&&s.end===undefined)
export const insideZone=(rider:Rider,zone?:Zone)=>Boolean(rider.location&&zone?.active&&inPolygon(rider.location,zone.polygon))
export function online(rider:Rider,now:number){
 return rider.connected===true&&rider.gpsEnabled!==false&&rider.heartbeat!==undefined&&now-rider.heartbeat<freshness&&rider.location!==undefined&&now-rider.location.timestamp<freshness
}
export function riderStatus(state:State,rider:Rider,now:number,order?:Order):TrackingStatus{
 if(!rider.active||!onShift(state,rider.id))return 'off_shift'
 if(!online(rider,now))return 'offline'
 if(!insideZone(rider,state.zones.find(z=>z.id===rider.zone)))return 'outside'
 if(order)return 'delivering'
 if(rider.available&&!state.orders.some(o=>o.offer?.riderId===rider.id&&o.offer.expires>now))return 'available'
 return 'busy'
}
