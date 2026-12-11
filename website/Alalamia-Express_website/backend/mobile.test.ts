import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn,type ChildProcess} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'
import {randomBytes} from 'node:crypto'
import {WebSocket} from 'ws'
import {seed} from './dispatch.ts'

test('mobile enrollment, rotated sessions, offer recovery and a charged return survive restart',{timeout:20_000},async()=>{
 const directory=mkdtempSync('.runtime/mobile-v1-')
 const state=seed(),rider=state.riders[0],restaurant=state.restaurants[0]
 const offeredAt=Date.now()
 state.orders.push({id:'mobile-return',receiptId:'synthetic',restaurantId:restaurant.id,created:offeredAt,status:'queued',events:[],
  finance:{codMinor:0,rule:{id:'test-rule',effectiveAt:0,feeMinor:0,riderMinor:0,returnMinor:900,synthetic:false}}})
 state.orders.push({id:'legacy-review',receiptId:'synthetic-legacy',restaurantId:restaurant.id,created:offeredAt-60_000,status:'delivered',events:[]})
 writeFileSync(directory+'/operations.json',JSON.stringify({...state,codes:{}}))
 const reservation=createServer()
 await new Promise<void>(resolve=>reservation.listen(0,'127.0.0.1',resolve))
 const port=(reservation.address() as {port:number}).port
 await new Promise<void>(resolve=>reservation.close(()=>resolve()))
 const secret=()=>randomBytes(32).toString('hex')
 const staff=secret(),worker=secret(),password=secret()
 let child:ChildProcess|undefined
 const origin='http://127.0.0.1:'+port
 async function start(){
  child=spawn(process.execPath,['backend/server.ts'],{stdio:['ignore','ignore','inherit'],env:{...process.env,NODE_ENV:'production',ALALAMIA_DATABASE_URL:'',ALALAMIA_MOBILE_TLS_HOST:'',ALALAMIA_GOOGLE_ROUTES_KEY:'',
   ALALAMIA_STAFF_TOKENS:JSON.stringify({[staff]:'owner'}),ALALAMIA_DATA_DIR:directory,ALALAMIA_BACKEND_PORT:String(port),ALALAMIA_PUSH_WORKER_KEY:worker}})
  for(let attempt=0;attempt<100;attempt++){
   try{if((await fetch(origin+'/api/health')).ok)return}catch{ /* Starting. */ }
   if(child.exitCode!==null)break
   await delay(50)
  }
  throw Error('Test API did not start')
 }
 async function stop(){
  if(!child||child.exitCode!==null||child.signalCode!==null)return
  const exit=once(child,'exit');child.kill();await exit
 }
 async function call(path:string,method:string,expected:number,token?:string,body?:object){
  const response=await fetch(origin+'/api/'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body&&JSON.stringify(body)})
  const value=await response.json()
  assert.equal(response.status,expected,JSON.stringify(value))
  return value
 }
 const base='v1/rider/'
 let stream:WebSocket|undefined
 try{
  await start()
  const staffEnrollment=await call('admin/staff-enrollment/test-finance','POST',201,staff,{role:'accountant'})
  const staffSession=await call('admin/auth/enroll','POST',200,undefined,{staffId:'test-finance',deviceId:'test-browser',enrollmentCode:staffEnrollment.enrollmentCode,password})
  assert.equal((await call('admin/staff-session','GET',200,staffSession.accessToken)).role,'accountant')
  await call('admin/staff-enrollment/unauthorized','POST',403,staffSession.accessToken,{role:'owner'})
  await call('admin/staff-enrollment/test-finance','POST',201,staff,{role:'accountant'})
  await call('admin/staff-session','GET',401,staffSession.accessToken)
  const {enrollmentCode}=await call('admin/rider-enrollment/'+rider.id,'POST',201,staff)
  const profile={riderId:rider.id,deviceId:'test-phone',password,enrollmentCode}
  const initial=await call(base+'auth/enroll','POST',200,undefined,profile)
  await call(base+'auth/enroll','POST',401,undefined,profile)
  const {accessToken,refreshToken}=await call(base+'auth/refresh','POST',200,undefined,{refreshToken:initial.refreshToken})
  await call('rider/tracking','GET',401,accessToken)
  await call(base+'auth/refresh','POST',401,undefined,{refreshToken:initial.refreshToken})
  await call(base+'sync','GET',401,initial.accessToken)
  await call(base+'device','PUT',200,accessToken,{platform:'android',pushToken:'synthetic-push'})
  await call(base+'shifts','POST',200,accessToken,{action:'start'})
  const publish=async()=>await call(base+'location','PUT',200,accessToken,{...restaurant.position,timestamp:Date.now(),accuracy:8,heading:0,speed:0})
  await publish()
  const {offers}=await call(base+'sync','GET',200,accessToken)
  assert.equal(offers[0].orderId,'mobile-return')
  await call(base+'heartbeat','POST',200,accessToken,{gpsEnabled:false})
  const presence=await call(base+'presence','POST',200,accessToken,{online:true})
  assert.equal(presence.rider.gpsEnabled,false)
  assert.equal(presence.online,false)
  await publish()
  stream=new WebSocket(origin.replace('http:','ws:')+'/api/'+base+'live',['alalamia.v1'],{headers:{Authorization:'Bearer '+accessToken}})
  const [frame]=await once(stream,'message')
  assert.equal(JSON.parse(String(frame)).data.offers[0].id,offers[0].id)
  await call('internal/mobile-offers','GET',401,accessToken)
  const jobs=await call('internal/mobile-offers','GET',200,worker)
  assert.equal(jobs[0].offerId,offers[0].id)
  await call('internal/mobile-offers/ack','POST',200,worker,{jobId:jobs[0].id})
  await call('internal/mobile-offers/ack','POST',200,worker,{jobId:jobs[0].id})
  stream.terminate()
  await stop();await start()
  stream=new WebSocket(origin.replace('http:','ws:')+'/api/'+base+'live',['alalamia.v1'],{headers:{Authorization:'Bearer '+accessToken}})
  const [reconnected]=await once(stream,'message')
  assert.equal(JSON.parse(String(reconnected)).data.offers[0].expires,offers[0].expires)
  assert.deepEqual(await call('internal/mobile-offers','GET',200,worker),[])
  assert.equal((await call(base+'sync','GET',200,accessToken)).offers[0].expires,offers[0].expires)
  await publish()
  const acceptUrl=origin+'/api/'+base+'offers/'+offers[0].id+'/accept'
  const acceptance=await Promise.all(Array.from({length:2},()=>fetch(acceptUrl,{method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},body:'{}'})))
  assert.deepEqual(acceptance.map(response=>response.status).sort(),[200,409])
  assert.equal((await call(base+'orders/mobile-return/route','GET',200,accessToken)).source,'straight-line')
  const path=base+'orders/mobile-return/'
  await call(path+'arrive-restaurant','POST',200,accessToken,{})
  await call(path+'pickup','POST',200,accessToken,{})
  const returning=await call(path+'fail','POST',200,accessToken,{reason:'Customer declined synthetic order'})
  assert.equal(returning.available,false)
  assert.ok(returning.delivery.returnTrip.requestedAt)
  await call(path+'delivery','POST',409,accessToken,{})
  const confirm=()=>fetch(origin+'/api/'+path+'confirm-return',{method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json','Idempotency-Key':'return-confirmation'},body:'{}'})
  assert.equal((await confirm()).status,200)
  assert.equal((await confirm()).status,200)
  const finance=await call('admin/finance','GET',200,staff)
  assert.ok(finance.reconciliation.includes('legacy-review'))
  const review={reference:'Synthetic external ledger',reason:'Verified in isolated test',disposition:'external-ledger-confirmed'}
  await call('admin/finance/reconcile/legacy-review','POST',200,staff,review)
  await call('admin/finance/reconcile/legacy-review','POST',200,staff,review)
  await call('admin/finance/reconcile/legacy-review','POST',409,staff,{...review,reason:'Different review'})
  const reviewed=await call('admin/finance','GET',200,staff)
  assert.equal(reviewed.historicalReviews.filter((row:{orderId:string})=>row.orderId==='legacy-review').length,1)
  assert.equal(reviewed.reconciliation.includes('legacy-review'),false)
  assert.deepEqual(reviewed.journal,finance.journal)
  assert.equal(finance.journal.filter((entry:{kind:string})=>entry.kind==='return-charge').length,1)
  assert.equal(finance.imbalanceMinor,0)
  const disconnected=once(stream,'close')
  await call(base+'auth/logout','POST',200,accessToken,{})
  assert.equal((await disconnected)[0],1008)
  await call(base+'auth/refresh','POST',401,undefined,{refreshToken})
  await call(base+'sync','GET',401,accessToken)
  await call('admin/audit','GET',401,accessToken)
  const events=await call('admin/audit','GET',200,staff)
  assert.equal(events.filter((event:{action:string})=>event.action==='rider:orders:confirm-return').length,1)
 }finally{stream?.terminate();await stop()}
})
