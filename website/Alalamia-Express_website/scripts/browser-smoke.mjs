import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {resolve,join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {WebSocket} from 'ws'
import {receiptFixture} from '../receipt-service/fixtures.ts'
import {auditAdmin} from './admin-audit.mjs'
const {fetch,AbortSignal,setTimeout,clearTimeout}=globalThis

const root=resolve(mkdtempSync('.runtime/browser-smoke-'))
const image=join(root,'receipt.png')
const operatingDay=process.argv.includes('--operating-day')
const financeDay=process.argv.includes('--finance')
const offerChecks=process.argv.includes('--offers')
const reviewCheck=process.argv.includes('--review')
const staffToken=randomUUID()
const ownerToken=randomUUID()
const financeKey=randomUUID()
const reviewerKey=randomUUID()
writeFileSync(image,await receiptFixture())
const reservations=Array.from({length:4},()=>createServer())
await Promise.all(reservations.map(server=>new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))))
const ports=reservations.map(server=>server.address().port)
const [apiPort,adminPort,restaurantPort,riderPort]=ports
await Promise.all(reservations.map(server=>new Promise(resolve=>server.close(resolve))))
const testEnv={...process.env,NODE_ENV:'development',ALALAMIA_DATABASE_URL:'',ALALAMIA_MOBILE_TLS_HOST:'',ALALAMIA_BACKEND_BIND:'127.0.0.1',ALALAMIA_DATA_DIR:root,ALALAMIA_DEV_PORTS:ports.join(','),ALALAMIA_ADMIN_ORIGIN:'http://127.0.0.1:'+adminPort,ALALAMIA_DEMO_FINANCE:'1',ALALAMIA_OCR_AUTO_CONFIDENCE:'80',ALALAMIA_ADMIN_KEY:randomUUID(),ALALAMIA_FINANCE_KEY:financeKey,ALALAMIA_RECEIPT_REVIEW_KEY:reviewerKey,ALALAMIA_STAFF_TOKENS:JSON.stringify({[staffToken]:'dispatcher',[ownerToken]:'owner'}),VITE_GOOGLE_MAPS_API_KEY:''}
const dev=spawn(process.execPath,['scripts/dev.mjs'],{env:testEnv,stdio:'inherit'})
const executable=process.env.ALALAMIA_BROWSER_EXE??'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const profile=join(root,'browser-profile')
const browser=spawn(executable,['--headless=new','--disable-gpu','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'})
const sockets=[]
let browserError
browser.on('error',error=>{browserError=error})
browser.on('exit',(code,signal)=>{browserError=Error('Headless browser exited ('+(code??signal)+')')})
async function waitFor(read,label,timeout=30_000){
 const deadline=Date.now()+timeout
 while(Date.now()<deadline){
  if(browserError)throw browserError
  if(dev.exitCode!==null)throw Error('Development launcher exited with '+dev.exitCode)
  const result=await read()
  if(result)return result
  await delay(120)
 }
 throw Error('Timed out waiting for '+label)
}
async function tab(debug,url){
 const target=await fetch(debug+'/json/new?about:blank',{method:'PUT',signal:AbortSignal.timeout(5000)}).then(response=>response.json())
 const socket=new WebSocket(target.webSocketDebuggerUrl,{handshakeTimeout:5000})
 sockets.push(socket)
 await once(socket,'open')
 let id=0
 const pending=new Map()
 socket.on('message',bytes=>{
  const message=JSON.parse(String(bytes)),callback=pending.get(message.id)
  if(callback){pending.delete(message.id);callback(message)}
 })
 const command=(method,params={})=>new Promise((resolve,reject)=>{
  const sequence=++id
  const timeout=setTimeout(()=>{pending.delete(sequence);reject(Error('Browser command timed out: '+method))},5000)
  pending.set(sequence,message=>{
   clearTimeout(timeout)
   if(message.error)reject(Error(message.error.message))
   else resolve(message.result)
  })
  socket.send(JSON.stringify({id:sequence,method,params}))
 })
 const evaluate=async expression=>{
  const result=await command('Runtime.evaluate',{expression,returnByValue:true})
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text)
  return result.result.value
 }
 const button=(label,prefix)=>`[...document.querySelectorAll('button')].find(button=>!button.disabled&&button.textContent.trim().${prefix?'startsWith('+JSON.stringify(label)+')':'localeCompare('+JSON.stringify(label)+')===0'})`
 const press=async(label,prefix=false)=>{
  const expression=button(label,prefix)
  await waitFor(()=>evaluate('Boolean('+expression+')'),label)
  await evaluate(expression+'?.click()')
 }
 const visible=value=>waitFor(()=>evaluate(`document.body?.innerText.includes(${JSON.stringify(value)})`),value)
 await command('Page.navigate',{url})
 return {evaluate,command,press,visible}
}
try{
 const adminUrl='http://127.0.0.1:'+adminPort
 const restaurantUrl='http://127.0.0.1:'+restaurantPort
 const riderUrl='http://127.0.0.1:'+riderPort
 const token=await waitFor(async()=>fetch(adminUrl+'/api/admin/access/REST-01').then(async response=>response.ok?(await response.json()).token:false).catch(()=>false),'admin proxy')
 const adminState=()=>fetch(adminUrl+'/api/admin/state').then(response=>response.json())
 const mutate=async(path,method,data)=>{
  const response=await fetch(adminUrl+'/api/admin/'+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  assert.ok(response.ok,await response.text())
 }
 if(operatingDay)await mutate('zones/Z-01','PUT',{name:'Synthetic compact zone',active:true,polygon:[
  {lat:30.0476,lng:31.2281},{lat:30.0476,lng:31.2401},{lat:30.0436,lng:31.2401},{lat:30.0436,lng:31.2281}
 ]})
 const collision=spawn(process.execPath,['scripts/dev.mjs'],{env:testEnv,stdio:['ignore','ignore','pipe']})
 let diagnostic=''
 collision.stderr.on('data',bytes=>{diagnostic+=bytes})
 assert.equal((await once(collision,'close'))[0],1)
 assert.ok(diagnostic.includes('127.0.0.1:'+apiPort+' (EADDRINUSE)'))
 const debuggerPort=await waitFor(()=>{try{return readFileSync(join(profile,'DevToolsActivePort'),'utf8').split('\n')[0].trim()}catch{return false}},'Edge DevTools')
 const debug='http://127.0.0.1:'+debuggerPort
 const restaurant=await tab(debug,restaurantUrl)
 const rider=await tab(debug,riderUrl)
 const fill=async(page,selector,text)=>await page.evaluate(`(()=>{
  const input=document.querySelector(${JSON.stringify(selector)})
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(text)})
  input.dispatchEvent(new Event('input',{bubbles:true}))
 })()`)
 const signIn=async(page,code)=>{
  await waitFor(()=>page.evaluate('Boolean(document.querySelector("input[type=password]"))'),'restaurant sign-in')
  if(await page.evaluate('[...document.querySelectorAll("button")].some(button=>button.textContent.trim()==="English")'))await page.press('English')
  await fill(page,'input[type=password]',code)
  await page.press('Sign in')
  await page.visible('Request rider')
 }
 const upload=async(page,file)=>{
  const {root:document}=await page.command('DOM.getDocument')
  const {nodeId}=await page.command('DOM.querySelector',{nodeId:document.nodeId,selector:'input[type=file]'})
  await page.command('DOM.setFileInputFiles',{nodeId,files:[file]})
  await page.press('Request rider')
 }
 await rider.press('English')
 await rider.press('Youssef Ali',true)
 await rider.press('Start shift')
 await rider.press('Go online')
 await rider.visible('Available')
 await restaurant.press('English')
 await restaurant.evaluate(`(()=>{
  const input=document.querySelector('input[type=password]')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(token)})
  input.dispatchEvent(new Event('input',{bubbles:true}))
 })()`)
 await restaurant.press('Sign in')
 await restaurant.visible('Request rider')
 const {root:document}=await restaurant.command('DOM.getDocument')
 const {nodeId}=await restaurant.command('DOM.querySelector',{nodeId:document.nodeId,selector:'input[type=file]'})
 await restaurant.command('DOM.setFileInputFiles',{nodeId,files:[image]})
 await restaurant.press('Request rider')
 await restaurant.visible('ORD-')
 assert.equal(await restaurant.evaluate('document.body.innerText.includes("OCR confidence")'),false)
 await rider.press('Accept')
 await rider.press('Simulate travel to restaurant')
 await rider.visible('30.04560, 31.23410')
 await rider.press('Confirm arrival at restaurant')
 await rider.press('Confirm pickup')
 await rider.press('Simulate travel to customer')
 await waitFor(async()=>!(await rider.evaluate('Array.from(document.querySelectorAll("button")).some(button=>button.innerText==="Stop movement")')),'rider travel to finish')
 await rider.press('Confirm arrival at customer')
 await rider.press('Confirm cash collection',true)
 await rider.press('Confirm successful delivery')
 await restaurant.visible('Delivered')
 await restaurant.evaluate('[...document.querySelectorAll("summary")].find(node=>node.textContent.trim()==="Account statement").click()')
 await restaurant.visible('Closing balance')
 if(process.argv.includes('--admin-audit')){
  await restaurant.command('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:root})
  await restaurant.press('Download CSV')
  await waitFor(()=>{try{return readFileSync(join(root,'restaurant-statement.csv'),'utf8').includes('12550')}catch{return false}},'CSV with posted cash')
  await restaurant.press('Download Excel')
  await waitFor(()=>{try{return readFileSync(join(root,'restaurant-statement.xlsx')).subarray(0,2).toString()==='PK'}catch{return false}},'Excel download')
 }
 await rider.press('Return to assigned zone')
 await rider.press('Wallet')
 await rider.visible('125.50')
 await rider.visible('15.00')
 const admin=await tab(debug,adminUrl)
 await admin.visible('Alalamia')
 await admin.evaluate("location.hash='accounts'")
 await waitFor(()=>admin.evaluate('Boolean(document.querySelector("input[autocomplete=off][type=password]"))'),'accounting and expense workspace')
 const state=await fetch(adminUrl+'/api/admin/state').then(response=>response.json())
 assert.equal(state.orders.length,1)
 assert.equal(state.orders[0].status,'delivered')
 assert.equal(state.finance.journal.length,2)
 if(financeDay){
  await fill(admin,'input[autocomplete=off][type=password]',financeKey)
  const choose=async(selector,value)=>await admin.evaluate(`(()=>{
   const select=document.querySelector(${JSON.stringify(selector)})
   select.value=${JSON.stringify(value)}
   select.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  const entries=[
   {kind:'remittance',party:'R-103',minor:12550},
   {kind:'restaurant-payment',party:'REST-01',minor:2000},
   {kind:'rider-bonus',party:'R-103',minor:500},
   {kind:'rider-deduction',party:'R-103',minor:100},
   {kind:'expense',minor:350}
  ]
  for(const {kind,party,minor} of entries){
   const reference='Browser '+kind
   await choose('select',kind)
   if(party)await choose('select[name=partyId]',party)
   await fill(admin,'input[name=minor]',String(minor))
   await fill(admin,'input[name=reference]',reference)
   await fill(admin,'input[name=reason]','Isolated browser test')
   if(kind==='expense'){
    const {root:document}=await admin.command('DOM.getDocument')
    const {nodeId}=await admin.command('DOM.querySelector',{nodeId:document.nodeId,selector:'input[name=document]'})
    await admin.command('DOM.setFileInputFiles',{nodeId,files:[image]})
   }
   await admin.press('Create request')
   for(const action of ['approve','post']){
    const expression=`[...document.querySelectorAll('article')].find(row=>row.textContent.includes(${JSON.stringify(reference)}))?.querySelectorAll('button')`
    await waitFor(()=>admin.evaluate(`[...(${expression}??[])].some(button=>button.textContent===${JSON.stringify(action)}&&!button.disabled)`),reference+' '+action)
    await admin.evaluate(`[...(${expression}??[])].find(button=>button.textContent===${JSON.stringify(action)}).click()`)
   }
   await waitFor(async()=>(await adminState()).finance.requests.some(row=>row.reference===reference&&row.status==='posted'),reference+' posted')
  }
  await admin.evaluate('[...document.querySelectorAll("summary")].find(node=>node.textContent==="Accounting period controls").click()')
  await fill(admin,'input[name=cutoff]','2026-01-02T00:00:00')
  await admin.press('Apply period action')
  await waitFor(async()=>(await adminState()).finance.closedThrough>0,'period close')
  await waitFor(()=>admin.evaluate('document.querySelector("input[name=cutoff]").value===""'),'period form reset')
  await choose('select[name=action]','reopen')
  await fill(admin,'input[name=cutoff]','2026-01-01T00:00:00')
  await fill(admin,'form:has(input[name=cutoff]) input[name=reason]','Isolated period review')
  await admin.press('Apply period action')
  const closedThrough=await waitFor(async()=>{
   const {finance}=await adminState()
   return finance.audit.some(event=>event.action==='reopen-period')&&finance.closedThrough
  },'period reopen')
  assert.ok(closedThrough>0)
  const posted=(await adminState()).finance
  assert.equal(posted.journal.length,7)
  assert.ok(posted.journal.every(entry=>entry.lines.reduce((sum,line)=>sum+line.minor,0)===0))
  assert.ok(posted.requests.find(row=>row.kind==='expense').document)
  await restaurant.visible('105.50')
  if(process.argv.includes('--admin-audit')){
   await admin.command('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:root})
   await admin.press('Download document')
   await waitFor(()=>{try{return readFileSync(join(root,'expense-document.png')).equals(readFileSync(image))}catch{return false}},'Expense attachment download')
  }
  console.log('Edge finance verified remittance, restaurant payment, bonus, deduction, expense attachment, and period close/reopen.')
 }
 if(operatingDay){
  const restaurants=[restaurant]
  const template=state.restaurants[0]
  for(let index=2;index<=3;index++){
   await mutate('restaurants','POST',{name:'Synthetic Kitchen '+index,zone:template.zone,lat:template.position.lat,lng:template.position.lng,position:template.position,formattedAddress:template.formattedAddress,positionSource:'synthetic'})
   const newTenant=(await adminState()).restaurants.find(item=>item.name==='Synthetic Kitchen '+index)
   const {token:code}=await fetch(adminUrl+'/api/admin/access/'+newTenant.id).then(response=>response.json())
   const page=await tab(debug,restaurantUrl)
   await signIn(page,code)
   restaurants.push(page)
  }
  await admin.evaluate("location.hash='orders'")
  for(let index=2;index<=30;index++){
   const image=join(root,'receipt-'+index+'.png')
   const cash=index===14
   writeFileSync(image,await receiptFixture('en','png',{number:index,prepaid:!cash}))
   await upload(restaurants[(index-1)%3],image)
   await rider.press('Accept')
   await rider.press('Simulate travel to restaurant')
   await rider.visible('30.04560, 31.23410')
   await rider.press('Confirm arrival at restaurant')
   await rider.press('Confirm pickup')
   await rider.press('Simulate travel to customer')
   await rider.visible('30.05060, 31.23410')
   await rider.press('Confirm arrival at customer')
   const returned=index%10===0
   if(returned){
    await rider.press('Report failed delivery')
    await rider.press('Simulate return to restaurant')
    await rider.visible('30.04560, 31.23410')
    await rider.press('Confirm handback')
   }else{
    if(cash)await rider.press('Confirm cash collection',true)
    await rider.press('Confirm successful delivery')
   }
   await waitFor(async()=>{
    const {orders}=await adminState()
    return orders.length===index&&orders.at(-1).status===(returned?'failed':'delivered')
   },'posted outcome for order '+index)
   await rider.press('Return to assigned zone')
   console.log('Browser operating day completed order '+index)
  }
  const day=await adminState()
  const journal=day.finance.journal
  assert.equal(day.orders.filter(order=>order.status==='delivered').length,27)
  assert.equal(day.orders.filter(order=>order.status==='failed'&&order.returnTrip?.receivedAt).length,3)
  assert.equal(journal.length,29+(financeDay?5:0))
  assert.ok(journal.every(entry=>entry.lines.reduce((sum,line)=>sum+line.minor,0)===0))
  console.log('30 browser orders verified with 27 deliveries, three confirmed returns and 29 balanced journal entries.')
 }
 if(offerChecks){
  await rider.press('Home')
  await rider.visible('30.04440, 31.23570')
  const other=await tab(debug,riderUrl)
  await other.visible('Mariam Adel')
  if(await other.evaluate('[...document.querySelectorAll("button")].some(button=>button.textContent.trim()==="English")'))await other.press('English')
  await other.press('Mariam Adel',true)
  await other.press('Start shift')
  await other.press('Go online')
  await admin.evaluate("location.hash='orders'")
  const riderTab=id=>id==='R-102'?other:rider
  async function order(number){
   const file=join(root,'offer-'+number+'.png')
   writeFileSync(file,await receiptFixture('en','png',{number,prepaid:true}))
   await upload(restaurant,file)
   return waitFor(async()=>(await adminState()).orders.find(item=>item.status==='offered'),'rider offer')
  }
  async function cancel(orderId){
   await admin.visible(orderId.slice(0,16))
   await admin.evaluate(`document.querySelector('[title="'+${JSON.stringify(orderId)}+'"]').closest('tr').querySelector('button').click()`)
   await fill(admin,'dialog input[type=text]','Synthetic browser cancellation')
   await admin.press('Save')
   await waitFor(async()=>(await adminState()).orders.find(item=>item.id===orderId)?.status==='cancelled','cancelled order')
  }
  const first=await order(201)
  await riderTab(first.offer.riderId).press('Reject')
  const reassigned=await waitFor(async()=>{
   const offer=(await adminState()).orders.find(item=>item.id===first.id)?.offer
   return offer&&offer.riderId!==first.offer.riderId&&offer
  },'reassigned after rejection')
  await riderTab(reassigned.riderId).visible(first.id)
  await cancel(first.id)
  const second=await order(202)
  const fallback=await waitFor(async()=>{
   const order=(await adminState()).orders.find(item=>item.id===second.id)
   return order?.offer&&order.offer.riderId!==second.offer.riderId&&order.events.some(event=>event.kind==='timeout')&&order.offer
  },'30-second expiry and reassignment',40_000)
  await riderTab(fallback.riderId).visible(second.id)
  await cancel(second.id)
  console.log('Edge offer rejection, real timeout, reassignment and two cancellations verified.')
 }
 if(reviewCheck){
  const blank=join(root,'blank-receipt.png')
  writeFileSync(blank,await receiptFixture('blank'))
  await upload(restaurant,blank)
  await restaurant.visible('Please upload a clearer receipt.')
  const rows=await fetch(adminUrl+'/api/admin/analytics/history').then(response=>response.json())
  const candidate=rows.find(row=>row.status==='failed')
  assert.ok(candidate)
  await admin.evaluate("location.hash='customers'")
  await admin.press('Open Customer Data Center')
  await fill(admin,'input[type=password]',reviewerKey)
  await admin.press('Unlock')
  await waitFor(()=>admin.evaluate(`[...document.querySelectorAll("tr")].some(row=>row.textContent.includes(${JSON.stringify(candidate.id)})&&row.querySelector('button'))`),'receipt review row')
  await admin.evaluate(`[...document.querySelectorAll("tr")].find(row=>row.textContent.includes(${JSON.stringify(candidate.id)})).querySelector("button").click()`)
  await admin.visible('Confirm and approve')
  await fill(admin,'.receipt-fields label:nth-child(2) input','01100000023')
  await fill(admin,'.receipt-fields label:nth-child(3) input','Verified synthetic delivery address')
  await fill(admin,'.receipt-fields label:nth-child(11) input','prepaid')
  await admin.press('Confirm and approve')
  const order=await waitFor(async()=>(await adminState()).orders.find(item=>item.receiptId===candidate.id),'automatic order after internal approval')
  await restaurant.visible(order.id)
  assert.equal(await restaurant.evaluate('document.body.innerText.includes("Verified synthetic delivery address")'),false)
  console.log('Edge verified internal OCR correction and automatic order recovery without exposing customer data to the restaurant.')
 }
 if(process.argv.includes('--admin-audit'))await auditAdmin({admin,adminState,fill,waitFor})
 await admin.evaluate("location.hash='settings'")
 await admin.press('Staff sign-in')
 await admin.evaluate(`(()=>{
  const input=document.querySelector('input[type=password]')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(staffToken)})
  input.dispatchEvent(new Event('input',{bubbles:true}))
 })()`)
 await admin.press('Sign in')
 await admin.visible('Delivery at a glance')
 assert.equal(await admin.evaluate('[...document.links].some(link=>link.hash==="#accounts")'),false)
 await admin.evaluate("location.hash='accounts'")
 await admin.visible('Finance access required')
 await admin.evaluate("location.hash='restaurants'")
 await admin.visible('Restaurants and Companies')
 assert.equal(await admin.evaluate('[...document.querySelectorAll("main button")].some(button=>["Add restaurant","Access code","Edit","Delete"].includes(button.textContent.trim()))'),false)
 const password=randomUUID()
 const enrollmentResponse=await fetch(adminUrl+'/api/admin/staff-enrollment/browser-accountant',{method:'POST',headers:{Authorization:'Bearer '+ownerToken,'Content-Type':'application/json'},body:JSON.stringify({role:'accountant'})})
 assert.equal(enrollmentResponse.status,201)
 const {enrollmentCode}=await enrollmentResponse.json()
 const enrolled=await fetch(adminUrl+'/api/admin/auth/enroll',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({staffId:'browser-accountant',enrollmentCode,password,deviceId:'test-enrollment'})})
 assert.equal(enrolled.status,200)
 await admin.evaluate("location.hash='settings'")
 await admin.press('Sign out')
 await admin.press('Use staff password')
 await fill(admin,'input[autocomplete=username]','browser-accountant')
 await fill(admin,'input[type=password]',password)
 await admin.press('Sign in')
 await admin.visible('Delivery at a glance')
 await admin.evaluate("location.hash='settings'")
 await admin.visible('accountant')
 console.log('Edge verified cash delivery, wallet and restaurant statement updates, the accounting workspace, and dispatcher finance isolation. The occupied-port check preserved the running stack.')
}finally{
 for(const socket of sockets)socket.terminate()
 browser.kill()
 // The launcher owns its four children. A console interrupt is unavailable on Windows
 // when launched without a separate console, so terminate only this test process tree.
 if(dev.exitCode===null&&dev.pid){
  if(process.platform==='win32')await once(spawn('taskkill.exe',['/PID',String(dev.pid),'/T','/F'],{stdio:'ignore'}),'exit')
  else dev.kill('SIGTERM')
 }
}
