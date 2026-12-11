import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {attachRealtime} from './realtime.ts'

test('streams a fresh snapshot after reconnection and denies other scopes',async()=>{
 const server=createServer()
 let count=1
 const publish=attachRealtime(server,req=>req.url==='/tenant'?{snapshot:()=>({count})}:undefined)
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const address=server.address()
 assert.ok(address&&typeof address==='object')
 const root='ws://127.0.0.1:'+address.port
 const initial=async()=>{
  const socket=new WebSocket(root+'/tenant','alalamia.v1')
  const [raw]=await once(socket,'message')
  return {socket,event:JSON.parse(String(raw))}
 }
 const clients:WebSocket[]=[]
 try{
  const first=await initial()
  clients.push(first.socket)
  assert.equal(first.event.data.count,1)
  const closing=once(first.socket,'close')
  first.socket.close()
  await closing
  count=2;publish()
  const second=await initial()
  clients.push(second.socket)
  assert.equal(second.event.data.count,2)
  const message=once(second.socket,'message')
  count=3;publish()
  assert.equal(JSON.parse(String((await message)[0])).data.count,3)
  const denied=new WebSocket(root+'/other','alalamia.v1')
  clients.push(denied)
  const [error]=await once(denied,'error')
  assert.match(error.message,/401/)
 }finally{
  for(const client of clients)client.terminate()
  await new Promise<void>(resolve=>server.close(()=>resolve()))
 }
})
