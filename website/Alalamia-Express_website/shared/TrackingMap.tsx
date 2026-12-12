import {useEffect,useRef,useState,type FormEvent} from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {cairo} from './geo'
import type {Coordinate} from './model'
import './map.css'

export type MapMarker={id:string;point:Coordinate;label:string;color:string;kind:'rider'|'restaurant'|'customer'}
type Boundary={id:string;path:Coordinate[];active:boolean}
export type MapRoute={from:Coordinate;to:Coordinate;color?:string}
type Props={
 markers:MapMarker[]
 zones?:Boundary[]
 route?:MapRoute
 draft?:Coordinate[]
 onDraft?:(path:Coordinate[])=>void
 onMarker?:(id:string)=>void
 picker?:{point?:Coordinate;onPick:(point:Coordinate,synthetic:boolean)=>void}
 simulationLabel:string
 label:string
}

export const hasGoogleMaps=true
export function loadGoogleMaps(){return Promise.resolve()}

const storeSvg=`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1.5-5h15L21 9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8"/><path d="M10 20v-5h4v5"/></svg>`
const bikeSvg=`<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>`
const userSvg=`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`

function pinIcon(color:string,kind:'rider'|'restaurant'|'customer',label?:string){
 const isRest=kind==='restaurant'
 const svg=isRest?storeSvg:kind==='customer'?userSvg:bikeSvg
 const safeLabel=(label??'').replace(/[<>&"]/g,'')
 return L.divIcon({
  className:'osm-pin-wrap',
  iconSize:[36,44],
  iconAnchor:[18,38],
  html:`<div class="osm-marker ${isRest?'is-rest':'is-rider'}"><div class="osm-badge" style="background:${color}">${svg}</div><div class="osm-tip" style="border-top-color:${color}"></div>${safeLabel?`<span class="osm-tag">${safeLabel}</span>`:''}</div>`
 })
}

function vertexIcon(index:number){
 return L.divIcon({
  className:'osm-vertex-wrap',
  iconSize:[18,18],
  iconAnchor:[9,9],
  html:`<div class="osm-vertex" title="#${index+1}"></div>`
 })
}

 export function TrackingMap(props:Props){
 const {markers,zones,route,draft,picker,onMarker,label}=props
 const host=useRef<HTMLDivElement>(null)
 const latest=useRef(props)
 latest.current=props
 const [map,setMap]=useState<L.Map>()
 const [satellite,setSatellite]=useState(false)
 const [locating,setLocating]=useState(false)
 const [routeInfo,setRouteInfo]=useState<{km:string;mins:number}|null>(null)
 const [searchQuery,setSearchQuery]=useState('')
 const [suggestions,setSuggestions]=useState<{name:string;sub:string;lat:number;lng:number}[]>([])
 const tileLayer=useRef<L.TileLayer>(undefined)
 const markerLayer=useRef<L.LayerGroup>(undefined)
 const zoneLayer=useRef<L.LayerGroup>(undefined)
 const routeLayer=useRef<L.LayerGroup>(undefined)
 const draftLayer=useRef<L.LayerGroup>(undefined)
 const pickerMarker=useRef<L.Marker>(undefined)
 const fittedOnce=useRef(false)

 // Initialize Leaflet map with clean Esri World Street Map tiles (zero API key!)
 useEffect(()=>{
  if(!host.current)return
  const initial=latest.current.picker?.point??latest.current.markers[0]?.point??latest.current.zones?.[0]?.path[0]??cairo
  const m=L.map(host.current,{center:[initial.lat,initial.lng],zoom:latest.current.picker?.point?16:13,zoomControl:true})
  tileLayer.current=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',{
   attribution:'&copy; Esri &copy; OpenStreetMap',
   maxZoom:19
  }).addTo(m)
  markerLayer.current=L.layerGroup().addTo(m)
  zoneLayer.current=L.layerGroup().addTo(m)
  routeLayer.current=L.layerGroup().addTo(m)
  draftLayer.current=L.layerGroup().addTo(m)
  setMap(m)
  const resizeTimer=setTimeout(()=>m.invalidateSize(),200)
  return()=>{
   clearTimeout(resizeTimer)
   m.remove()
   setMap(undefined)
  }
 },[])

 // Switch between clean Street Map and Satellite view
 useEffect(()=>{
  if(!map||!tileLayer.current)return
  const url=satellite
   ?'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
   :'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
  tileLayer.current.setUrl(url)
 },[map,satellite])

 // Render live markers (riders & restaurants)
 useEffect(()=>{
  if(!map||!markerLayer.current)return
  const group=markerLayer.current
  group.clearLayers()
  const bounds:L.LatLngTuple[]=[]
  for(const item of markers){
   const mk=L.marker([item.point.lat,item.point.lng],{icon:pinIcon(item.color,item.kind,item.label)})
   mk.bindTooltip(item.label,{direction:'top',offset:[0,-36]})
   if(item.kind==='rider'&&onMarker){
    mk.on('click',()=>latest.current.onMarker?.(item.id))
   }
   mk.addTo(group)
   bounds.push([item.point.lat,item.point.lng])
  }
  if(!fittedOnce.current&&!picker&&!draft&&bounds.length>0){
   fittedOnce.current=true
   if(bounds.length===1)map.setView(bounds[0],14)
   else map.fitBounds(bounds,{padding:[36,36],maxZoom:15})
  }
 },[map,markers,onMarker,picker,draft])

 // Render existing zones
 useEffect(()=>{
  if(!map||!zoneLayer.current)return
  const group=zoneLayer.current
  group.clearLayers()
  for(const z of zones??[]){
   if(z.path.length<3)continue
   L.polygon(z.path.map(p=>[p.lat,p.lng] as L.LatLngTuple),{
    color:z.active?'#1765df':'#7e8b9b',
    fillColor:'#72afff',
    fillOpacity:z.active?0.16:0.05,
    weight:2,
    interactive:false
   }).addTo(group)
  }
 },[map,zones])

 // Render live driving route polyline via OSRM (with straight-line fallback)
 const routeKey=route?`${route.from.lat.toFixed(4)},${route.from.lng.toFixed(4)}->${route.to.lat.toFixed(4)},${route.to.lng.toFixed(4)}:${route.color??''}`:''
 useEffect(()=>{
  if(!map||!routeLayer.current)return
  const group=routeLayer.current
  group.clearLayers()
  if(!route){setRouteInfo(null);return}
  const color=route.color??'#1558d6'
  // Draw instant dashed fallback line while fetching real OSRM road route
  const fallback=L.polyline([[route.from.lat,route.from.lng],[route.to.lat,route.to.lng]],{color,weight:4,opacity:0.6,dashArray:'8 8'}).addTo(group)
  const abort=new AbortController()
  const url=`https://router.project-osrm.org/route/v1/driving/${route.from.lng},${route.from.lat};${route.to.lng},${route.to.lat}?overview=full&geometries=geojson`
  void fetch(url,{signal:abort.signal}).then(r=>r.json()).then((data:{routes?:{distance:number;duration:number;geometry:{coordinates:[number,number][]}}[]})=>{
   if(abort.signal.aborted)return
   const first=data.routes?.[0]
   if(first?.geometry?.coordinates?.length){
    group.removeLayer(fallback)
    const latlngs=first.geometry.coordinates.map(([lng,lat])=>[lat,lng] as L.LatLngTuple)
    L.polyline(latlngs,{color:'#ffffff',weight:8,opacity:0.85}).addTo(group)
    L.polyline(latlngs,{color,weight:4.5,opacity:0.95}).addTo(group)
    setRouteInfo({km:(first.distance/1000).toFixed(1),mins:Math.max(1,Math.round(first.duration/60))})
   }
  }).catch(()=>{/* keep dashed fallback */})
  return()=>{abort.abort()}
 },[map,routeKey])

 // Restaurant location picker (click or drag pin on real map)
 const picking=picker!==undefined
 useEffect(()=>{
  if(!map||!picking)return
  const onClick=(e:L.LeafletMouseEvent)=>{
   const pt={lat:Number(e.latlng.lat.toFixed(6)),lng:Number(e.latlng.lng.toFixed(6))}
   latest.current.picker?.onPick(pt,false)
  }
  map.on('click',onClick)
  return()=>{map.off('click',onClick)}
 },[map,picking])

 useEffect(()=>{
  if(!map||!picking)return
  const pt=picker?.point
  if(!pt){
   pickerMarker.current?.remove()
   pickerMarker.current=undefined
   return
  }
  if(!pickerMarker.current){
   const mk=L.marker([pt.lat,pt.lng],{draggable:true,icon:pinIcon('#7c3aed','restaurant')}).addTo(map)
   mk.on('dragend',()=>{
    const pos=mk.getLatLng()
    latest.current.picker?.onPick({lat:Number(pos.lat.toFixed(6)),lng:Number(pos.lng.toFixed(6))},false)
   })
   pickerMarker.current=mk
  }else{
   pickerMarker.current.setLatLng([pt.lat,pt.lng])
  }
  if(!map.getBounds().contains([pt.lat,pt.lng])){
   map.setView([pt.lat,pt.lng],Math.max(map.getZoom(),15))
  }
 },[map,picking,picker?.point])

 // Interactive zone polygon drawing & editing
 const editing=draft!==undefined
 useEffect(()=>{
  if(!map||!editing)return
  const onClick=(e:L.LeafletMouseEvent)=>{
   const cur=latest.current.draft??[]
   if(cur.length>=100)return
   const pt={lat:Number(e.latlng.lat.toFixed(6)),lng:Number(e.latlng.lng.toFixed(6))}
   latest.current.onDraft?.([...cur,pt])
  }
  map.on('click',onClick)
  return()=>{map.off('click',onClick)}
 },[map,editing])

 useEffect(()=>{
  if(!map||!draftLayer.current)return
  const group=draftLayer.current
  group.clearLayers()
  if(!draft||!draft.length)return
  if(draft.length>=2){
   L.polygon(draft.map(p=>[p.lat,p.lng] as L.LatLngTuple),{
    color:'#1765df',
    fillColor:'#72afff',
    fillOpacity:0.22,
    weight:2.5
   }).addTo(group)
  }
  draft.forEach((p,idx)=>{
   const handle=L.marker([p.lat,p.lng],{draggable:true,icon:vertexIcon(idx)}).addTo(group)
   handle.on('dragend',()=>{
    const pos=handle.getLatLng()
    const next=(latest.current.draft??[]).map((item,i)=>i===idx?{lat:Number(pos.lat.toFixed(6)),lng:Number(pos.lng.toFixed(6))}:item)
    latest.current.onDraft?.(next)
   })
   handle.on('contextmenu',()=>{
    const next=(latest.current.draft??[]).filter((_,i)=>i!==idx)
    latest.current.onDraft?.(next)
   })
  })
 },[map,draft])

 // Live autocomplete suggestions for zone search
 useEffect(()=>{
  const q=searchQuery.trim()
  if(!editing||q.length<2){setSuggestions([]);return}
  const abort=new AbortController()
  const timer=setTimeout(async()=>{
   try{
    const res=await fetch('https://photon.komoot.io/api/?'+new URLSearchParams({q,lat:'30.5',lon:'31.0',limit:'5'}),{signal:abort.signal})
    const data=await res.json() as {features?:{geometry:{coordinates:[number,number]};properties:{name?:string;street?:string;city?:string;state?:string;country?:string}}[]}
    const items=(data.features??[]).map(f=>({
     name:f.properties.name||f.properties.street||f.properties.city||q,
     sub:[f.properties.street,f.properties.city,f.properties.state,f.properties.country].filter(Boolean).join('، '),
     lat:f.geometry.coordinates[1],
     lng:f.geometry.coordinates[0]
    }))
    if(!abort.signal.aborted)setSuggestions(items)
   }catch{/* ignore */}
  },260)
  return()=>{abort.abort();clearTimeout(timer)}
 },[editing,searchQuery])

 function jumpToPlace(e:FormEvent){
  e.preventDefault()
  if(suggestions[0]&&map){
   map.setView([suggestions[0].lat,suggestions[0].lng],14)
   setSuggestions([])
  }
 }

 function locateMe(){
  if(!map||locating||!navigator.geolocation)return
  setLocating(true)
  navigator.geolocation.getCurrentPosition(
   pos=>{
    setLocating(false)
    const pt={lat:Number(pos.coords.latitude.toFixed(6)),lng:Number(pos.coords.longitude.toFixed(6))}
    map.setView([pt.lat,pt.lng],17)
    if(latest.current.picker){
     latest.current.picker.onPick(pt,false)
    }
   },
   ()=>setLocating(false),
   {enableHighAccuracy:true,timeout:12000,maximumAge:0}
  )
 }

 return <div className="map-shell" dir="ltr">
  {editing&&<div className="osm-search-wrap" dir="auto">
   <form className="osm-jump-bar line" onSubmit={jumpToPlace}>
    <input value={searchQuery} onChange={e=>setSearchQuery(e.target.value)} placeholder="ابحث عن مدينة أو منطقة للانتقال إليها (مثال: دسوق، كفر الشيخ، مدينة نصر)…"/>
   </form>
   {suggestions.length>0&&<div className="osm-suggest-list">
    {suggestions.map((s,i)=><button key={i} type="button" className="osm-suggest-item" onClick={()=>{map?.setView([s.lat,s.lng],14);setSearchQuery(s.name);setSuggestions([])}}>
     <strong>{s.name}</strong>{s.sub&&<span>{s.sub}</span>}
    </button>)}
   </div>}
  </div>}
  <div className="map-stage">
   <div className={'google-map-host'+(editing||picking?' drawing':'')} ref={host} role="region" aria-label={label}/>
   <div style={{position:'absolute',top:10,right:10,zIndex:500,display:'flex',gap:6}}>
    <button type="button" className="btn" style={{background:'#fff',boxShadow:'0 2px 8px rgba(0,0,0,.18)',padding:'6px 10px',fontSize:'.8rem'}} disabled={locating} onClick={locateMe}>{locating?'جاري التحديد…':'📍 موقعي'}</button>
    <button type="button" className="btn" style={{background:'#fff',boxShadow:'0 2px 8px rgba(0,0,0,.18)',padding:'6px 10px',fontSize:'.8rem'}} onClick={()=>setSatellite(v=>!v)}>{satellite?'خريطة الشوارع':'قمر صناعي'}</button>
   </div>
   {routeInfo&&<div dir="rtl" style={{position:'absolute',bottom:12,left:12,zIndex:500,background:'rgba(13,32,71,.92)',color:'#fff',padding:'6px 12px',borderRadius:99,fontSize:'.8rem',fontWeight:800,boxShadow:'0 4px 12px rgba(0,0,0,.25)'}}>🛣️ المسافة: {routeInfo.km} كم · الوقت المتوقع: ~{routeInfo.mins} د</div>}
  </div>
 </div>
}
