import {useEffect} from 'react'

export function useLive<T>(path:string|undefined,token:string|undefined,onData:(data:T)=>void,onConnection?:(connected:boolean)=>void){
 useEffect(()=>{
  if(!path)return
  let socket:WebSocket|undefined,timer:ReturnType<typeof setTimeout>|undefined,stopped=false,delay=400
  function connect(){
   const url=new URL('/api/'+path,location.origin)
   url.protocol=location.protocol==='https:'?'wss:':'ws:'
   socket=new WebSocket(url,token?['alalamia.v1','auth.'+token]:['alalamia.v1'])
   socket.onopen=()=>{if(!stopped){delay=400;onConnection?.(true)}}
   socket.onmessage=event=>{
    if(stopped)return
    const message=JSON.parse(event.data) as {type:string;data:T}
    if(message.type==='snapshot')onData(message.data)
   }
   socket.onerror=()=>socket?.close()
   socket.onclose=event=>{
    if(stopped)return
    onConnection?.(false)
    if(event.code===1008)return
    timer=setTimeout(connect,delay)
    delay=Math.min(delay*2,8000)
   }
  }
  connect()
  return()=>{stopped=true;clearTimeout(timer);socket?.close()}
 },[path,token,onData,onConnection])
}
