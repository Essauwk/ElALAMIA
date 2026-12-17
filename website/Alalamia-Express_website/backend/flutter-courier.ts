import type {IncomingMessage,ServerResponse} from 'node:http'
import {randomUUID} from 'node:crypto'
import {WebSocket,WebSocketServer} from 'ws'
import {advance,endOrder,evaluateDispatch,respond,tick} from './dispatch.ts'
import {collectCash,pickRule,updateFinancialRequest} from './finance.ts'
import {emptyMobileAuth,findSession,issueSession,validPassword,type MobileAuth} from './mobile-auth.ts'
import {refreshTracking} from './tracking.ts'
import {demoLocation} from './geography.ts'
import {emptyFinance,type FinancialRequest} from '../shared/finance.ts'
import {distance,insideZone,isCoordinate,onShift,online} from '../shared/geo.ts'
import {finished,walletDetails,type Coordinate,type Order,type Rider,type State} from '../shared/model.ts'
import {parseCoordinatePair} from '../shared/coordinate-paste.ts'

export type DevOptions={enforceZone?:boolean;enforceGeofence?:boolean}
export type FlutterStore=State & {
 codes:Record<string,string>
 mobileAuth?:MobileAuth
 devOptions?:DevOptions
 securityAudit?:{actor:string;action:string;reference:string;at:number}[]
}

export interface FlutterBridgeDeps {
 getState:()=>FlutterStore
 save:(next:FlutterStore)=>Promise<void>
 publish:()=>void
 simulator:boolean
 demoFinance:boolean
 getDeliveryContact:(restaurantId:string,receiptId:string,orderId:string)=>{name?:string|null;phone?:string|null;address?:string|null;coordinates?:string|null}|null|undefined
}

const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',dateStyle:'short'})

export function getDevOptions(state:FlutterStore):{enforceZone:boolean;enforceGeofence:boolean}{
 if(process.env.NODE_ENV==='production')return {enforceZone:true,enforceGeofence:true}
 return {
  enforceZone:state.devOptions?.enforceZone??(process.env.ALALAMIA_RELAX_DEV_ZONE!=='1'),
  enforceGeofence:state.devOptions?.enforceGeofence??false
 }
}

function findRiderByLogin(state:FlutterStore,username:string):Rider|undefined{
 const q=username.trim().toLowerCase()
 if(!q)return undefined
 return state.riders.find(r=>
  (r.username&&r.username.toLowerCase()===q)||
  r.id.toLowerCase()===q||
  r.name.toLowerCase()===q||
  r.name.toLowerCase().split(/\s+/)[0]===q||
  r.name.toLowerCase().replace(/\s+/g,'_')===q
 )
}

function shortCode(orderId:string){
 const clean=orderId.replace(/[^A-Za-z0-9]/g,'')
 return clean.slice(-4).toUpperCase()
}

