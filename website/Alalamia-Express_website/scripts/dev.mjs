import {spawn,spawnSync} from 'node:child_process'
import {createServer} from 'node:net'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import {existsSync} from 'node:fs'
for(const file of ['.env.local','.env'])if(existsSync(file))process.loadEnvFile(file)
const ports=(process.env.ALALAMIA_DEV_PORTS??'4170,5173,5174,5175').split(',').map(Number)
if(ports.length!==4||new Set(ports).size!==4||ports.some(port=>!Number.isInteger(port)||port<1024||port>65535))throw Error('ALALAMIA_DEV_PORTS must list four distinct loopback ports')
const [apiPort,adminPort,restaurantPort,riderPort]=ports
function checkPort(port){
 return new Promise((resolve,reject)=>{
  const socket=createServer()
  socket.once('error',reject)
  socket.listen(port,'127.0.0.1',()=>socket.close(resolve))
 })
}
for(const port of ports){
 try{await checkPort(port)}catch(error){
  console.error(`Cannot listen on 127.0.0.1:${port} (${error.code}).`)
  if(process.platform==='win32'){
   const result=spawnSync('netstat.exe',['-ano','-p','tcp'],{encoding:'utf8'})
   const pids=new Set()
   for(const line of (result.stdout??'').split('\n')){
    const [protocol,local,,status,pid]=line.trim().split(/\s+/)
    if(protocol==='TCP'&&local.endsWith(':'+port)&&status==='LISTENING')pids.add(pid)
   }
   for(const pid of pids){
    const processInfo=spawnSync('tasklist.exe',['/FI',`PID eq ${pid}`,'/NH'],{encoding:'utf8'})
    console.error(processInfo.stdout?.trim()||`PID ${pid}`)
   }
  }
  process.exit(1)
 }
}
const env={...process.env,ALALAMIA_BACKEND_PORT:String(apiPort),
 ALALAMIA_BACKEND_BIND:process.env.ALALAMIA_BACKEND_BIND??'0.0.0.0',
 ALALAMIA_DEMO_FINANCE:process.env.ALALAMIA_DEMO_FINANCE??'1',
 ALALAMIA_ADMIN_ORIGIN:process.env.ALALAMIA_ADMIN_ORIGIN??'http://127.0.0.1:'+adminPort,
 ALALAMIA_SIMULATOR_ORIGIN:'http://127.0.0.1:'+riderPort,
 ALALAMIA_ADMIN_KEY:process.env.ALALAMIA_ADMIN_KEY??randomUUID(),ALALAMIA_SIMULATOR_KEY:randomUUID()}
const vite=resolve('node_modules','vite/bin/vite.js')
const includeSimulator=process.env.ALALAMIA_ENABLE_SIMULATOR==='1'
const apps=includeSimulator?['admin-dashboard','restaurant-dashboard','rider-simulator']:['admin-dashboard','restaurant-dashboard']
const frontendPorts=includeSimulator?[adminPort,restaurantPort,riderPort]:[adminPort,restaurantPort]
const commands=[['--watch','backend/server.ts'],...apps.map((app,index)=>[vite,app,'--configLoader','runner','--port',String(frontendPorts[index])])]
const children=commands.map(args=>spawn(process.execPath,args,{env,stdio:'inherit'}))
let stopping=false
function stop(){
 if(stopping)return
 stopping=true
 for(const child of children)child.kill()
}
for(const child of children){
 child.on('error',error=>{console.error(error);process.exitCode=1;stop()})
 child.on('exit',code=>{if(!stopping)process.exitCode=code||1;stop()})
}
process.on('SIGINT',stop)
process.on('SIGTERM',stop)
