import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react'
import {TrackingMap,type MapMarker} from '../shared/TrackingMap'
import {cairo,distance,inPolygon,onShift,riderStatus} from '../shared/geo'
import {finished,walletDetails,type Coordinate,type State,type TrackingStatus,type Zone} from '../shared/model'

type Translate=(en:string,ar:string)=>string
type Action=(path:string,data:Record<string,unknown>,method?:string)=>Promise<void>
const colors:Record<TrackingStatus,string>={available:'#00875f',delivering:'#2172ed',outside:'#db7224',offline:'#cf3652',off_shift:'#727e90',busy:'#727e90'}
const statusText={available:['Available','متاح'],delivering:['Delivering','قيد التوصيل'],outside:['Outside zone','خارج المنطقة'],offline:['Offline / stale','غير متصل / موقع قديم'],off_shift:['Off shift / suspended','خارج الوردية / موقوف'],busy:['Unavailable','غير متاح']} as const
const eventText={zone_exit:['Exited zone','خرج من المنطقة'],zone_entry:['Entered zone','دخل المنطقة'],stale:['Location stale or GPS disabled','موقع قديم أو GPS متوقف'],offline:['Rider offline','المندوب غير متصل'],online:['Rider online','المندوب متصل'],return_required:['Return to assigned zone','العودة للمنطقة المخصصة'],assigned:['Order assigned','تم تعيين الطلب'],pickup:['Pickup recorded','تم تسجيل الاستلام'],delivery:['Delivery recorded','تم تسجيل التسليم']} as const
export const trackingEventLabel=(kind:keyof typeof eventText,t:Translate)=>t(eventText[kind][0],eventText[kind][1])
const format=(n:number,locale:string)=>new Date(n).toLocaleString(locale,{timeZone:'Africa/Cairo'})
function select(label:string,value:string,onChange:(id:string)=>void,options:{id:string;name:string}[],placeholder?:string){
 return <label>{label}<select value={value} onChange={e=>onChange(e.target.value)}>{placeholder&&<option value="">{placeholder}</option>}{options.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
}
export function LiveTracking({state,t,locale,act,connected,canSimulate,financeVisible}:{state:State & {simulator:boolean;debtLimitedRiders?:string[]};t:Translate;locale:string;act:Action;connected:boolean;canSimulate:boolean;financeVisible:boolean}){
 const [status,setStatus]=useState('')
 const [restaurant,setRestaurant]=useState('')
 const [zone,setZone]=useState('')
 const [selected,setSelected]=useState('')
 const [simId,setSimId]=useState('')
 const [motion,setMotion]=useState<{riderId:string;target:Coordinate}|null>(null)
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const now=Date.now()
 const rows=state.riders.map(r=>{
  const order=state.orders.find(o=>o.riderId===r.id&&!finished(o))
  const status=riderStatus(state,r,now,order)
  const debtLimited=state.debtLimitedRiders?.includes(r.id)??walletDetails(state,r.id).remainingMinor===0
  return {r,order,status:status==='available'&&debtLimited?'busy' as const:status}
 })
 const shown=rows.filter(({r,order,status:s})=>(!status||status===s)&&(!zone||r.zone===zone)&&(!restaurant||(order?order.restaurantId===restaurant:r.zone===state.restaurants.find(x=>x.id===restaurant)?.zone)))
 const shops=state.restaurants.filter(r=>(!restaurant||r.id===restaurant)&&(!zone||r.zone===zone))
 const rider=state.riders.find(r=>r.id===simId)??state.riders[0]
 const inspected=shown.find(({r})=>r.id===selected)
 const boundaries=useMemo(()=>state.zones.map(z=>({id:z.id,path:z.polygon,active:z.active})),[state.zones])
 const point=(id:string)=>state.riders.find(r=>r.id===id)?.location
 const startPoint=useRef<Coordinate | undefined>(undefined)
 useEffect(()=>{
  if(!motion)return
  let stopped=false
  let timer:ReturnType<typeof setTimeout>|undefined
  const send=async(start:Coordinate)=>{
   if(stopped)return
   const remaining=distance(start,motion.target)
   const ratio=Math.min(1,27/Math.max(remaining,1))
   const next={lat:start.lat+(motion.target.lat-start.lat)*ratio,lng:start.lng+(motion.target.lng-start.lng)*ratio}
   const heading=(Math.atan2(next.lng-start.lng,next.lat-start.lat)*180/Math.PI+360)%360
   try{
    await act('tracking/'+motion.riderId,{action:'location',...next,accuracy:15,heading,speed:Math.min(15,remaining/2),timestamp:Date.now()})
    if(!stopped&&ratio<1)timer=setTimeout(()=>void send(next),1800)
    else if(!stopped)setMotion(null)
   }catch(e){if(!stopped){setError((e as Error).message);setMotion(null)}}
  }
  void send(startPoint.current??cairo)
  return()=>{stopped=true;clearTimeout(timer)}
 },[motion,act])
 async function command(data:Record<string,unknown>){
  if(!rider)return
  setMotion(null);setBusy(true);setError('')
  try{await act('tracking/'+rider.id,data)}catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 const position=(target:Coordinate)=>void command({action:'location',...target,accuracy:15,heading:0,speed:0,timestamp:Date.now()})
 const assignedZone=state.zones.find(z=>z.id===rider?.zone)
 const assignedShop=state.restaurants.find(s=>s.id===rows.find(row=>row.r.id===rider?.id)?.order?.restaurantId)??state.restaurants.find(s=>s.zone===rider?.zone)
 const boundary=assignedZone?.polygon??[]
 const center=assignedShop?.position??boundary[0]??cairo
 const inside=boundary.length&&!inPolygon(center,boundary)?boundary[0]:center
 const outside={lat:Math.min(89.99,Math.max(center.lat,...boundary.map(p=>p.lat))+.006),lng:center.lng}
 const move=(target:Coordinate)=>{
  if(!rider)return
  setError('')
  startPoint.current=point(rider.id)??cairo
  setMotion({riderId:rider.id,target})
 }
 const markers:MapMarker[]=[
  ...shown.flatMap(({r,status})=>r.location?[{id:r.id,point:r.location,label:r.name+(r.location.source==='gps'?'':' · '+t('Simulated','محاكاة')),color:colors[status],kind:'rider' as const}]:[]),
  ...shops.map(shop=>({id:shop.id,point:shop.position,label:shop.name+(shop.positionSource==='synthetic'?' · '+t('Synthetic','تجريبي'):''),color:'#8045ba',kind:'restaurant' as const}))
 ]
 return <><section className="panel stack"><div className="line spread"><h2>{t('Live Cairo tracking','تتبع القاهرة')}</h2><span className={'badge '+(connected?'good':'warn')}>{connected?t('Live stream connected','البث متصل'):t('Reconnecting · polling fallback','إعادة الاتصال · تحديث دوري')}</span></div>
 <div className="tracking-controls">{select(t('Rider status','حالة المندوب'),status,setStatus,Object.entries(statusText).map(([id,[en,ar]])=>({id,name:t(en,ar)})),t('All statuses','كل الحالات'))}{select(t('Restaurant','المطعم'),restaurant,setRestaurant,state.restaurants,t('All restaurants','كل المطاعم'))}{select(t('Zone','المنطقة'),zone,setZone,state.zones,t('All zones','كل المناطق'))}</div>
 <TrackingMap markers={markers} zones={boundaries.filter(z=>!zone||z.id===zone)} label={t('Rider and restaurant locations','مواقع المندوبين والمطاعم')} simulationLabel={t('Simulation map · no Google Maps connection','خريطة محاكاة · لا يوجد اتصال بخرائط Google')} onMarker={setSelected}/>
 <div className="line">{Object.entries(statusText).map(([key,[en,ar]])=><span className="badge" key={key} style={{background:colors[key as TrackingStatus],color:'white'}}>{t(en,ar)}</span>)}</div>
 <div className="line">{shown.map(row=>{
  const wd=walletDetails(state,row.r.id)
  return <button key={row.r.id} className="btn" aria-pressed={row.r.id===selected} onClick={()=>setSelected(row.r.id)}>
   <span>{row.r.name}</span>
   {financeVisible&&<span className="badge good" style={{marginInlineStart:6}}>{Math.round(wd.earningsMinor/100)} ج</span>}
  </button>
 })}</div>
 {inspected&&<article className="tracking-detail stack" aria-live="polite"><strong>{inspected.r.name}</strong><dl>
 <dt>{t('Rider ID','رقم المندوب')}</dt><dd>{inspected.r.id}</dd><dt>{t('Status','الحالة')}</dt><dd>{t(statusText[inspected.status][0],statusText[inspected.status][1])}</dd>
 <dt>{t('Assigned zone','المنطقة المخصصة')}</dt><dd>{state.zones.find(z=>z.id===inspected.r.zone)?.name??inspected.r.zone}</dd><dt>{t('Current order','الطلب الحالي')}</dt><dd>{inspected.order?`${inspected.order.id.slice(0,15)} (${inspected.order.actualDistanceKm??0} / ${inspected.order.distanceKm??'—'} km)`:'—'}</dd>
 <dt>{t('Last update','آخر تحديث')}</dt><dd>{inspected.r.location?.timestamp?format(inspected.r.location.timestamp,locale):'—'} · {inspected.r.location?.source==='gps'?'GPS':t('Simulated','محاكاة')}</dd>
 <dt>{t('Total distance','إجمالي المسافة')}</dt><dd dir="ltr">{Number(state.orders.filter(o=>o.riderId===inspected.r.id&&o.status==='delivered').reduce((sum,o)=>sum+(o.actualDistanceKm||o.distanceKm||0),0).toFixed(2))} km</dd>
 {financeVisible&&<>
  <dt>{t('Live earnings','أرباح المندوب (لايف)')}</dt><dd style={{color:'#15803d',fontWeight:800}}>{new Intl.NumberFormat(locale,{style:'currency',currency:'EGP'}).format(walletDetails(state,inspected.r.id).earningsMinor/100)}</dd>
  <dt>{t('Cash held','العهدة (النقد لدى المندوب)')}</dt><dd>{new Intl.NumberFormat(locale,{style:'currency',currency:'EGP'}).format(walletDetails(state,inspected.r.id).cashMinor/100)}</dd>
  <dt>{t('Wallet liability','التزام المحفظة')}</dt><dd>{new Intl.NumberFormat(locale,{style:'currency',currency:'EGP'}).format(walletDetails(state,inspected.r.id).liabilityMinor/100)}</dd>
 </>}
 {inspected.r.outsideSince!==undefined&&<><dt>{t('Outside for','مدة الخروج')}</dt><dd>{Math.max(0,Math.floor((now-inspected.r.outsideSince)/1000))} s</dd></>}</dl></article>}
 </section>
 {state.simulator&&canSimulate&&rider&&<section className="panel stack"><div className="line spread"><h2>{t('Development location simulator','محاكي الموقع للتطوير')}</h2><span className="badge warn">{t('Simulated GPS','GPS محاكى')}</span></div>
 {select(t('Rider','المندوب'),rider.id,id=>{setMotion(null);setSimId(id)},state.riders)}
 {error&&<p className="error" role="alert">{error}</p>}
 <div className="line"><button className="btn primary" disabled={busy} onClick={()=>position(inside)}>{t('Return to zone / reconnect','العودة للمنطقة / إعادة الاتصال')}</button><button className="btn" disabled={busy} onClick={()=>position(outside)}>{t('Move outside zone','الانتقال خارج المنطقة')}</button>
 <button className="btn" disabled={busy} onClick={()=>void command({action:'heartbeat',gpsEnabled:false})}>{t('Disable GPS','تعطيل GPS')}</button><button className="btn" disabled={busy} onClick={()=>void command({action:'disconnect'})}>{t('Lose connection','قطع الاتصال')}</button>
 <button className="btn" disabled={busy||!assignedShop} onClick={()=>move(center)}>{t('Move toward restaurant','التحرك نحو المطعم')}</button><button className="btn" disabled={busy} onClick={()=>move({lat:center.lat+.005,lng:center.lng+.007})}>{t('Move toward synthetic customer','التحرك نحو عميل تجريبي')}</button>
 {motion&&<button className="btn danger" onClick={()=>setMotion(null)}>{t('Stop movement','إيقاف الحركة')}</button>}</div>
 {!onShift(state,rider.id)&&<p className="small muted">{t('Start a shift in Shifts and Attendance to enable dispatch and geofence alerts.','ابدأ وردية لتفعيل التوزيع وتنبيهات المنطقة.')}</p>}</section>}</>
}
export function ZoneEditor({zone,t,save,cancel}:{zone?:Zone;t:Translate;save:Action;cancel:()=>void}){
 const [name,setName]=useState(zone?.name??'')
 const [active,setActive]=useState(zone?.active??true)
 const [path,setPath]=useState<Coordinate[]>(zone?.polygon??[])
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 async function submit(e:FormEvent){
  e.preventDefault()
  setBusy(true);setError('')
  try{await save('zones'+(zone?'/'+zone.id:''),{name,active,polygon:path},zone?'PUT':'POST');cancel()}catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <form onSubmit={submit} className="panel stack"><h2>{zone?t('Edit delivery zone','تعديل منطقة التوصيل'):t('Draw delivery zone','رسم منطقة التوصيل')}</h2>
 {zone?.positionSource==='synthetic'&&<span className="badge warn">{t('Synthetic Cairo zone','منطقة تجريبية في القاهرة')}</span>}
 <div className="tracking-controls"><label>{t('Zone name','اسم المنطقة')}<input required value={name} onChange={e=>setName(e.target.value)}/></label><label className="line"><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/>{t('Active','نشطة')}</label></div>
 <p className="small muted">{t('Click the map to add vertices. Drag a Google Maps vertex, or select and reposition a vertex on the simulation map. Coordinates can also be edited below.','انقر على الخريطة لإضافة نقاط. اسحب النقطة أو حددها وانقلها في خريطة المحاكاة. يمكن تعديل الإحداثيات أدناه.')}</p>
 <TrackingMap markers={[]} draft={path} onDraft={setPath} label={t('Zone polygon editor','محرر حدود المنطقة')} simulationLabel={t('Simulation map · polygon editing','خريطة محاكاة · تعديل الحدود')}/>
 {path.length>0&&<div className="vertices stack">{path.map((p,i)=><div className="vertex-row" key={i}>{(['lat','lng'] as const).map(key=><label key={key}>{key==='lat'?t('Latitude','خط العرض'):t('Longitude','خط الطول')} {i+1}<input type="number" step="any" required value={p[key]} onChange={e=>{const value=e.target.valueAsNumber;if(Number.isFinite(value))setPath(prev=>prev.map((point,j)=>j===i?{...point,[key]:value}:point))}}/></label>)}<button type="button" className="btn danger" onClick={()=>setPath(prev=>prev.filter((_,j)=>j!==i))}>{t('Remove','إزالة')}</button></div>)}</div>}
 {error&&<p className="error" role="alert">{error}</p>}<div className="line"><button className="btn primary" disabled={busy||path.length<3}>{t('Save zone','حفظ المنطقة')}</button><button type="button" className="btn" disabled={busy} onClick={cancel}>{t('Cancel','إلغاء')}</button><button type="button" className="btn" disabled={busy||!path.length} onClick={()=>setPath([])}>{t('Clear vertices','مسح النقاط')}</button></div>
 </form>
}