function mapOrder(state:FlutterStore,order:Order,deps:FlutterBridgeDeps,includeCustomer:boolean){
 const rest=state.restaurants.find(r=>r.id===order.restaurantId)
 let contact:{name?:string|null;phone?:string|null;address?:string|null;coordinates?:string|null}|undefined
 if(includeCustomer){
  try{contact=deps.getDeliveryContact(order.restaurantId,order.receiptId,order.id)??undefined}catch{contact=undefined}
 }
 const details=order.details
 const destCoord=details?.customerLocation??(contact?.coordinates?parseCoordinatePair(contact.coordinates):undefined)
 const codMinor=order.finance?.codMinor??0
 const feeMinor=(order.finance?.rule.feeMinor??2500)+(order.finance?.distanceFeeMinor??0)
 let status:string=order.status
 if(order.status==='assigned')status=order.arrivedRestaurantAt?'arrived_restaurant':'accepted'
 else if(order.status==='cancelled')status='failed'

 const extraMins=rest?.extraDeliveryMinutes??0
 const expectedMinutes=order.estimatedMinutes
  ??(rest&&destCoord?Math.max(4,Math.round(((distance(rest.position,destCoord)*1.25)/1000/25)*60))+extraMins
  :(order.estimate&&order.estimate>=180000?Math.round(order.estimate/60000):15+extraMins))
 const delayMinutes=order.actual!==undefined&&order.estimate!==undefined
  ?Number(((order.actual-order.estimate)/60000).toFixed(1))
  :null

 const parsedItems=details?.itemsText
  ?details.itemsText.split(/\r?\n|\+/).map(s=>s.trim()).filter(Boolean).map(name=>({name,qty:1,price:0}))
  :[{name:'طلب توصيل #' + shortCode(order.id),qty:1,price:codMinor>0?codMinor/100:feeMinor/100}]

 return {
  id:order.id,
  code:order.pickupCode??shortCode(order.id),
  pickup_verified:Boolean(order.pickupVerifiedAt),
  status,
  restaurant:rest?{
   id:rest.id,
   name:rest.name,
   address:rest.formattedAddress,
   phone:rest.phone??'',
   lat:rest.position.lat,
   lng:rest.position.lng
  }:{id:order.restaurantId,name:order.restaurantId,address:'',phone:'',lat:30.0444,lng:31.2357},
  customer_name:includeCustomer?(details?.customerName??contact?.name??'عميل العالمية'):undefined,
  customer_phone:includeCustomer?(details?.customerPhone??contact?.phone??''):undefined,
  customer_address:includeCustomer?(details?.customerAddress??contact?.address??'عنوان التوصيل'):(details?.customerAddress??contact?.address??''),
  customer_lat:destCoord?.lat??null,
  customer_lng:destCoord?.lng??null,
  maps_link:includeCustomer?(details?.mapsLink??null):null,
  items:parsedItems,
  subtotal:codMinor>0?Math.max(0,(codMinor-feeMinor)/100):0,
  delivery_fee:feeMinor/100,
  total:codMinor/100,
  payment:codMinor>0?'cash':'paid',
  notes:order.endReason??'',
  created_at:order.created,
  accepted_at:order.acceptedAt??null,
  arrived_at:order.arrivedRestaurantAt??null,
  picked_up_at:order.pickedUp??null,
  delivered_at:order.delivered??order.endedAt??null,
  expected_minutes:expectedMinutes,
  delay_minutes:delayMinutes,
  planned_km:order.distanceKm??null,
  actual_km:order.actualDistanceKm??0,
  out_of_zone_delivery:Boolean(order.outOfZoneDelivery),
  fail_reason:order.endReason??null
 }
}

function buildOfferView(state:FlutterStore,rider:Rider,order:Order,deps:FlutterBridgeDeps,now:number){
 const rest=state.restaurants.find(r=>r.id===order.restaurantId)
 const mapped=mapOrder(state,order,deps,false)
 const pickupKm=rider.location&&rest?Number((distance(rider.location,rest.position)/1000).toFixed(2)):null
 let deliverKm:number|null=null
 try{
  const contact=deps.getDeliveryContact(order.restaurantId,order.receiptId,order.id)
  const dest=contact?.coordinates?parseCoordinatePair(contact.coordinates):undefined
  if(dest&&rest)deliverKm=Number((distance(rest.position,dest)/1000).toFixed(2))
 }catch{/* ignore */}
 return {
  id:order.offer?.id??order.id,
  expires_at:order.offer?.expires??now+30_000,
  server_now:now,
  pickup_km:pickupKm,
  deliver_km:deliverKm??2.5,
  order:mapped
 }
}

export function buildCourierState(state:FlutterStore,riderId:string,deps:FlutterBridgeDeps,now=Date.now()){
 const rider=state.riders.find(r=>r.id===riderId)
 if(!rider)return undefined
 const zone=state.zones.find(z=>z.id===rider.zone)
 const details=walletDetails(state,riderId)
 const pendingReq=(state.finance?.requests??[])
  .filter(r=>r.partyId===riderId&&r.kind==='remittance'&&(r.status==='pending'||r.status==='approved'))
  .at(-1)
 const assigned=state.orders.filter(o=>o.riderId===riderId)
 const active=assigned.find(o=>!finished(o))
 const offerOrder=state.orders.find(o=>o.status==='offered'&&o.offer?.riderId===riderId&&o.offer.expires>now)
 const todayKey=dayFmt.format(now)
 const deliveredToday=assigned.filter(o=>o.status==='delivered'&&o.delivered!==undefined&&dayFmt.format(o.delivered)===todayKey)
 const feesToday=deliveredToday.reduce((sum,o)=>sum+(o.finance?.rule.riderMinor??1500),0)/100
 const kmToday=Number(deliveredToday.reduce((sum,o)=>sum+(o.actualDistanceKm||o.distanceKm||0),0).toFixed(2))
 const offerEvents=state.orders.flatMap(o=>o.events.filter(e=>e.riderId===riderId))
 const acceptedCount=offerEvents.filter(e=>e.kind==='accepted').length
 const isOnline=onShift(state,riderId)&&rider.connected===true&&rider.gpsEnabled!==false
 const inZone=rider.location?.source==='gps'?insideZone(rider,zone):false
 const opts=getDevOptions(state)

 return {
  courier:{
   id:rider.id,
   name:rider.name,
   username:rider.username??rider.id,
   phone:rider.phone??'',
   vehicle:'موتوسيكل',
   zone_name:zone?.name??rider.zone,
   online:isOnline,
   in_zone:inZone
  },
  wallet:{
   due:details.liabilityMinor/100,
   earnings:details.earningsMinor/100,
   remaining:details.remainingMinor/100,
   limit:rider.debtLimit,
   blocked:details.remainingMinor===0,
   pending_settlement:pendingReq?{
    id:pendingReq.id,
    amount:pendingReq.minor/100,
    status:pendingReq.status,
    created_at:pendingReq.created
   }:null,
   unsettled_orders:details.cashMinor>0?1:0
  },
  active_order:active?mapOrder(state,active,deps,active.status==='picked_up'):null,
  offer:offerOrder?buildOfferView(state,rider,offerOrder,deps,now):null,
  zone:zone?zone.polygon.map(p=>[p.lat,p.lng]):[],
  settings:{
   enforce_zone:opts.enforceZone,
   enforce_geofence:opts.enforceGeofence
  },
  stats:{
   delivered_today:deliveredToday.length,
   fees_today:feesToday,
   km_today:kmToday,
   acceptance_rate:offerEvents.length?Math.round((acceptedCount/offerEvents.length)*100):100
  },
  server_now:now
 }
}

