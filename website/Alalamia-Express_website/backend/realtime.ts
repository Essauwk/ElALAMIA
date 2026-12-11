import type {IncomingMessage,Server} from 'node:http'
import {WebSocket,WebSocketServer} from 'ws'

type Channel={snapshot:()=>unknown;receive?:(message:unknown)=>void|Promise<void>}
export function attachRealtime(server:Server,authorize:(req:IncomingMessage)=>Channel|undefined){
 const ws=new WebSocketServer({noServer:true,maxPayload:4096,handleProtocols:protocols=>protocols.has('alalamia.v1')?'alalamia.v1':false})
 const clients=new Map<WebSocket,{channel:Channel;last:string;alive:boolean}>()
 server.on('upgrade',(req,socket,head)=>{
  if(new URL(req.url??'/','http://localhost').pathname==='/ws')return
  let channel:Channel|undefined
  try{channel=authorize(req)}catch{socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');return}
  if(!channel){socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');return}
  ws.handleUpgrade(req,socket,head,client=>{
   const context={channel,last:'',alive:true}
   clients.set(client,context)
   client.on('close',()=>clients.delete(client))
   client.on('error',()=>client.terminate())
   client.on('pong',()=>{context.alive=true})
   client.on('message',async data=>{
    try{
     if(!channel.receive)throw Error('Read-only stream')
     await channel.receive(JSON.parse(data.toString()))
    }catch(error){
     if(client.readyState===WebSocket.OPEN)client.send(JSON.stringify({type:'error',message:error instanceof Error?error.message:'Invalid message'}))
    }
   })
   publish()
  })
 })
 function publish(){
  for(const [client,context] of clients){
   if(client.readyState!==WebSocket.OPEN)continue
   if(client.bufferedAmount>1_000_000){client.terminate();continue}
   const payload=context.channel.snapshot()
   if(payload===undefined){client.close(1008,'Access revoked');continue}
   const next=JSON.stringify(payload)
   if(next!==context.last){
    context.last=next
    client.send(JSON.stringify({type:'snapshot',data:payload}))
   }
  }
 }
 const timer=setInterval(()=>{
  for(const [client,context] of clients){
   if(!context.alive){client.terminate();continue}
   context.alive=false
   client.ping()
  }
 },15_000).unref()
 let closed=false
 function close(){
  if(closed)return
  closed=true
  clearInterval(timer)
  for(const client of clients.keys())client.terminate()
  ws.close()
 }
 server.once('close',close)
 return Object.assign(publish,{close})
}
