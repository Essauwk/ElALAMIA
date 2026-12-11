import {useEffect,useRef,useState} from 'react'
import {TrackingMap,type MapMarker} from '../shared/TrackingMap'
import {isCoordinate} from '../shared/geo'
import {parseCoordinatePair} from '../shared/coordinate-paste'
import type {Coordinate,RestaurantPosition} from '../shared/model'

type Props={value:Partial<RestaurantPosition>;onChange:(value:Partial<RestaurantPosition>)=>void;t:(en:string,ar:string)=>string;disabled:boolean}
type Suggestion={name:string;sub:string;full:string;lat:number;lng:number}
const noMarkers:MapMarker[]=[]

export function RestaurantLocationPicker(props:Props){
 const {value,t,disabled}=props
 const latest=useRef(props)
 latest.current=props
 const lookup=useRef(0)
 const [query,setQuery]=useState('')
 const [results,setResults]=useState<Suggestion[]>([])
 const [searching,setSearching]=useState(false)
 const [paste,setPaste]=useState('')
 const [pairError,setPairError]=useState(false)
 const [resolving,setResolving]=useState(false)

 // Live as-you-type autocomplete (Google Maps style!) via Photon + Nominatim fallback
 useEffect(()=>{
  const q=query.trim()
  if(disabled||q.length<2){setResults([]);setSearching(false);return}
  const abort=new AbortController()
  setSearching(true)
  const timer=setTimeout(async()=>{
   try{
    const bias=latest.current.value.position??{lat:30.5,lng:31.0}
    const [photonRes,nomRes]=await Promise.allSettled([
     fetch('https://photon.komoot.io/api/?'+new URLSearchParams({q,lat:String(bias.lat),lon:String(bias.lng),limit:'6'}),{signal:abort.signal}).then(r=>r.json()),
     fetch('https://nominatim.openstreetmap.org/search?'+new URLSearchParams({q,format:'json',limit:'4',countrycodes:'eg','accept-language':'ar,en'}),{signal:abort.signal}).then(r=>r.json())
    ])
    const list:Suggestion[]=[]
    const seen=new Set<string>()
    const add=(item:Suggestion)=>{
     const key=`${item.lat.toFixed(4)},${item.lng.toFixed(4)}`
     if(seen.has(key))return
     seen.add(key)
     list.push(item)
    }
    if(nomRes.status==='fulfilled'&&Array.isArray(nomRes.value)){
     for(const row of nomRes.value as {display_name:string;lat:string;lon:string}[]){
      const parts=row.display_name.split('،').length>1?row.display_name.split('،'):row.display_name.split(',')
      add({
       name:parts[0]?.trim()||row.display_name,
       sub:parts.slice(1,4).join('، ').trim(),
       full:row.display_name,
       lat:Number(row.lat),
       lng:Number(row.lon)
      })
     }
    }
    if(photonRes.status==='fulfilled'&&Array.isArray((photonRes.value as {features?:unknown[]})?.features)){
     for(const f of (photonRes.value as {features:{geometry:{coordinates:[number,number]};properties:{name?:string;street?:string;district?:string;city?:string;state?:string;country?:string}}[]}).features){
      const p=f.properties
      const name=p.name||p.street||p.city||q
      const sub=[p.street,p.district,p.city,p.state,p.country].filter(Boolean).join('، ')
      add({
       name,
       sub,
       full:sub?`${name}، ${sub}`:name,
       lat:f.geometry.coordinates[1],
       lng:f.geometry.coordinates[0]
      })
     }
    }
    if(!abort.signal.aborted)setResults(list.slice(0,7))
   }catch{
    if(!abort.signal.aborted)setResults([])
   }finally{
    if(!abort.signal.aborted)setSearching(false)
   }
  },280)
  return()=>{abort.abort();clearTimeout(timer)}
 },[query,disabled])

 function selectResult(item:Suggestion){
  const pos={lat:Number(item.lat.toFixed(6)),lng:Number(item.lng.toFixed(6))}
  setQuery(item.name)
  setResults([])
  setPairError(false)
  latest.current.onChange({position:pos,formattedAddress:item.full.slice(0,300),positionSource:'selected'})
 }

 async function choose(position:Coordinate,synthetic:boolean){
  if(disabled||!isCoordinate(position))return
  const version=++lookup.current
  props.onChange({position,positionSource:synthetic?'synthetic':'selected',formattedAddress:value.formattedAddress||''})
  setPairError(false)
  if(synthetic)return
  setResolving(true)
  try{
   const res=await fetch('https://nominatim.openstreetmap.org/reverse?'+new URLSearchParams({lat:String(position.lat),lon:String(position.lng),format:'json','accept-language':'ar,en'}))
   const data=await res.json() as {display_name?:string}
   if(version===lookup.current&&!latest.current.disabled&&data.display_name){
    latest.current.onChange({formattedAddress:data.display_name.slice(0,300)})
   }
  }catch{
   // Manual address entry stays available
  }finally{if(version===lookup.current)setResolving(false)}
 }

 function applyPair(text:string){
  const direct=parseCoordinatePair(text)
  const fromUrl=/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)|[?&](?:q|ll)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(text)
  const point=direct??(fromUrl?{lat:Number(fromUrl[1]??fromUrl[3]),lng:Number(fromUrl[2]??fromUrl[4])}:undefined)
  const valid=point&&isCoordinate(point)?point:undefined
  setPairError(!valid)
  if(valid){setPaste('');void choose(valid,false)}
 }

 return <section className="restaurant-location stack" aria-label={t('Restaurant location','موقع المطعم')}>
  <div className="osm-search-wrap stack restaurant-search">
   <label>{t('Search place, street, or city (live suggestions)','ابحث عن مكان أو شارع أو مدينة (اقتراحات فورية)')}
    <input disabled={disabled} value={query} placeholder={t('Type e.g. Desouk, Nasr City, Tahrir St…','اكتب مثلاً: دسوق، شارع الجيش، كفر الشيخ، مدينة نصر…')} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&results[0]){e.preventDefault();selectResult(results[0])}}}/>
   </label>
   {searching&&<span className="small muted">{t('Searching…','جاري البحث عن اقتراحات…')}</span>}
   {results.length>0&&<div className="osm-suggest-list">
    {results.map((item,i)=><button key={i} type="button" className="osm-suggest-item" onClick={()=>selectResult(item)}>
     <strong>{item.name}</strong>
     {item.sub&&<span>{item.sub}</span>}
    </button>)}
   </div>}
  </div>
  <TrackingMap markers={noMarkers} picker={{point:value.position,onPick:(point,synthetic)=>void choose(point,synthetic)}} label={t('Restaurant location picker','محدد موقع المطعم')} simulationLabel="Map"/>
  <div className="coordinate-paste">
   <label>{t('Or paste coordinates / Google Maps link','أو الصق الإحداثيات أو لينك جوجل مابس')}
    <input dir="ltr" disabled={disabled} value={paste} placeholder="31.1325, 30.6467" aria-invalid={pairError} onChange={e=>{setPaste(e.target.value);setPairError(false)}} onPaste={e=>{
     const text=e.clipboardData.getData('text')
     if(parseCoordinatePair(text)||/@-?\d/.test(text)){e.preventDefault();applyPair(text)}
    }} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();applyPair(paste)}}}/>
   </label>
   <button type="button" className="btn" disabled={disabled||!paste.trim()} onClick={()=>applyPair(paste)}>{t('Use location','استخدم الموقع')}</button>
  </div>
  {pairError&&<p className="error" role="alert">{t('Paste latitude, longitude or a Google Maps link with coordinates.','الصق خط العرض والطول (مثال: 31.1325, 30.6467) أو لينك جوجل مابس.')}</p>}
  <div className="picked-coordinates" aria-live="polite">
   <div><span className="small muted">{t('Latitude','خط العرض')}</span><output dir="ltr">{value.position?.lat.toFixed(6)??'—'}</output></div>
   <div><span className="small muted">{t('Longitude','خط الطول')}</span><output dir="ltr">{value.position?.lng.toFixed(6)??'—'}</output></div>
  </div>
  <label>{t('Formatted address','العنوان المنسق')}<input required maxLength={300} dir="auto" disabled={disabled} value={value.formattedAddress??''} placeholder={resolving?t('Looking up address…','جارٍ تحديد العنوان…'):t('Enter address or click on the map','أدخل العنوان أو اضغط على الخريطة')} onChange={e=>{lookup.current++;setResolving(false);props.onChange({formattedAddress:e.target.value})}}/></label>
 </section>
}