function corsHeaders(res:ServerResponse){
 res.setHeader('Access-Control-Allow-Origin','*')
 res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization')
 res.setHeader('Access-Control-Allow-Methods','GET, POST, PUT, DELETE, OPTIONS')
}

async function readJson(req:IncomingMessage):Promise<Record<string,unknown>>{
 const chunks:Buffer[]=[]
 let size=0
 for await(const chunk of req){
  size+=chunk.length
  if(size>5_000_000)throw Error('Request too large')
  chunks.push(chunk)
 }
 if(!chunks.length)return {}
 const parsed=JSON.parse(Buffer.concat(chunks).toString()) as unknown
 return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed as Record<string,unknown>:{}
}

function sendJson(res:ServerResponse,status:number,data:unknown){
 corsHeaders(res)
 res.setHeader('Content-Type','application/json')
 res.setHeader('Cache-Control','no-store')
 res.writeHead(status)
 res.end(JSON.stringify(data))
}

export function attachFlutterWebSocket(deps:FlutterBridgeDeps){
 const wss=new WebSocketServer({noServer:true,maxPayload:4096})
 const clients=new Map<string,Set<WebSocket>>()
 const lastSent=new Map<WebSocket,string>()

 function handleUpgrade(req:IncomingMessage,socket:import('node:stream').Duplex,head:Buffer):boolean{
  const url=new URL(req.url??'/','http://localhost')
  if(url.pathname!=='/ws')return false
  const token=url.searchParams.get('token')??''
  const state=deps.getState()
  const session=findSession(state.mobileAuth,token,Date.now())
  const rider=session?state.riders.find(r=>r.id===session.riderId&&r.active):undefined
  if(!rider){
   socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
   return true
  }
  wss.handleUpgrade(req,socket,head,ws=>{
   const id=rider.id
   if(!clients.has(id))clients.set(id,new Set())
   clients.get(id)!.add(ws)
   ws.on('close',()=>{
    clients.get(id)?.delete(ws)
    lastSent.delete(ws)
   })
   ws.on('error',()=>ws.terminate())
   ws.on('message',()=>{
    // Keep heartbeat and location timestamp fresh while courier is online and connected
    const cur=deps.getState()
    const r=cur.riders.find(x=>x.id===id)
    if(r&&onShift(cur,id)&&r.connected){
     const now=Date.now()
     r.heartbeat=now
     if(r.location)r.location.timestamp=now
    }
   })
   const snapshot=buildCourierState(deps.getState(),id,deps,Date.now())
   if(snapshot?.offer){
    ws.send(JSON.stringify({type:'offer',offer:snapshot.offer}))
   }
  })
  return true
 }

 function notifyAll(){
  const state=deps.getState()
  const now=Date.now()
  for(const [riderId,set] of clients){
   const snapshot=buildCourierState(state,riderId,deps,now)
   const fingerprint=JSON.stringify({
    offer:snapshot?.offer?.id??null,
    active:snapshot?.active_order?.id??null,
    activeStatus:snapshot?.active_order?.status??null,
    pickupVerified:snapshot?.active_order?.pickup_verified??false,
    due:snapshot?.wallet?.due??0,
    limit:snapshot?.wallet?.limit??0,
    pending:snapshot?.wallet?.pending_settlement?.id??null,
    online:snapshot?.courier?.online??false
   })
   for(const ws of set){
    if(ws.readyState!==WebSocket.OPEN)continue
    if(lastSent.get(ws)!==fingerprint){
     lastSent.set(ws,fingerprint)
     ws.send(JSON.stringify({type:snapshot?.offer?'offer':'state_update'}))
    }
   }
  }
 }

 function close(){
  for(const set of clients.values())for(const ws of set)ws.terminate()
  clients.clear()
  wss.close()
 }

 return {handleUpgrade,notifyAll,close}
}

