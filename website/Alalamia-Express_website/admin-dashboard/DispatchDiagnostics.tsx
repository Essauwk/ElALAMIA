import {useEffect,useState} from 'react'
import {api,money} from '../shared/api'
import type {DispatchBlocker,DispatchDiagnostic} from '../shared/dispatch-diagnostics'
import type {Order,Restaurant} from '../shared/model'

type Translate=(en:string,ar:string)=>string
const labels:Record<DispatchBlocker,[string,string]>={restaurant_missing:['Restaurant unavailable','المطعم غير متاح'],restaurant_coordinates:['Invalid pickup coordinates','إحداثيات الاستلام غير صالحة'],zone_unavailable:['Delivery zone inactive or missing','المنطقة غير متاحة'],inactive:['Rider suspended','المندوب موقوف'],off_shift:['No active shift','لا توجد وردية نشطة'],unavailable:['Marked unavailable','المندوب غير متاح'],offline:['Connection or heartbeat offline','الاتصال غير نشط'],gps_disabled:['GPS disabled','تم تعطيل GPS'],gps_missing:['No valid GPS fix','لا يوجد موقع GPS صالح'],gps_stale:['GPS older than 30 seconds','موقع GPS أقدم من ٣٠ ثانية'],wrong_zone:['Different assigned zone','المنطقة المخصصة مختلفة'],outside_zone:['GPS outside delivery zone','الموقع خارج منطقة التوصيل'],debt_limit:['Wallet debt limit reached','تم بلوغ حد المديونية'],busy:['Active assignment','لديه طلب قائم'],offer_reserved:['Has another open offer','لديه عرض آخر'],previously_rejected:['Already responded to this order','سبق الرد على هذا الطلب'],previous_timeout:['Previous offer expired; waiting for rider to reconnect','انتهى العرض السابق بانتظار إعادة الاتصال']}
export function DispatchDiagnostics({orders,restaurants,t,locale}:{orders:Order[];restaurants:Restaurant[];t:Translate;locale:string}){
 const [open,setOpen]=useState(false)
 const [selection,setSelection]=useState('')
 const [report,setReport]=useState<DispatchDiagnostic>()
 const [error,setError]=useState('')
 const pending=orders.filter(o=>o.status!=='delivered').slice().reverse()
 const key=selection||(pending[0]?'order:'+pending[0].id:restaurants[0]?'restaurant:'+restaurants[0].id:'')
 const [kind,id]=key.split(':')
 useEffect(()=>{
  if(!open||!id)return
  let active=true
  const load=()=>void api<DispatchDiagnostic>('admin/dispatch-diagnostics'+(kind==='order'?'/'+id:'?restaurant='+encodeURIComponent(id))).then(value=>{if(active){setReport(value);setError('')}}).catch(e=>{if(active)setError(e.message)})
  load()
  const timer=setInterval(load,1500)
  return()=>{active=false;clearInterval(timer)}
 },[open,kind,id])
 const matching=report&&(kind==='order'?report.orderId===id:report.restaurantId===id&&!report.orderId)?report:undefined
 return <details className="panel" onToggle={event=>setOpen(event.currentTarget.open)}>
  <summary>{t('Dispatch diagnostics · development only','تشخيص التوزيع · للتطوير فقط')}</summary>
  {open&&<div className="stack">
   <label>{t('Order or restaurant eligibility preview','الطلب أو معاينة أهلية المطعم')}<select value={key} onChange={event=>setSelection(event.target.value)}>
    {pending.map(o=><option key={o.id} value={'order:'+o.id}>{o.id} · {o.status}</option>)}
    {restaurants.map(r=><option key={r.id} value={'restaurant:'+r.id}>{r.name} · {t('eligibility preview','معاينة الأهلية')}</option>)}
   </select></label>
   {error&&<p className="error" role="alert">{error}</p>}
   {matching&&<>
    <p>{matching.selectedRiderId?t('Selected rider','المندوب المحدد')+' · '+matching.selectedRiderId:matching.nextRiderId?t('Nearest eligible rider','أقرب مندوب مؤهل')+' · '+matching.nextRiderId:t('Waiting for an eligible rider','بانتظار مندوب مؤهل')}</p>
    <div className="table-scroll"><table><thead><tr>{[t('Rider','المندوب'),t('Zone','المنطقة'),t('Shift / online / availability','الوردية / الاتصال / التوفر'),t('GPS age','عمر موقع GPS'),t('Wallet / debt limit','المحفظة / حد المديونية'),t('Pickup distance','مسافة الاستلام'),t('Dispatch decision','قرار التوزيع')].map(value=><th key={value}>{value}</th>)}</tr></thead><tbody>
      {matching.riders.map(r=><tr key={r.id}><td>{r.name} · {r.id}</td><td>{r.zone}</td><td>{[r.onShift,r.online,r.available].map(value=>value?t('Yes','نعم'):t('No','لا')).join(' / ')}</td><td>{r.fixAgeMs===null?'—':Math.floor(r.fixAgeMs/1000)+' s'}</td><td>{money(r.balance,locale)} / {money(r.debtLimit,locale)}</td><td>{r.distanceMeters===null?'—':(r.distanceMeters/1000).toFixed(2)+' km'}</td><td>{[r.id===matching.selectedRiderId?t('Selected','تم التحديد'):undefined,...(r.reasons.length?r.reasons.map(reason=>t(...labels[reason])):[t('Eligible','مؤهل')])].filter(Boolean).join(' · ')}</td></tr>)}
    </tbody></table></div>
   </>}
  </div>}
 </details>
}

