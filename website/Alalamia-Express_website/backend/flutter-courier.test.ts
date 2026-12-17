import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {WebSocket} from 'ws'

async function waitForHealth(base:string){
 for(let i=0;i<40;i++){
  try{
   const res=await fetch(base+'/health')
   if(res.ok)return
  }catch{/* retry */}
  await new Promise(r=>setTimeout(r,150))
 }
 throw Error('Backend did not become healthy in time')
}

test('unified Flutter courier flow syncs live with Admin Dashboard and Finance',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'alalamia-flutter-'))
 const port=4390+Math.floor(Math.random()*200)
 const base=`http://127.0.0.1:${port}`
 const adminKey='test-admin-key-1234567890'
 const financeKey='test-finance-key-1234567890'
 const child=spawn(process.execPath,['backend/server.ts'],{
  env:{
   ...process.env,
   ALALAMIA_DATA_DIR:dir,
   ALALAMIA_BACKEND_PORT:String(port),
   ALALAMIA_BACKEND_BIND:'127.0.0.1',
   ALALAMIA_ADMIN_KEY:adminKey,
   ALALAMIA_FINANCE_KEY:financeKey,
   ALALAMIA_STAFF_TOKENS:JSON.stringify({['owner-dev-token-12345678901234567890']:'owner'}),
   ALALAMIA_DEMO_FINANCE:'1'
  },
  stdio:'pipe'
 })

 try{
  await waitForHealth(base)

  // 1. Courier logs in using username 'omar'
  const loginRes=await fetch(base+'/auth/login',{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({username:'omar',password:'123456'})
  })
  assert.equal(loginRes.status,200)
  const login=await loginRes.json() as {token:string;rider_id:string;name:string}
  assert.equal(login.rider_id,'R-101')
  const authHeader={Authorization:`Bearer ${login.token}`,'Content-Type':'application/json'}

  // 2. Connect Flutter WebSocket
  const wsMessages:Record<string,unknown>[]=[]
  const ws=new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(login.token)}`)
  await new Promise<void>((resolve,reject)=>{
   ws.once('open',()=>resolve())
   ws.once('error',reject)
  })
  ws.on('message',raw=>wsMessages.push(JSON.parse(raw.toString()) as Record<string,unknown>))

  // 3. Go online outside zone first -> must NOT receive order
  const onlineRes=await fetch(base+'/courier/status',{method:'POST',headers:authHeader,body:JSON.stringify({online:true})})
  assert.equal(onlineRes.status,200)
  const onlineState=await onlineRes.json() as {courier:{online:boolean;id:string}}
  assert.equal(onlineState.courier.online,true)

  const outLoc=await fetch(base+'/courier/location',{method:'POST',headers:authHeader,body:JSON.stringify({lat:29.5,lng:30.5,accuracy:10,mocked:false})})
  assert.equal(outLoc.status,200)
  assert.equal((await outLoc.json() as {in_zone:boolean}).in_zone,false)

  // Order created while courier is outside zone stays queued
  const simRes=await fetch(base+'/dev/simulate-order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payment:'cash'})})
  assert.equal(simRes.status,200)
  const sim=await simRes.json() as {order_id:string;status:string}
  assert.equal(sim.status,'queued')

  // Now courier enters the restaurant's zone -> immediately dispatched & pushed over WebSocket!
  const locRes=await fetch(base+'/courier/location',{method:'POST',headers:authHeader,body:JSON.stringify({lat:30.0456,lng:31.2341,accuracy:10,mocked:false})})
  assert.equal(locRes.status,200)
  assert.equal((await locRes.json() as {in_zone:boolean}).in_zone,true)

  // 4. Verify Admin Dashboard sees R-101 online and on shift
  const adminHeaders={'x-local-admin':adminKey,'x-finance-key':financeKey,'Content-Type':'application/json'}
  const adminState1=await (await fetch(base+'/api/admin/state',{headers:adminHeaders})).json() as {
   riders:{id:string;connected?:boolean;available:boolean}[];shifts:{riderId:string;end?:number}[]
  }
  const omarAdmin=adminState1.riders.find(r=>r.id==='R-101')
  assert.equal(omarAdmin?.connected,true)
  assert.equal(adminState1.shifts.some(s=>s.riderId==='R-101'&&s.end===undefined),true)

  // 5. Verify offer was dispatched to R-101 & pushed over WebSocket
  await new Promise(r=>setTimeout(r,150))
  assert.equal(wsMessages.some(m=>m.type==='offer'),true)

  // 6. Accept -> Arrived -> Pickup blocked until Restaurant verifies code -> Picked up -> Delivered
  const stateWithOffer=await (await fetch(base+'/courier/state',{headers:authHeader})).json() as {offer:{order:{id:string;code:string}}}
  assert.equal(stateWithOffer.offer.order.id,sim.order_id)

  for(const step of ['accept','arrived']){
   const r=await fetch(`${base}/orders/${encodeURIComponent(sim.order_id)}/${step}`,{
    method:'POST',headers:authHeader,body:JSON.stringify({lat:30.0456,lng:31.2341})
   })
   assert.equal(r.status,200,`step ${step} failed`)
  }

  // Courier cannot pick up before restaurant enters the pickup code
  const blockedPickup=await fetch(`${base}/orders/${encodeURIComponent(sim.order_id)}/picked-up`,{
   method:'POST',headers:authHeader,body:JSON.stringify({lat:30.0456,lng:31.2341})
  })
  assert.equal(blockedPickup.status,409)

  // Get restaurant access code from admin API and verify pickup code
  const restCodeRes=await (await fetch(base+'/api/admin/access/REST-01',{headers:adminHeaders})).json() as {token:string}
  const restHeaders={Authorization:`Bearer ${restCodeRes.token}`,'Content-Type':'application/json'}
  const wrongCode=await fetch(`${base}/api/restaurant/orders/${encodeURIComponent(sim.order_id)}/verify-pickup`,{
   method:'POST',headers:restHeaders,body:JSON.stringify({code:'0000'})
  })
  assert.equal(wrongCode.status,400)

  const courierBeforePickup=await (await fetch(base+'/courier/state',{headers:authHeader})).json() as {active_order:{code:string;pickup_verified:boolean}}
  assert.equal(courierBeforePickup.active_order.pickup_verified,false)

  const okVerify=await fetch(`${base}/api/restaurant/orders/${encodeURIComponent(sim.order_id)}/verify-pickup`,{
   method:'POST',headers:restHeaders,body:JSON.stringify({code:courierBeforePickup.active_order.code})
  })
  assert.equal(okVerify.status,200)

  for(const step of ['picked-up','delivered']){
   const r=await fetch(`${base}/orders/${encodeURIComponent(sim.order_id)}/${step}`,{
    method:'POST',headers:authHeader,body:JSON.stringify({lat:30.0456,lng:31.2341})
   })
   assert.equal(r.status,200,`step ${step} failed`)
  }

  // 7. Verify wallet cash due = 185 EGP and earnings = 15 EGP in Flutter AND Admin Dashboard
  const afterDeliver=await (await fetch(base+'/courier/state',{headers:authHeader})).json() as {
   wallet:{due:number;earnings:number};stats:{delivered_today:number}
  }
  assert.equal(afterDeliver.wallet.due,185)
  assert.equal(afterDeliver.wallet.earnings,15)
  assert.equal(afterDeliver.stats.delivered_today,1)

  // 8. Request settlement from Flutter -> appears in Admin Finance -> Admin approves & posts -> Flutter wallet clears!
  const settleRes=await fetch(base+'/courier/settlements',{method:'POST',headers:authHeader,body:'{}'})
  assert.equal(settleRes.status,200)
  const settleState=await settleRes.json() as {wallet:{pending_settlement:{id:string;amount:number}|null}}
  assert.ok(settleState.wallet.pending_settlement)
  assert.equal(settleState.wallet.pending_settlement.amount,185)
  const reqId=settleState.wallet.pending_settlement.id

  // Admin approves & posts the remittance
  const approveRes=await fetch(`${base}/api/admin/finance/${reqId}/approve`,{method:'POST',headers:adminHeaders,body:'{}'})
  assert.equal(approveRes.status,200)
  const postRes=await fetch(`${base}/api/admin/finance/${reqId}/post`,{method:'POST',headers:adminHeaders,body:'{}'})
  assert.equal(postRes.status,200)

  // Flutter wallet is now cleared!
  const clearedState=await (await fetch(base+'/courier/state',{headers:authHeader})).json() as {
   wallet:{due:number;pending_settlement:unknown}
  }
  assert.equal(clearedState.wallet.due,0)
  assert.equal(clearedState.wallet.pending_settlement,null)

  // 9. Verify Dev Console: create staff user -> login -> reset operations keeps riders/restaurants/staff
  const devHeaders={Authorization:'Bearer owner-dev-token-12345678901234567890','Content-Type':'application/json'}
  const addStaffRes=await fetch(base+'/api/dev-console/staff',{
   method:'POST',headers:devHeaders,body:JSON.stringify({staffId:'ops_ali',password:'pass1234',role:'operations-manager'})
  })
  assert.equal(addStaffRes.status,200)

  const staffLoginRes=await fetch(base+'/api/admin/auth/login',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({staffId:'ops_ali',password:'pass1234',deviceId:'dev-test-1'})
  })
  assert.equal(staffLoginRes.status,200)

  const resetRes=await fetch(base+'/api/dev-console/reset',{
   method:'POST',headers:devHeaders,body:JSON.stringify({mode:'operations'})
  })
  assert.equal(resetRes.status,200)

  const overviewRes=await (await fetch(base+'/api/dev-console/overview',{headers:devHeaders})).json() as {
   stats:{orders:number;riders:number;restaurants:number};staffAccounts:{id:string}[]
  }
  assert.equal(overviewRes.stats.orders,0)
  assert.ok(overviewRes.stats.riders>=1)
  assert.ok(overviewRes.stats.restaurants>=1)
  assert.ok(overviewRes.staffAccounts.some(a=>a.id==='ops_ali'))

  // 10. Anti-Fake-GPS Security Tests: block mocked flag, block impossible teleport, and recover cleanly once disabled!
  // Send a genuine location first
  const realLoc1=await fetch(base+'/courier/location',{method:'POST',headers:authHeader,body:JSON.stringify({lat:30.0456,lng:31.2341,accuracy:10,mocked:false})})
  assert.equal(realLoc1.status,200)

  // Sending mocked: true MUST be blocked with 403
  const mockLoc=await fetch(base+'/courier/location',{method:'POST',headers:authHeader,body:JSON.stringify({lat:30.0456,lng:31.2341,accuracy:5,mocked:true})})
  assert.equal(mockLoc.status,403)
  const mockBody=await mockLoc.json() as {code?:string}
  assert.equal(mockBody.code,'MOCK_LOCATION')

  // Order action with mocked: true MUST be blocked with 403
  const mockAct=await fetch(`${base}/orders/ORD-FAKE/delivered`,{method:'POST',headers:authHeader,body:JSON.stringify({lat:30.0456,lng:31.2341,mocked:true})})
  assert.equal(mockAct.status,403)

  // Recover cleanly once Fake GPS is turned OFF -> genuine non-mocked fix succeeds (200)
  const recoverLoc=await fetch(base+'/courier/location',{method:'POST',headers:authHeader,body:JSON.stringify({lat:30.0457,lng:31.2342,accuracy:12,mocked:false})})
  assert.equal(recoverLoc.status,200)

  // Wait 2.1s then send an impossible 50 km teleport jump -> MUST be blocked with 403 (TELEPORT_DETECTED)
  await new Promise(r=>setTimeout(r,2100))
  const teleportLoc=await fetch(base+'/courier/location',{method:'POST',headers:authHeader,body:JSON.stringify({lat:30.5000,lng:31.2342,accuracy:10,mocked:false})})
  assert.equal(teleportLoc.status,403)
  const tpBody=await teleportLoc.json() as {code?:string}
  assert.equal(tpBody.code,'TELEPORT_DETECTED')

  // After turning Fake GPS OFF again, genuine location at real position recovers cleanly (200)
  const recoverAfterTp=await fetch(base+'/courier/location',{method:'POST',headers:authHeader,body:JSON.stringify({lat:30.0458,lng:31.2343,accuracy:12,mocked:false})})
  assert.equal(recoverAfterTp.status,200)

  ws.close()
 }finally{
  child.kill()
  await new Promise(r=>setTimeout(r,200))
  rmSync(dir,{recursive:true,force:true})
 }
})