export async function handleFlutterRequest(req:IncomingMessage,res:ServerResponse,deps:FlutterBridgeDeps):Promise<boolean>{
 const url=new URL(req.url??'/','http://localhost')
 const pathname=url.pathname
 const isFlutterPath=
  pathname==='/health'||
  pathname==='/auth/login'||
  pathname.startsWith('/courier/')||
  pathname.startsWith('/orders/')||
  pathname.startsWith('/dev/')

 if(!isFlutterPath)return false

 if(req.method==='OPTIONS'){
  corsHeaders(res)
  res.writeHead(204)
  res.end()
  return true
 }

 const method=req.method??'GET'

 try{
  if(pathname==='/health'&&method==='GET'){
   sendJson(res,200,{ok:true,time:Date.now(),unified:true})
   return true
  }

  if(pathname==='/auth/login'&&method==='POST'){
   const body=await readJson(req)
   const username=String(body.username??'').trim()
   const password=String(body.password??'')
   const state=deps.getState()
   const rider=findRiderByLogin(state,username)
   if(!rider){
    sendJson(res,401,{error:'اسم المستخدم أو كلمة المرور غير صحيحة'})
    return true
   }
   if(!rider.active){
    sendJson(res,403,{error:'الحساب موقوف، تواصل مع الإدارة'})
    return true
   }
   const cred=state.mobileAuth?.credentials.find(c=>c.riderId===rider.id)
   let ok=false
   if(cred?.password){
    ok=await validPassword(password,cred.password)
   }else if(deps.simulator&&password==='123456'){
    ok=true
   }
   if(!ok){
    sendJson(res,401,{error:'اسم المستخدم أو كلمة المرور غير صحيحة'})
    return true
   }
   const next=structuredClone(deps.getState())
   const auth=next.mobileAuth??=emptyMobileAuth()
   const now=Date.now()
   const session=issueSession(auth,rider.id,'flutter-app',now)
   // Extend access token lifetime to 30 days for Flutter app convenience
   const stored=auth.sessions.find(s=>s.riderId===rider.id&&s.deviceId==='flutter-app')
   if(stored)stored.expiresAt=now+30*86400_000
   ;(next.securityAudit??=[]).push({actor:rider.id,action:'flutter-login',reference:'flutter-app',at:now})
   await deps.save(next)
   sendJson(res,200,{token:session.accessToken,rider_id:rider.id,name:rider.name})
   return true
  }

  // Dev routes (non-production only)
  if(pathname.startsWith('/dev/')){
   if(!deps.simulator){
    sendJson(res,404,{error:'غير متاح في وضع الإنتاج'})
    return true
   }
   const body=method==='POST'?await readJson(req):{}
   const now=Date.now()

   if(pathname==='/dev/settings'&&method==='POST'){
    const next=structuredClone(deps.getState())
    next.devOptions=next.devOptions??{}
    if('enforce_zone' in body)next.devOptions.enforceZone=Boolean(body.enforce_zone)
    if('enforce_geofence' in body)next.devOptions.enforceGeofence=Boolean(body.enforce_geofence)
    tick(next,now)
    await deps.save(next)
    deps.publish()
    sendJson(res,200,{ok:true})
    return true
   }

   if(pathname==='/dev/set-limit'&&method==='POST'){
    const next=structuredClone(deps.getState())
    const rider=next.riders.find(r=>r.id===String(body.courier_id??''))
    const limit=Number(body.limit)
    if(!rider||!Number.isFinite(limit)||limit<=0){
     sendJson(res,400,{error:'بيانات غير صالحة'})
     return true
    }
    rider.debtLimit=limit
    tick(next,now)
    await deps.save(next)
    deps.publish()
    sendJson(res,200,{ok:true})
    return true
   }

   if(pathname==='/dev/confirm-settlement'&&method==='POST'){
    const next=structuredClone(deps.getState())
    const riderId=String(body.courier_id??'')
    const reqItem=(next.finance?.requests??[]).find(r=>r.partyId===riderId&&r.kind==='remittance'&&(r.status==='pending'||r.status==='approved'))
    if(!reqItem){
     sendJson(res,404,{error:'مفيش طلب تسوية معلق'})
     return true
    }
    if(reqItem.status==='pending')updateFinancialRequest(next,reqItem,'approve',now)
    updateFinancialRequest(next,reqItem,'post',now)
    tick(next,now)
    await deps.save(next)
    deps.publish()
    sendJson(res,200,{ok:true})
    return true
   }

   if(pathname==='/dev/simulate-order'&&method==='POST'){
    const next=structuredClone(deps.getState())
    const rest=next.restaurants[0]
    if(!rest){
     sendJson(res,400,{error:'لا يوجد مطاعم مسجلة'})
     return true
    }
    const rule=pickRule(next,rest.id,now,true)!
    const isPaid=body.payment==='paid'
    const codMinor=isPaid?0:18500
    const order:Order={
     id:'ORD-'+randomUUID(),
     restaurantId:rest.id,
     receiptId:'DEV-'+randomUUID(),
     created:now,
     status:'queued',
     events:[],
     finance:{rule,codMinor}
    }
    next.orders.push(order)
    tick(next,now)
    await deps.save(next)
    deps.publish()
    const created=next.orders.find(o=>o.id===order.id)!
    sendJson(res,200,{order_id:created.id,status:created.status})
    return true
   }

   sendJson(res,404,{error:'غير موجود'})
   return true
  }

  // Authenticated courier routes
  const token=String(req.headers.authorization??'').replace(/^Bearer /,'')
  const state=deps.getState()
  const session=findSession(state.mobileAuth,token,Date.now())
  const rider=session?state.riders.find(r=>r.id===session.riderId&&r.active):undefined
  if(!rider){
   sendJson(res,401,{error:'انتهت الجلسة، سجل دخول مرة تانية'})
   return true
  }
  const riderId=rider.id

  if(pathname==='/courier/state'&&method==='GET'){
   sendJson(res,200,buildCourierState(state,riderId,deps,Date.now()))
   return true
  }

  if(pathname==='/courier/status'&&method==='POST'){
   const body=await readJson(req)
   const goOnline=Boolean(body.online)
   const next=structuredClone(deps.getState())
   const r=next.riders.find(x=>x.id===riderId)!
   const now=Date.now()

   if(goOnline){
    if(walletDetails(next,riderId).remainingMinor===0){
     sendJson(res,409,{error:'لازم تعمل تسوية العهدة قبل ما تستقبل أوردرات'})
     return true
    }
    if(!onShift(next,riderId)){
     next.shifts.push({id:randomUUID(),riderId,start:now})
    }
    r.available=!next.orders.some(o=>o.riderId===riderId&&!finished(o))
    r.connected=true
    r.gpsEnabled=true
    r.heartbeat=now
    // Only refresh timestamp if rider already has a real GPS fix (never fake a seeded Cairo coordinate!)
    if(r.location&&r.location.source==='gps'){
     r.location.timestamp=now
    }else if(r.location&&r.location.source==='simulation'){
     // Clear stale synthetic seed timestamp so dispatch waits for real phone GPS
     r.location.timestamp=0
    }
   }else{
    if(next.orders.some(o=>o.riderId===riderId&&!finished(o))){
     sendJson(res,409,{error:'خلّص الأوردر اللي معاك الأول قبل ما تقفل الشيفت'})
     return true
    }
    const open=next.shifts.find(s=>s.riderId===riderId&&s.end===undefined)
    if(open)open.end=now
    r.available=false
    r.connected=false
   }
   refreshTracking(next,now)
   tick(next,now)
   await deps.save(next)
   deps.publish()
   sendJson(res,200,buildCourierState(deps.getState(),riderId,deps,now))
   return true
  }

  if(pathname==='/courier/location'&&method==='POST'){
   const body=await readJson(req)
   const lat=Number(body.lat),lng=Number(body.lng)
   if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180){
    sendJson(res,400,{error:'موقع غير صالح'})
    return true
   }
   const next=structuredClone(deps.getState())
   const r=next.riders.find(x=>x.id===riderId)!
   const now=Date.now()
   if(body.mocked===true){
    r.gpsEnabled=false
    ;(next.securityAudit??=[]).push({actor:riderId,action:'mock-gps-detected',reference:`${lat.toFixed(5)},${lng.toFixed(5)}`,at:now})
    refreshTracking(next,now)
    await deps.save(next)
    deps.publish()
    sendJson(res,403,{error:'تم اكتشاف موقع مزيف (Fake GPS) — اقفل تطبيق تغيير الموقع وحاول تاني',code:'MOCK_LOCATION'})
    return true
   }
   const accuracy=typeof body.accuracy==='number'&&Number.isFinite(body.accuracy)?Math.min(200,Math.max(0,body.accuracy)):15
   const prevLoc=r.location
   // Detect impossible GPS teleportation (> 1000m jump at > 220 km/h within 2-60 seconds)
   if(prevLoc&&prevLoc.source==='gps'&&r.gpsEnabled!==false){
    const dtSec=(now-prevLoc.timestamp)/1000
    if(dtSec>=2&&dtSec<=60){
     const jumpMeters=distance(prevLoc,{lat,lng})
     const speedKmh=(jumpMeters/1000)/(dtSec/3600)
     if(jumpMeters>1000&&speedKmh>220){
      r.gpsEnabled=false
      ;(next.securityAudit??=[]).push({actor:riderId,action:'gps-teleport-detected',reference:`${Math.round(jumpMeters)}m/${Math.round(dtSec)}s`,at:now})
      refreshTracking(next,now)
      await deps.save(next)
      deps.publish()
      sendJson(res,403,{error:'تم اكتشاف قفزة موقع غير طبيعية (Fake GPS) — اقفل تطبيق تغيير الموقع وجرب تاني',code:'TELEPORT_DETECTED'})
      return true
     }
    }
   }
   r.location={lat,lng,accuracy,heading:0,speed:0,timestamp:now,source:'gps'}
   // Accumulate live actual km driven on active order (filter jitter <10m and teleport spikes >2000m)
   const activeOrd=next.orders.find(o=>o.riderId===riderId&&(o.status==='assigned'||o.status==='picked_up'))
   if(activeOrd&&prevLoc){
    const step=distance(prevLoc,r.location)
    if(step>=10&&step<=2000){
     activeOrd.actualDistanceKm=Number(((activeOrd.actualDistanceKm??0)+step/1000).toFixed(2))
    }
   }
   r.heartbeat=now
   r.connected=true
   r.gpsEnabled=true
   refreshTracking(next,now)
   tick(next,now)
   await deps.save(next)
   deps.publish()
   const zone=next.zones.find(z=>z.id===r.zone)
   sendJson(res,200,{ok:true,in_zone:insideZone(r,zone)})
   return true
  }

  if(pathname==='/courier/location-event'&&method==='POST'){
   const body=await readJson(req)
   if(body.mocked===true){
    sendJson(res,403,{error:'لا يمكن تنفيذ العملية مع تشغيل Fake GPS — اقفل تطبيق تغيير الموقع أولاً',code:'MOCK_LOCATION'})
    return true
   }
   const next=structuredClone(deps.getState())
   const r=next.riders.find(x=>x.id===riderId)!
   const now=Date.now()
   if(body.issue==='serviceOff'||body.issue==='denied'||body.issue==='deniedForever'||body.issue==='mock'){
    r.gpsEnabled=false
   }
   ;(next.securityAudit??=[]).push({actor:riderId,action:'location-event',reference:String(body.issue??'unknown'),at:now})
   refreshTracking(next,now)
   await deps.save(next)
   deps.publish()
   sendJson(res,200,{ok:true})
   return true
  }

  if(pathname==='/courier/history'&&method==='GET'){
   const rows=state.orders
    .filter(o=>o.riderId===riderId&&finished(o))
    .sort((a,b)=>(b.delivered??b.endedAt??b.created)-(a.delivered??a.endedAt??a.created))
    .slice(0,100)
    .map(o=>mapOrder(state,o,deps,false))
   sendJson(res,200,rows)
   return true
  }

  if(pathname==='/courier/settlements'&&method==='GET'){
   const rows=(state.finance?.requests??[])
    .filter(r=>r.partyId===riderId&&r.kind==='remittance')
    .sort((a,b)=>b.created-a.created)
    .slice(0,50)
    .map(r=>({id:r.id,amount:r.minor/100,status:r.status,created_at:r.created,confirmed_at:r.status==='posted'?r.updated:null}))
   sendJson(res,200,rows)
   return true
  }

  if(pathname==='/courier/settlements'&&method==='POST'){
   const next=structuredClone(deps.getState())
   const finance=next.finance??=emptyFinance()
   const existing=finance.requests.find(r=>r.partyId===riderId&&r.kind==='remittance'&&(r.status==='pending'||r.status==='approved'))
   if(existing){
    sendJson(res,409,{error:'عندك طلب تسوية معلق بانتظار تأكيد الإدارة'})
    return true
   }
   const details=walletDetails(next,riderId)
   if(details.cashMinor<=0){
    sendJson(res,400,{error:'مفيش مبلغ للتسوية'})
    return true
   }
   const now=Date.now()
   const request:FinancialRequest={
    id:'REM-'+randomUUID().slice(0,8).toUpperCase(),
    kind:'remittance',
    minor:details.cashMinor,
    reference:'APP-'+riderId,
    reason:'طلب تسوية عهدة من تطبيق المندوب',
    partyId:riderId,
    created:now,
    updated:now,
    status:'pending'
   }
   finance.requests.push(request)
   ;(next.securityAudit??=[]).push({actor:riderId,action:'settlement-requested',reference:request.id,at:now})
   await deps.save(next)
   deps.publish()
   sendJson(res,200,buildCourierState(deps.getState(),riderId,deps,now))
   return true
  }

  // Order lifecycle routes: /orders/:id/:action
  const orderMatch=/^\/orders\/([^/]+)\/(accept|reject|arrived|picked-up|delivered|failed)$/.exec(pathname)
  if(orderMatch&&method==='POST'){
   const orderId=decodeURIComponent(orderMatch[1])
   const action=orderMatch[2]
   const body=await readJson(req)
   if(body.mocked===true){
    sendJson(res,403,{error:'لا يمكن تنفيذ العملية مع تشغيل Fake GPS — اقفل تطبيق تغيير الموقع أولاً',code:'MOCK_LOCATION'})
    return true
   }
   const next=structuredClone(deps.getState())
   const now=Date.now()
   const r=next.riders.find(x=>x.id===riderId)!
   const opts=getDevOptions(next)

   // Keep location/heartbeat fresh if coordinates were sent with the action
   if(typeof body.lat==='number'&&typeof body.lng==='number'&&isCoordinate({lat:body.lat,lng:body.lng})){
    r.location={lat:body.lat,lng:body.lng,accuracy:15,heading:0,speed:0,timestamp:now,source:'gps'}
   }else if(r.location&&r.location.source==='gps'){
    r.location.timestamp=now
   }
   r.heartbeat=now
   r.connected=true
   r.gpsEnabled=true

   const order=next.orders.find(o=>o.id===orderId)
   if(!order){
    sendJson(res,404,{error:'الأوردر مش موجود'})
    return true
   }

   if(action==='reject'){
    try{
     respond(next,order,riderId,false,now)
    }catch(e){
     sendJson(res,409,{error:'انتهى وقت العرض بالفعل'})
     return true
    }
   }else if(action==='accept'){
    try{
     respond(next,order,riderId,true,now)
    }catch(e){
     const diag=evaluateDispatch(next,order,now).riders.find(x=>x.id===riderId)
     const reason=diag?.reasons[0]
     const arReason:Record<string,string>={
      outside_zone:'أنت خارج حدود المنطقة المخصصة لك (الزون)، ادخل جوه الزون أولاً',
      wrong_zone:'المطعم ده في منطقة تانية غير منطقتك',
      debt_limit:'وصلت للحد الأقصى للعهدة، لازم تعمل تسوية الأول',
      off_shift:'لازم تكون أونلاين وفي شيفت شغال',
      offline:'مفيش اتصال حديث بالسيرفر، جرّب تاني',
      gps_disabled:'لازم تشغّل الـ GPS على الموبايل',
      gps_missing:'جاري تحديد موقعك بالـ GPS، انتظر لحظة وحاول تاني',
      gps_stale:'إشارة الـ GPS قديمة، تأكد إن الموقع شغال',
      busy:'معاك أوردر شغال بالفعل',
      inactive:'حسابك موقوف، تواصل مع الإدارة',
      unavailable:'حسابك غير متاح حالياً لاستقبال أوردرات',
      previous_timeout:'انتهت مهلة عرض سابق لهذا الأوردر، اقفل الأونلاين وافتحه تاني'
     }
     const rawMsg=(e as Error).message
     const msg=rawMsg==='Offer is no longer active'
      ?'انتهى وقت العرض أو الأوردر اتاخد بالفعل'
      :(reason&&arReason[reason])??'تعذر قبول الأوردر حالياً، تأكد إنك أونلاين وجوه الزون'
     sendJson(res,409,{error:msg})
     return true
    }
   }else{
    if(order.riderId!==riderId){
     sendJson(res,404,{error:'الأوردر مش مخصص ليك'})
     return true
    }
    const rest=next.restaurants.find(x=>x.id===order.restaurantId)
    if(action==='arrived'){
     if(order.status!=='assigned'){
      sendJson(res,409,{error:'الحالة الحالية لا تسمح بهذه الخطوة'})
      return true
     }
     const pickupRadius=next.opsSettings?.pickupGeofenceMeters??250
     const enforcePickup=next.opsSettings?.enforcePickupGeofence??opts.enforceGeofence
     if(enforcePickup&&rest?.position&&(!r.location||distance(r.location,rest.position)>pickupRadius)){
      const curDist=r.location?Math.round(distance(r.location,rest.position)):null
      sendJson(res,422,{error:`لازم تكون قريب من المطعم (${pickupRadius} متر) علشان تسجل الوصول${curDist!==null?` (المسافة الحالية: ${curDist} متر)`:''}`})
      return true
     }
     order.arrivedRestaurantAt=now
    }else if(action==='picked-up'){
     if(order.status!=='assigned'){
      sendJson(res,409,{error:'الحالة الحالية لا تسمح بهذه الخطوة'})
      return true
     }
     if(!order.pickupVerifiedAt){
      const expected=order.pickupCode??shortCode(order.id)
      sendJson(res,409,{error:`لازم المطعم يدخّل كود الاستلام (${expected}) عنده الأول لتأكيد الأمان`})
      return true
     }
     const pickupRadius=next.opsSettings?.pickupGeofenceMeters??300
     const enforcePickup=next.opsSettings?.enforcePickupGeofence??opts.enforceGeofence
     if(enforcePickup&&rest?.position&&(!r.location||distance(r.location,rest.position)>pickupRadius)){
      const curDist=r.location?Math.round(distance(r.location,rest.position)):null
      sendJson(res,422,{error:`لازم تكون جوه نطاق المطعم (${pickupRadius} متر) علشان تسجل الاستلام${curDist!==null?` (المسافة الحالية: ${curDist} متر)`:''}`})
      return true
     }
     if(!order.arrivedRestaurantAt)order.arrivedRestaurantAt=now
     if(r.location)order.pickupLocation={...r.location}
     advance(next,order,'pickup',now)
    }else if(action==='delivered'){
     if(order.status!=='picked_up'){
      sendJson(res,409,{error:'الحالة الحالية لا تسمح بهذه الخطوة'})
      return true
     }
     let dest:Coordinate|undefined=order.details?.customerLocation
     if(!dest){
      try{
       const c=deps.getDeliveryContact(order.restaurantId,order.receiptId,order.id)
       dest=c?.coordinates?parseCoordinatePair(c.coordinates):undefined
      }catch{dest=undefined}
     }
     const deliveryRadius=next.opsSettings?.deliveryGeofenceMeters??250
     const enforceDelivery=next.opsSettings?.enforceDeliveryGeofence??opts.enforceGeofence
     if(enforceDelivery&&dest){
      if(!r.location||distance(r.location,dest)>deliveryRadius){
       const curDist=r.location?Math.round(distance(r.location,dest)):null
       sendJson(res,422,{error:`لازم تكون قريب من العميل في نطاق ${deliveryRadius} متر علشان تسجل التسليم${curDist!==null?` (المسافة الحالية: ${curDist} متر)`:''}`})
       return true
      }
     }
     if(!order.arrivedCustomerAt)order.arrivedCustomerAt=now
     if(r.location)order.deliveryLocation={...r.location}
     if(order.distanceKm===undefined&&rest?.position){
      const targetPt=dest??r.location
      if(targetPt){
       // Road distance estimate (haversine * 1.25 road factor)
       order.distanceKm=Number(((distance(rest.position,targetPt)*1.25)/1000).toFixed(2))
      }
     }
     if(order.finance&&order.finance.codMinor>0&&order.finance.collectedAt===undefined){
      collectCash(next,order,now)
     }
     advance(next,order,'deliver',now)
    }else if(action==='failed'){
     if(order.status!=='picked_up'){
      sendJson(res,409,{error:'الحالة الحالية لا تسمح بهذه الخطوة'})
      return true
     }
     const reason=String(body.reason||'العميل لا يرد').slice(0,240)
     endOrder(next,order,'failed',reason,now)
    }
   }

   refreshTracking(next,now)
   tick(next,now)
   await deps.save(next)
   deps.publish()
   sendJson(res,200,buildCourierState(deps.getState(),riderId,deps,now))
   return true
  }

  sendJson(res,404,{error:'المسار غير موجود'})
  return true
 }catch(e){
  sendJson(res,400,{error:e instanceof Error?e.message:'حدث خطأ في الطلب'})
  return true
 }
}
