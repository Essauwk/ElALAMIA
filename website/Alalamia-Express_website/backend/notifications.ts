import {walletDetails,type Notice,type State} from '../shared/model.ts'

const waitMinutes=Number(process.env.ALALAMIA_WAITING_ALERT_MINUTES??5)
const pickupMinutes=Number(process.env.ALALAMIA_PICKUP_ALERT_MINUTES??15)
const deliveryMinutes=Number(process.env.ALALAMIA_DELIVERY_ALERT_MINUTES??45)

export function deriveNotices(next:State,prior:State,now:number){
 const notices=[...(next.notices??[])]
 const known=new Set(notices.map(notice=>notice.id))
 const add=(id:string,kind:Notice['kind'],reference:string,riderId?:string)=>{
  if(known.has(id))return
  notices.push({id,kind,reference,riderId,at:now})
  known.add(id)
 }
 for(const order of next.orders){
  const {id,status,riderId}=order
  if((status==='queued'||status==='offered')&&now-order.created>=waitMinutes*60_000)add(id+':waiting','waiting_rider',id)
  if(status==='assigned'&&order.acceptedAt!==undefined&&now-order.acceptedAt>=pickupMinutes*60_000)add(id+':pickup','late_pickup',id,riderId)
  if(status==='picked_up'&&order.pickedUp!==undefined&&now-order.pickedUp>=deliveryMinutes*60_000)add(id+':delivery','late_delivery',id,riderId)
  if(status==='delivered'&&order.financialStatus==='unconfigured')add(id+':finance','finance_unconfigured',id,riderId)
  if(status==='delivered'&&order.financialStatus==='pending')add(id+':finance-pending','finance_pending',id,riderId)
 }
 const requests=new Map(prior.finance?.requests.map(request=>[request.id,request.status]))
 for(const request of next.finance?.requests??[]){
  if(request.kind==='expense'||request.status===requests.get(request.id))continue
  if(request.status==='pending')add(request.id+':pending','settlement_pending',request.id)
  if(request.status==='approved')add(request.id+':approved','settlement_approved',request.id)
 }
 for(const rider of next.riders){
  if(walletDetails(next,rider.id).remainingMinor===0&&walletDetails(prior,rider.id).remainingMinor>0)add(rider.id+':limit:'+now,'wallet_limit',rider.id,rider.id)
 }
 if(notices.length===(next.notices?.length??0))return false
 next.notices=notices
 return true
}
