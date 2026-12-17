import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {Activity,Bell,Bike,ChartNoAxesCombined,Clock3,Globe2,LayoutDashboard,MapPin,Menu,Package,Plus,Radio,Receipt,Search,Settings,Store,Users,Wallet} from 'lucide-react'
import {Bar,BarChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts'
import {api,ApiError,json,money} from '../shared/api'
import {finished,walletDetails,type State,type Order,type Zone,type RestaurantPosition} from '../shared/model'
import {accountBalance,financialReport} from '../shared/finance'
import {staffCan,type StaffSession} from '../shared/staff'
import {FinanceDesk} from './FinanceDesk'
import {insideZone,isCoordinate,onShift,online as riderOnline} from '../shared/geo'
import {RestaurantLocationPicker} from './RestaurantLocationPicker'
import {CustomerCenter} from './CustomerCenter'
import {DispatchDiagnostics} from './DispatchDiagnostics'
import './restaurant-location.css'
import {useLive} from '../shared/realtime'
import {LiveTracking,ZoneEditor,trackingEventLabel} from './tracking'
import '../shared/style.css'
import './dashboard.css'

const pages=[
 ['overview','Overview','نظرة عامة',LayoutDashboard],['live','Live Operations and Tracking','العمليات والتتبع',Radio],['orders','Orders Management','إدارة الطلبات',Package],
 ['riders','Riders Management','إدارة المندوبين',Bike],['restaurants','Restaurants and Companies','المطاعم والشركات',Store],['zones','Zones Management','إدارة المناطق',MapPin],['shifts','Shifts and Attendance','الورديات والحضور',Clock3],
 ['wallets','Wallets and Collections','المحافظ والتحصيل',Wallet],['accounts','Accounting and Expenses','المحاسبة والمصروفات',Receipt],['profit','Profit and Loss','الأرباح والخسائر',ChartNoAxesCombined],['customers','Customer Analytics','تحليلات العملاء',Users],['notifications','Notifications','الإشعارات',Bell],['settings','Settings','الإعدادات',Settings]
] as const
const status={queued:['Queued','في الانتظار'],offered:['Offered','معروض'],assigned:['Assigned','تم التعيين'],picked_up:['Picked up','تم الاستلام'],delivered:['Delivered','تم التسليم'],cancelled:['Cancelled','ملغي'],failed:['Failed delivery','تعذر التسليم']} as const
type Translate=(en:string,ar:string)=>string
type Page=typeof pages[number][0]
type Snapshot=State & {simulator:boolean;debtLimitedRiders?:string[]}
type Data=Record<string,unknown>
type Option={value:string;label:string}
type Field={key:string;label:string;type?:'number'|'checkbox'|'select'|'password';options?:Option[];optional?:boolean}
type Modal={title:string;detail?:string;values?:Data;fields?:Field[];restaurantLocation?:boolean;danger?:boolean;submit?:(data:Data)=>Promise<void>}
const blank:Snapshot={riders:[],restaurants:[],zones:[],shifts:[],entries:[],orders:[],simulator:false}
const fromHash=()=>pages.find(p=>p[0]===location.hash.slice(1))?.[0]??'overview'
const field=(key:string,label:string,type?:Field['type'],options?:Option[],optional?:boolean):Field=>({key,label,type,options,optional})
function Tag({children,tone=''}:{children:ReactNode;tone?:string}){return <span className={'badge '+tone}>{children}</span>}
function Table({headers,rows,empty}:{headers:string[];rows:{id:string;cells:ReactNode[]}[];empty:string}){
 return <div className="table-scroll"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id}>{r.cells.map((c,i)=><td key={i}>{c}</td>)}</tr>)}</tbody></table>{!rows.length&&<p className="empty">{empty}</p>}</div>
}
function Editor({modal,close,t}:{modal:Modal;close:()=>void;t:Translate}){
 const ref=useRef<HTMLDialogElement>(null)
 const [values,setValues]=useState(modal.values??{})
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 useEffect(()=>{ref.current?.showModal()},[])
 async function submit(e:FormEvent){
  e.preventDefault()
  if(!modal.submit){close();return}
  if(modal.restaurantLocation&&!isCoordinate(values.position)){
   setError(t('Select a restaurant location before saving.','اختر موقع المطعم قبل الحفظ.'))
   return
  }
  setBusy(true);setError('')
  try{await modal.submit(values);close()}catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <dialog ref={ref} className={modal.restaurantLocation?'restaurant-dialog':undefined} aria-labelledby="editor-title" onCancel={e=>{e.preventDefault();if(!busy)close()}}><form className="stack" onSubmit={submit}><h2 id="editor-title">{modal.title}</h2>{modal.detail&&<p className="muted wrap-id" dir="auto">{modal.detail}</p>}
 {modal.fields&&<div className="fields">{modal.fields.map(f=>{
  const set=(value:unknown)=>setValues(v=>({...v,[f.key]:value}))
  return <label key={f.key}>{f.label}{f.type==='select'?<select required={!f.optional} value={String(values[f.key]??'')} onChange={e=>set(e.target.value)}><option value="">{t('Select','اختر')}</option>{f.options?.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:f.type==='checkbox'?<input type="checkbox" checked={Boolean(values[f.key])} onChange={e=>set(e.target.checked)}/>:<input type={f.type??'text'} step={f.type==='number'?'any':undefined} required={!f.optional} value={String(values[f.key]??'')} onChange={e=>set(f.type==='number'&&e.target.value!==''?Number(e.target.value):e.target.value)}/>}</label>
 })}</div>}
 {modal.restaurantLocation&&<div className="logo-picker line">
  {typeof values.logo==='string'&&values.logo?<img src={values.logo} alt="Logo" className="rest-logo-preview"/>:<span className="rest-logo-placeholder"><Store size={22}/></span>}
  <div className="stack" style={{gap:4,flex:1}}>
   <strong className="small">{t('Restaurant logo (optional)','لوجو المطعم (اختياري)')}</strong>
   <span className="small muted">{t('Shown in the restaurant portal and login page','يظهر في بوابة المطعم وصفحة تسجيل الدخول الخاصة به')}</span>
  </div>
  <label className="btn" style={{display:'inline-flex',cursor:'pointer'}}>
   {t('Choose logo','اختيار لوجو')}
   <input type="file" accept="image/*" style={{display:'none'}} onChange={e=>{
    const file=e.target.files?.[0]
    if(!file)return
    const reader=new FileReader()
    reader.onload=()=>{
     const img=new Image()
     img.onload=()=>{
      const max=240
      let w=img.naturalWidth||img.width,h=img.naturalHeight||img.height
      if(w>max||h>max){const sc=max/Math.max(w,h);w=Math.round(w*sc);h=Math.round(h*sc)}
      const cv=document.createElement('canvas');cv.width=w;cv.height=h
      const ctx=cv.getContext('2d')
      if(ctx){ctx.drawImage(img,0,0,w,h);setValues(cur=>({...cur,logo:cv.toDataURL('image/png')}))}
     }
     img.src=String(reader.result)
    }
    reader.readAsDataURL(file)
   }}/>
  </label>
  {typeof values.logo==='string'&&values.logo&&<button type="button" className="btn danger" onClick={()=>setValues(cur=>({...cur,logo:''}))}>{t('Remove','إزالة')}</button>}
 </div>}
 {modal.restaurantLocation&&<RestaurantLocationPicker value={values as Partial<RestaurantPosition>} onChange={change=>setValues(current=>({...current,...change}))} t={t} disabled={busy}/>}
 {error&&<p className="error" role="alert">{error}</p>}
 <div className="line modal-actions">{modal.submit&&<button type="button" className="btn" disabled={busy} onClick={close}>{t('Cancel','إلغاء')}</button>}<button className={'btn '+(modal.danger?'danger':'primary')} disabled={busy}>{busy?t('Saving…','جارٍ الحفظ…'):modal.danger?t('Confirm','تأكيد'):modal.submit?t('Save','حفظ'):t('Close','إغلاق')}</button></div></form></dialog>
}
function Admin(){
 const [ar,setAr]=useState(()=>localStorage.getItem('alalamia.lang')==='ar')
 const t:Translate=(en,arabic)=>ar?arabic:en
 const locale=ar?'ar-EG':'en-EG'
 const date=(at?:number)=>at===undefined?'—':new Date(at).toLocaleString(locale,{dateStyle:'short',timeStyle:'short',timeZone:'Africa/Cairo'})
 const [page,setPage]=useState<Page>(fromHash)
 const [nav,setNav]=useState(false)
 const [state,setState]=useState(blank)
 const [online,setOnline]=useState(false)
 const [connected,setConnected]=useState(false)
 const [zoneEditor,setZoneEditor]=useState<{zone?:Zone}>()
 const [error,setError]=useState('')
 const [staffToken,setStaffToken]=useState(()=>sessionStorage.getItem('alalamia.staff')??'')
 const [staff,setStaff]=useState<StaffSession>()
 const [signIn,setSignIn]=useState(false)
 const [credential,setCredential]=useState('')
 const [passwordSignIn,setPasswordSignIn]=useState(false)
 const [staffId,setStaffId]=useState('')
 const [query,setQuery]=useState('')
 const [filter,setFilter]=useState('')
 const [modal,setModal]=useState<Modal>()
 const readAt=state.noticeReadThrough??0
 const requestVersion=useRef(0)
 const receive=useCallback((snapshot:Snapshot)=>{
  requestVersion.current++
  setState(snapshot)
  setOnline(true)
 },[])
 useLive(signIn?undefined:'admin/live',staffToken||undefined,receive,setConnected)
 const refresh=useCallback(async()=>{
  const version=++requestVersion.current
  try{
   const [snapshot,session]=await Promise.all([api<Snapshot>('admin/state'),staffToken&&!staff?api<StaffSession>('admin/staff-session'):undefined])
   if(version===requestVersion.current){setState(snapshot);setOnline(true)}
   if(session)setStaff(session)
  }catch(error){
   if(version===requestVersion.current)setOnline(false)
   if(error instanceof ApiError&&error.status===401)setSignIn(true)
  }
 },[staff,staffToken])
 useEffect(()=>{if(!signIn){void refresh();const timer=setInterval(refresh,1500);return()=>clearInterval(timer)}},[refresh,signIn])
 useEffect(()=>{document.documentElement.dir=ar?'rtl':'ltr';document.documentElement.lang=ar?'ar':'en';localStorage.setItem('alalamia.lang',ar?'ar':'en')},[ar])
 useEffect(()=>{
  const change=()=>{setPage(fromHash());setNav(false);setQuery('');setFilter('');setError('')}
  window.addEventListener('hashchange',change)
  return()=>window.removeEventListener('hashchange',change)
 },[])
 const go=(p:Page)=>{location.hash=p;setNav(false)}
 async function authenticate(event:FormEvent){
  event.preventDefault();setError('')
  try{
   let token=credential.trim()
   if(passwordSignIn){
    const deviceId=sessionStorage.getItem('alalamia.staff.device')??crypto.randomUUID()
    sessionStorage.setItem('alalamia.staff.device',deviceId)
    const result=await api<{accessToken:string}>('admin/auth/login',json({staffId:staffId.trim(),password:credential,deviceId}))
    token=result.accessToken
   }
   if(!/^[A-Za-z0-9._~-]+$/.test(token))throw Error(t('Invalid staff token format','تنسيق رمز الموظف غير صالح'))
   const session=await api<StaffSession>('admin/staff-session',{headers:{Authorization:'Bearer '+token}})
   sessionStorage.setItem('alalamia.staff',token)
   if(passwordSignIn)sessionStorage.setItem('alalamia.staff.session','1')
   else sessionStorage.removeItem('alalamia.staff.session')
   setState(blank);setStaffToken(token);setStaff(session);setCredential('');setSignIn(false);go('overview')
  }catch(error){setError((error as Error).message)}
 }
 async function staffSignIn(){
  if(sessionStorage.getItem('alalamia.staff.session')){
   try{await api('admin/auth/logout',json({}))}
   catch(error){
    if(!(error instanceof ApiError&&error.status===401)){setError((error as Error).message);return}
   }
  }
  requestVersion.current++
  sessionStorage.removeItem('alalamia.staff.session')
  sessionStorage.removeItem('alalamia.staff');setStaffToken('');setStaff(undefined);setState(blank);setModal(undefined);setError('');setSignIn(true)
 }
 const mutate=useCallback(async(path:string,data:Data,method='POST')=>{await api('admin/'+path,json(data,method));await refresh()},[refresh])
 async function quick(path:string,data:Data,method='POST'){
  setError('')
  try{await mutate(path,data,method)}catch(e){setError((e as Error).message)}
 }
 const match=(...v:unknown[])=>v.join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
 const empty=t('No records match this view.','لا توجد سجلات مطابقة.')
 const name=t('Name','الاسم'),zone=t('Zone','المنطقة'),rider=t('Rider','المندوب'),actions=t('Actions','الإجراءات'),statusLabel=t('Status','الحالة')
 const riderName=(id?:string)=>state.riders.find(r=>r.id===id)?.name??id??'—'
 const restaurantName=(id:string)=>state.restaurants.find(r=>r.id===id)?.name??id
 const zoneName=(id:string)=>state.zones.find(z=>z.id===id)?.name??id
 const confirm=(title:string,detail:string,submit:Modal['submit'])=>setModal({title,detail,submit,danger:true})
 const remove=(resource:string,id:string,label:string)=>confirm(t('Delete','حذف')+' · '+label,t('Permanently remove this record?','هل تريد حذف هذا السجل نهائياً؟'),()=>mutate(resource+'/'+id,{},'DELETE'))
 const editButtons=(onEdit:()=>void,onDelete:()=>void)=><><button className="btn" onClick={onEdit}>{t('Edit','تعديل')}</button><button className="btn danger" onClick={onDelete}>{t('Delete','حذف')}</button></>
 const add=(label:string,action:()=>void)=><button className="btn primary" onClick={action}><Plus size={16}/>{label}</button>
 const search=(opts?:Option[])=><div className="line"><label className="search"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} aria-label={t('Search','بحث')} placeholder={t('Search records…','ابحث في السجلات…')}/></label>{opts&&<select value={filter} onChange={e=>setFilter(e.target.value)} aria-label={t('Filter status','تصفية الحالة')}><option value="">{t('All statuses','كل الحالات')}</option>{opts.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>}</div>
 const riderOptions=state.riders.map(r=>({value:r.id,label:r.name}))
 const zoneOptions=state.zones.map(z=>({value:z.id,label:z.name}))
 function entity(resource:'riders'|'restaurants',record?:Data){
  const isRider=resource==='riders',id=record?.id
  const fields=[field('name',name),field('zone',zone,'select',zoneOptions)]
  if(isRider)fields.push(
   field('username',t('App username','اسم المستخدم للتطبيق'),undefined,undefined,true),
   field('password',t('App password (visible to admin)','كلمة المرور للتطبيق (ظاهرة للإدارة)'),undefined,undefined,true),
   field('phone',t('Phone','رقم الهاتف'),undefined,undefined,true),
   field('active',t('Active','نشط'),'checkbox'),
   field('available',t('Available','متاح'),'checkbox'),
   field('debtLimit',t('Debt limit (EGP)','حد العهدة (ج)'),'number')
  )
  else fields.push(
   field('phone',t('Restaurant phone (for rider calls)','رقم هاتف المطعم (لاتصال المندوب)'),undefined,undefined,true),
   field('username',t('Portal username (optional)','اسم المستخدم لبوابة المطعم (اختياري)'),undefined,undefined,true),
   field('password',t('Portal password (visible to admin)','كلمة مرور بوابة المطعم (ظاهرة للإدارة)'),undefined,undefined,true),
   field('companySharePercent',t('Company share of delivery (%)','نسبة الشركة من التوصيل (%)'),'number',undefined,true),
   field('riderSharePercent',t('Rider share of delivery (%)','نسبة المندوب من التوصيل (%)'),'number',undefined,true),
   field('baseIncludedKm',t('Included base km','الكيلومترات المشمولة في سعر التوصيل'),'number',undefined,true),
   field('extraKmFee',t('Extra km fee inside zone (EGP/km)','سعر كل كيلو زيادة داخل الزون (ج)'),'number',undefined,true),
   field('outOfZoneKmFee',t('Out-of-zone km fee (EGP/km)','سعر كل كيلو خارج الزون (ج)'),'number',undefined,true),
   field('extraDeliveryMinutes',t('Extra delivery buffer (minutes)','دقائق إضافية لوقت التوصيل (مثلاً 5 د)'),'number',undefined,true)
  )
  const label=isRider?rider:t('Restaurant','المطعم')
  const defaults=isRider
   ?{active:true,available:true,debtLimit:500,zone:zoneOptions[0]?.value,...record,password:String(record?.visiblePassword??'')}
   :{companySharePercent:30,riderSharePercent:70,baseIncludedKm:3,extraKmFee:0,outOfZoneKmFee:0,extraDeliveryMinutes:5,zone:zoneOptions[0]?.value,...record,password:String(record?.visiblePassword??'')}
  setModal({title:(id?t('Edit','تعديل'):t('Add','إضافة'))+' · '+label,fields,restaurantLocation:!isRider,values:defaults,submit:data=>mutate(resource+(id?'/'+id:''),data,id?'PUT':'POST')})
 }
 const revenue=t('Revenue','الإيرادات'),expenses=t('Expenses','المصروفات'),profit=t('Net profit','صافي الربح')
 const metric=(label:string,value:ReactNode,Icon:typeof Bike)=><article className="panel stack metric" key={label}><div className="line spread"><span className="small muted">{label}</span><Icon/></div><strong>{value}</strong></article>
 const report=financialReport(state.finance?.journal??[])
 const financial={revenue:report.revenueMinor/100,expenses:(report.expenseMinor+report.riderExpenseMinor)/100,profit:report.netMinor/100}
 const financeVisible=staff?.financeRead??!staffToken
 const can=(area:Parameters<typeof staffCan>[1])=>!staffToken||staffCan(staff?.role,area)
 const finance=<div className="cards">{metric(revenue,money(financial.revenue,locale),Wallet)}{metric(expenses,money(financial.expenses,locale),Receipt)}{metric(profit,money(financial.profit,locale),ChartNoAxesCombined)}</div>
 const delivered=state.orders.filter(o=>o.status==='delivered')
 const now=Date.now()
 const onlineRiders=state.riders.filter(r=>riderOnline(r,now))
 const debtLimited=state.riders.filter(r=>state.debtLimitedRiders?.includes(r.id)??walletDetails(state,r.id).remainingMinor===0)
 const availableRiders=onlineRiders.filter(r=>r.active&&r.available&&onShift(state,r.id)&&insideZone(r,state.zones.find(zone=>zone.id===r.zone))&&!debtLimited.includes(r)&&!state.orders.some(order=>!finished(order)&&(order.riderId===r.id||order.offer?.riderId===r.id&&order.offer.expires>now)))
 const available=availableRiders.length
 const activeDeliveries=state.orders.filter(order=>order.status==='assigned'||order.status==='picked_up')
 const dayKey=(d:Date)=>d.toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'})
 const orderStatus=(o:Order)=><Tag tone={o.status==='delivered'?'good':o.status==='queued'?'warn':''}>{t(status[o.status][0],status[o.status][1])}</Tag>
 const statusOptions=Object.entries(status).map(([value,[en,arabic]])=>({value,label:t(en,arabic)}))
 const filteredOrders=state.orders.slice().reverse().filter(o=>match(o.id,restaurantName(o.restaurantId),riderName(o.riderId??o.offer?.riderId),...status[o.status])&&(!filter||o.status===filter))
 const notices=[
  ...(state.notices??[]).map(e=>({...e,order:e.reference,label:{
   waiting_rider:t('Waiting for a rider','بانتظار مندوب'),late_pickup:t('Late pickup','تأخر الاستلام'),
   late_delivery:t('Late delivery','تأخر التسليم'),wallet_limit:t('Rider debt limit reached','بلغ المندوب حد الدين'),
   receipt_review:t('Receipt requires review','إيصال يتطلب المراجعة'),settlement_pending:t('Settlement pending','تسوية قيد المراجعة'),
   settlement_approved:t('Settlement approved','تم اعتماد التسوية'),finance_unconfigured:t('Delivery requires financial reconciliation','توصيل يتطلب مطابقة مالية'),
   finance_pending:t('Delivery financial posting pending','ترحيل التوصيل المالي معلق')
  }[e.kind]})),
  ...state.orders.flatMap(o=>o.events.map((e,i)=>({...e,id:o.id+'-'+i,order:o.id,label:e.kind==='accepted'?t('Accepted','تم القبول'):e.kind==='rejected'?t('Rejected','تم الرفض'):t('Timed out','انتهت المهلة')}))),
  ...(state.trackingEvents??[]).map(e=>({...e,order:e.orderId??e.zoneId,label:trackingEventLabel(e.kind,t)+(e.duration===undefined?'':' · '+Math.round(e.duration/1000)+' s')}))
 ].sort((a,b)=>b.at-a.at)
 const unread=notices.filter(e=>e.at>readAt).length
 const selected=pages.find(p=>p[0]===page)!
 const title=t(selected[1],selected[2])
 const mins=(value?:number)=>value===undefined?'—':(value/60000).toFixed(1)+' '+t('min','د')
 const orderTable=(orders:Order[])=><Table empty={empty} headers={[t('Order','الطلب'),t('Restaurant','المطعم'),statusLabel,rider,t('Distance (Plan / Actual)','المسافة (مخطط / فعلي)'),t('Created','الإنشاء'),t('Pickup','الاستلام'),t('Delivery','التسليم'),t('ETA / actual','المتوقع / الفعلي'),actions]} rows={orders.map(o=>({id:o.id,cells:[<span title={o.id}>{o.id.slice(0,16)}</span>,restaurantName(o.restaurantId),orderStatus(o),riderName(o.riderId??o.offer?.riderId),<div className="stack" style={{gap:2}}><span dir="ltr" className="small"><strong>{o.distanceKm!==undefined?`${o.distanceKm} km`:'—'}</strong>{` / ${o.actualDistanceKm??0} km`}</span>{o.outOfZoneDelivery&&<Tag tone="warn">{t('Out of zone','خارج الزون')}</Tag>}</div>,date(o.created),date(o.pickedUp),date(o.delivered),mins(o.estimate)+' / '+mins(o.actual),!can('dispatch')||finished(o)||o.status==='picked_up'?'—':<button className="btn danger" onClick={()=>setModal({title:t('Cancel order','إلغاء الطلب'),fields:[field('reason',t('Reason','السبب'))],submit:data=>mutate('cancel-order/'+o.id,data)})}>{t('Cancel order','إلغاء الطلب')}</button>]}))}/>
 const chart=(data:{label:string;value:number}[],label:string,integer=false)=><div className="chart" dir="ltr"><ResponsiveContainer width="100%" height={220}><BarChart data={data}><CartesianGrid vertical={false} stroke="#e6edf7"/><XAxis dataKey="label" tickLine={false}/><YAxis allowDecimals={!integer} tickLine={false}/><Tooltip/><Bar dataKey="value" name={label} fill="#2676ed" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></div>
 function render(){
  if(!financeVisible&&['wallets','accounts','profit'].includes(page))return <p>{t('Finance access required','يلزم تصريح مالي')}</p>
  switch(page){
   case 'overview':{
    const graph=Array.from({length:7},(_,i)=>{
     const day=new Date(Date.now()-(6-i)*86400000)
     return {label:day.toLocaleDateString(locale,{weekday:'short',timeZone:'Africa/Cairo'}),value:state.orders.filter(o=>dayKey(new Date(o.created))===dayKey(day)).length}
    })
    return <><section className="hero stack"><span className="eyebrow">{t('Dispatch control center','مركز التحكم في التوصيل')}</span><h2>{t('Delivery at a glance','التوصيل في لمحة')}</h2><p>{t('Monitor delivery activity and check rider availability.','تابع نشاط التوصيل وتوفر المندوبين.')}</p><div><button className="btn" onClick={()=>go('live')}>{t('Open live operations','فتح العمليات المباشرة')}</button></div><Bike className="hero-art" aria-hidden="true"/></section>
    <div className="cards">{metric(t('Orders today','طلبات اليوم'),state.orders.filter(o=>dayKey(new Date(o.created))===dayKey(new Date(now))).length,Package)}{metric(t('Pending orders','الطلبات المعلقة'),state.orders.filter(o=>o.status==='queued'||o.status==='offered').length,Package)}{metric(t('Active deliveries','الطلبات النشطة'),activeDeliveries.length,Activity)}{metric(t('Completed deliveries','الطلبات المكتملة'),delivered.length,Package)}{metric(t('Cancelled orders','الطلبات الملغاة'),state.orders.filter(o=>o.status==='cancelled').length,Package)}{metric(t('Available riders','المندوبون المتاحون'),available,Bike)}{metric(t('Online riders','المندوبون المتصلون'),onlineRiders.length,Bike)}{metric(t('Offline riders','المندوبون غير المتصلين'),state.riders.length-onlineRiders.length,Bike)}{metric(t('Busy riders','المندوبون المشغولون'),new Set(activeDeliveries.map(o=>o.riderId)).size,Bike)}{metric(t('Riders at debt limit','المندوبون عند حد الدين'),debtLimited.length,Wallet)}</div>
    {financeVisible&&<><div className="cards">{metric(t('Customer cash collected','النقد المحصل'),money(accountBalance(report.journal.filter(e=>e.kind==='collection'),'rider_cash')/100,locale),Wallet)}{metric(t('Outstanding rider cash','النقد لدى المندوبين'),money(accountBalance(report.journal,'rider_cash')/100,locale),Wallet)}{metric(t('Restaurant payables','مستحقات المطاعم'),money(-accountBalance(report.journal,'restaurant_payable')/100,locale),Wallet)}{metric(t('Rider payables','مستحقات المندوبين'),money(-accountBalance(report.journal,'rider_payable')/100,locale),Wallet)}{metric(t('Operating expenses','المصروفات التشغيلية'),money(report.expenseMinor/100,locale),Receipt)}{metric(t('Gross profit','إجمالي الربح'),money(report.grossMinor/100,locale),ChartNoAxesCombined)}</div>{finance}</>}
    <div className="overview-grid"><section className="panel stack"><div className="line spread"><h2>{t('Delivery volume','حجم التوصيل')}</h2><Tag>{t('Last 7 days','آخر ٧ أيام')}</Tag></div>{chart(graph,t('Orders','الطلبات'),true)}</section><section className="panel stack"><h2>{t('Fleet status','حالة الأسطول')}</h2>{[[t('Available','متاح'),available],[t('Unavailable','غير متاح'),state.riders.filter(r=>r.active).length-available],[t('Suspended','موقوف'),state.riders.filter(r=>!r.active).length]].map(([label,n])=><div className="line spread divider" key={label}><span>{label}</span><strong>{n}</strong></div>)}<button className="btn" onClick={()=>go('riders')}>{t('Manage riders','إدارة المندوبين')}</button></section></div>
    <section className="panel stack"><div className="line spread"><h2>{t('Recent orders','الطلبات الأخيرة')}</h2><button className="btn" onClick={()=>go('orders')}>{t('View all orders','عرض جميع الطلبات')}</button></div>{orderTable(state.orders.slice(-5).reverse())}</section></>
   }
   case 'orders':return <section className="panel stack">{search(statusOptions)}{orderTable(filteredOrders)}</section>
   case 'live':return <><LiveTracking state={state} t={t} locale={locale} act={mutate} connected={connected} canSimulate={can('operations')} financeVisible={financeVisible}/>
   {state.simulator&&<DispatchDiagnostics orders={state.orders} restaurants={state.restaurants} t={t} locale={locale}/>}
   <section className="panel stack"><div className="line spread"><h2>{t('Dispatch queue','قائمة التوزيع')}</h2>{state.simulator&&<Tag tone="warn">{t('Development rider simulator','محاكي المندوب للتطوير')}</Tag>}</div>{search(statusOptions)}{!filteredOrders.length&&<p className="empty">{empty}</p>}{filteredOrders.map(o=><article className="stack divider" key={o.id}><div className="line spread"><strong className="wrap-id">{o.id}</strong>{orderStatus(o)}</div><div className="small muted">{restaurantName(o.restaurantId)} · {riderName(o.riderId??o.offer?.riderId)}</div>
   {o.offer&&<span className="small">{t('Offer expires in','ينتهي العرض خلال')} {Math.max(0,Math.ceil((o.offer.expires-Date.now())/1000))}s</span>}
   {state.simulator&&can('operations')&&<div className="line">{(o.offer?['accept','reject']:o.status==='assigned'?['pickup']:o.status==='picked_up'&&!o.returnTrip&&(!o.finance?.codMinor||o.finance.collectedAt!==undefined)?['deliver']:[]).map(action=><button className={'btn '+(action==='reject'?'danger':'primary')} key={action} onClick={()=>void quick('simulate/'+o.id,{action,riderId:o.offer?.riderId})}>{({accept:t('Accept','قبول'),reject:t('Reject','رفض'),pickup:t('Confirm pickup','تأكيد الاستلام'),deliver:t('Confirm delivery','تأكيد التسليم')})[action]}</button>)}</div>}
   </article>)}</section></>
   case 'riders':{
    const options=[{value:'available',label:t('Available','متاح')},{value:'unavailable',label:t('Unavailable','غير متاح')},{value:'suspended',label:t('Suspended','موقوف')}]
    return <section className="panel stack"><div className="line spread">{search(options)}{can('operations')&&add(t('Add rider','إضافة مندوب'),()=>entity('riders'))}</div><Table empty={empty} headers={['ID',name,t('Username','المستخدم'),t('Password','كلمة المرور'),zone,statusLabel,t('Earnings','الأرباح'),t('Total km','المسافة'),t('Delivered','التسليمات'),actions]} rows={state.riders.flatMap(r=>{
     const key=r.active?availableRiders.includes(r)?'available':'unavailable':'suspended'
     if(!match(r.id,r.name,r.username,zoneName(r.zone))||(filter&&key!==filter))return []
     const done=delivered.filter(o=>o.riderId===r.id)
     const wd=walletDetails(state,r.id)
     const totalKm=Number(done.reduce((sum,o)=>sum+(o.actualDistanceKm||o.distanceKm||0),0).toFixed(1))
     return [{id:r.id,cells:[r.id,r.name,<code dir="ltr">{r.username??r.id}</code>,<code dir="ltr" style={{background:'#f1f5f9',padding:'2px 7px',borderRadius:6}}>{r.visiblePassword??'123456'}</code>,zoneName(r.zone),<Tag tone={r.active?availableRiders.includes(r)?'good':'':'warn'}>{options.find(x=>x.value===key)?.label}</Tag>,<strong style={{color:'#15803d'}}>{money(wd.earningsMinor/100,locale)}</strong>,<code dir="ltr">{totalKm} km</code>,done.length,can('operations')?<div className="line">{editButtons(()=>entity('riders',r),()=>remove('riders',r.id,r.name))}<button className="btn" onClick={()=>r.active?confirm(t('Suspend rider','إيقاف المندوب'),r.name,()=>mutate('riders/'+r.id,{...r,active:false},'PUT')):void quick('riders/'+r.id,{...r,active:true,available:true},'PUT')}>{r.active?t('Suspend','إيقاف'):t('Activate','تنشيط')}</button></div>:'—']}]
    })}/></section>
   }
   case 'restaurants':return <section className="panel stack"><div className="line spread">{search()}{can('accounts')&&add(t('Add restaurant','إضافة مطعم'),()=>entity('restaurants'))}</div><Table empty={empty} headers={['ID',name,t('Username','المستخدم'),t('Password','كلمة المرور'),t('Phone','الهاتف'),t('Split (Co/Rider)','النسبة (شركة/مندوب)'),t('KM Pricing','تسعير الكيلو'),zone,actions]} rows={state.restaurants.filter(x=>match(x.id,x.name,x.username,x.phone,zoneName(x.zone))).map(x=>({id:x.id,cells:[x.id,<div className="line">{x.logo&&<img src={x.logo} alt={x.name} className="table-rest-logo"/>}<strong>{x.name}</strong></div>,x.username?<code dir="ltr">{x.username}</code>:'—',x.visiblePassword?<code dir="ltr" style={{background:'#f1f5f9',padding:'2px 7px',borderRadius:6}}>{x.visiblePassword}</code>:'—',x.phone?<code dir="ltr">{x.phone}</code>:'—',<Tag>{`${x.companySharePercent??(x.riderSharePercent!==undefined?100-x.riderSharePercent:30)}% / ${x.riderSharePercent??(x.companySharePercent!==undefined?100-x.companySharePercent:70)}%`}</Tag>,<span className="small muted">{`${x.baseIncludedKm??0}كم · +${x.extraKmFee??0}ج / برا ${x.outOfZoneKmFee??0}ج`}</span>,zoneName(x.zone),can('accounts')?<div className="line">{editButtons(()=>entity('restaurants',x),()=>remove('restaurants',x.id,x.name))}<button className="btn" onClick={()=>void api<{token:string}>('admin/access/'+x.id).then(result=>{setModal({title:t('Restaurant access code','رمز دخول المطعم'),detail:result.token})}).catch(e=>setError(e.message))}>{t('Access code','رمز الدخول')}</button></div>:'—']}))}/></section>
   case 'zones':return <>{zoneEditor&&<ZoneEditor key={zoneEditor.zone?.id??'new'} zone={zoneEditor.zone} t={t} save={mutate} cancel={()=>setZoneEditor(undefined)}/>}<section className="panel stack"><div className="line spread">{search()}{can('operations')&&add(t('Draw zone','رسم منطقة'),()=>setZoneEditor({}))}</div><Table empty={empty} headers={['ID',name,statusLabel,t('Vertices','النقاط'),t('Riders','المندوبون'),t('Restaurants','المطاعم'),actions]} rows={state.zones.filter(x=>match(x.id,x.name)).map(x=>({id:x.id,cells:[x.id,x.name,<Tag tone={x.active===false?'warn':'good'}>{x.active===false?t('Inactive','غير نشطة'):t('Active','نشطة')}</Tag>,x.polygon.length,state.riders.filter(r=>r.zone===x.id).length,state.restaurants.filter(r=>r.zone===x.id).length,can('operations')?<div className="line">{editButtons(()=>setZoneEditor({zone:x}),()=>remove('zones',x.id,x.name))}</div>:'—']}))}/></section></>
   case 'shifts':return <section className="panel stack"><div className="line spread">{search()}{can('dispatch')&&add(t('Start shift','بدء وردية'),()=>setModal({title:t('Start shift','بدء وردية'),fields:[field('riderId',rider,'select',riderOptions)],submit:data=>mutate('shifts',{...data,action:'start'})}))}</div><Table empty={empty} headers={[rider,t('Start','البداية'),t('End','النهاية'),actions]} rows={state.shifts.slice().reverse().filter(x=>match(x.riderId,riderName(x.riderId))).map(x=>({id:x.id,cells:[riderName(x.riderId),date(x.start),date(x.end),x.end||!can('dispatch')?'—':<button className="btn" onClick={()=>confirm(t('End shift','إنهاء الوردية'),riderName(x.riderId),()=>mutate('shifts',{riderId:x.riderId,action:'end'}))}>{t('End shift','إنهاء الوردية')}</button>]}))}/></section>
   case 'wallets':
   case 'accounts':{
    const isWallet=page==='wallets'
    const pendingSettlements=(state.finance?.requests??[]).filter(req=>req.kind==='remittance'&&(req.status==='pending'||req.status==='approved'))
    return <>{isWallet?<>
     {pendingSettlements.length>0&&<section className="panel stack">
      <div className="line spread"><h2>{t('Pending settlement requests','طلبات تسوية العهدة المعلقة')}</h2><Tag tone="warn">{pendingSettlements.length}</Tag></div>
      <Table empty={empty} headers={[rider,t('Amount','المبلغ'),t('Requested at','وقت الطلب'),statusLabel,actions]} rows={pendingSettlements.slice().reverse().map(req=>({
       id:req.id,
       cells:[
        riderName(req.partyId),
        <strong>{money(req.minor/100,locale)}</strong>,
        date(req.created),
        <Tag tone="warn">{req.status==='approved'?t('Approved','تمت الموافقة'):t('Pending','قيد المراجعة')}</Tag>,
        <div className="line">
         <button className="btn primary" onClick={()=>confirm(t('Confirm settlement','تأكيد تسوية العهدة'),`${riderName(req.partyId)} · ${money(req.minor/100,locale)}`,()=>mutate('settle-rider/'+req.partyId,{requestId:req.id,action:'confirm'}))}>{t('Confirm settlement','تأكيد التسوية')}</button>
         <button className="btn danger" onClick={()=>confirm(t('Reject settlement','رفض طلب التسوية'),`${riderName(req.partyId)} · ${money(req.minor/100,locale)}`,()=>mutate('settle-rider/'+req.partyId,{requestId:req.id,action:'reject'}))}>{t('Reject','رفض')}</button>
        </div>
       ]
      }))}/>
     </section>}
     <section className="panel stack">
      <h2>{t('Rider balances & settlements','أرصدة وعهدة المندوبين')}</h2>
      <Table empty={empty} headers={[rider,t('Cash held','العهدة (النقد)'),t('Earnings payable','الأرباح المستحقة'),t('Debt limit','حد العهدة'),t('Remaining capacity','الحد المتبقي'),actions]} rows={state.riders.map(r=>{
       const balance=walletDetails(state,r.id)
       const pending=pendingSettlements.find(req=>req.partyId===r.id)
       return {id:r.id,cells:[
        r.name,
        <strong style={{color:balance.remainingMinor===0?'#b91c1c':undefined}}>{money(balance.cashMinor/100,locale)}</strong>,
        money(balance.earningsMinor/100,locale),
        money(r.debtLimit,locale),
        <Tag tone={balance.remainingMinor===0?'warn':'good'}>{money(balance.remainingMinor/100,locale)}</Tag>,
        pending
         ?<button className="btn primary" onClick={()=>confirm(t('Confirm settlement','تأكيد تسوية العهدة'),`${r.name} · ${money(pending.minor/100,locale)}`,()=>mutate('settle-rider/'+r.id,{requestId:pending.id,action:'confirm'}))}>{t('Confirm settlement','تأكيد التسوية')}</button>
         :balance.cashMinor>0
          ?<button className="btn" onClick={()=>confirm(t('Settle cash balance','تسوية عهدة المندوب'),`${r.name} · ${money(balance.cashMinor/100,locale)}`,()=>mutate('settle-rider/'+r.id,{action:'confirm'}))}>{t('Settle cash','تسوية العهدة')}</button>
          :'—'
       ]}
      })}/>
     </section>
    </>:<>{finance}<FinanceDesk state={state} locale={locale} t={t} staff={staff}/></>}
    <section className="panel stack"><h2>{t('Legacy records for reconciliation','السجلات السابقة للمطابقة')}</h2>{search()}
    <Table empty={empty} headers={[t('Date','التاريخ'),t('Type','النوع'),t('Description','الوصف'),t('Amount','المبلغ')]} rows={state.entries.slice().reverse().filter(e=>(isWallet?e.kind==='wallet':e.kind!=='wallet')&&match(e.note,e.amount,e.kind,riderName(e.riderId))).map(e=>({id:e.id,cells:[date(e.at),e.kind==='wallet'?riderName(e.riderId):e.kind==='expense'?expenses:revenue,e.note,money(e.amount,locale)]}))}/></section></>
   }
   case 'profit':return <>{finance}<section className="panel stack"><h2>{t('Financial summary','الملخص المالي')}</h2>{chart([{label:revenue,value:financial.revenue},{label:expenses,value:financial.expenses},{label:profit,value:financial.profit}],'EGP')}</section></>
   case 'customers':{
    const allCustomers=(state.customers??[]).slice().sort((a,b)=>b.lastOrderAt-a.lastOrderAt).filter(c=>match(c.name,c.phone,c.address,restaurantName(c.restaurantId)))
    function exportCustomersCsv(){
     const esc=(v:string)=>'"'+v.replaceAll('"','""')+'"'
     const lines=[
      ['Name','Phone','Address','Restaurant','Orders','Maps Link','Last Order'].join(','),
      ...allCustomers.map(c=>[esc(c.name),esc(c.phone),esc(c.address),esc(restaurantName(c.restaurantId)),String(c.orderCount),esc(c.mapsLink??''),esc(new Date(c.lastOrderAt).toISOString())].join(','))
     ]
     const blob=new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'})
     const u=URL.createObjectURL(blob)
     const a=document.createElement('a');a.href=u;a.download='alalamia-customers.csv';a.click()
     setTimeout(()=>URL.revokeObjectURL(u),1000)
    }
    return <>
     <section className="panel stack">
      <div className="line spread">
       <div><h2>{t('Customers directory (all restaurants)','قاعدة بيانات العملاء (كل المطاعم)')}</h2><p className="small muted">{t('Automatically saved from every manual and receipt order','يُحفظ تلقائياً من كل طلب يدوي أو بإيصال')}</p></div>
       <div className="line">
        {search()}
        <button className="btn primary" disabled={!allCustomers.length} onClick={exportCustomersCsv}>{t('Export CSV','تصدير CSV')}</button>
       </div>
      </div>
      <Table empty={empty} headers={[name,t('Phone','الهاتف'),t('Address','العنوان'),t('Restaurant','المطعم'),t('Orders','الطلبات'),t('Last order','آخر طلب'),t('Location','الموقع')]} rows={allCustomers.map(c=>({
       id:c.id,
       cells:[
        <strong>{c.name}</strong>,
        <code dir="ltr">{c.phone}</code>,
        <span style={{whiteSpace:'normal',maxWidth:260,display:'inline-block'}}>{c.address}</span>,
        restaurantName(c.restaurantId),
        <Tag tone="good">{c.orderCount}</Tag>,
        date(c.lastOrderAt),
        c.mapsLink?<a className="btn" href={c.mapsLink} target="_blank" rel="noreferrer">{t('Maps','الخريطة')}</a>:c.location?<a className="btn" href={`https://www.google.com/maps?q=${c.location.lat},${c.location.lng}`} target="_blank" rel="noreferrer">{t('Maps','الخريطة')}</a>:'—'
       ]
      }))}/>
     </section>
     <CustomerCenter t={t} locale={locale} restaurants={state.restaurants} staffReview={staff?.review}/>
    </>
   }
   case 'notifications':{
    const openNotice=(n:{kind:string;order:string;riderId?:string})=>{
     const k=n.kind
     let target:Page='orders'
     let q=n.order
     if(['wallet_limit','settlement_pending','settlement_approved'].includes(k)){target='wallets';q=n.riderId?riderName(n.riderId):''}
     else if(['finance_unconfigured','finance_pending'].includes(k)){target='accounts';q=''}
     else if(k==='receipt_review'){target='customers';q=''}
     else if(['zone_exit','zone_entry','stale','offline','online','return_required'].includes(k)){target='live';q=''}
     location.hash=target
     setPage(target)
     setTimeout(()=>{if(q)setQuery(q)},60)
    }
    return <section className="panel stack"><div className="line spread">{search()}<button className="btn" disabled={!unread||!can('dispatch')} onClick={()=>void quick('notices/read',{})}>{t('Mark all as read','تحديد الكل كمقروء')}</button></div><Table empty={empty} headers={[t('Time','الوقت'),t('Event','الحدث'),rider,t('Reference','المرجع'),actions]} rows={notices.filter(x=>match(x.order,x.label,x.kind,x.riderId,riderName(x.riderId))).map(x=>({id:x.id,cells:[date(x.at),<Tag tone={x.at>readAt?'warn':''}>{x.label}</Tag>,riderName(x.riderId),x.order,<button className="btn primary" style={{padding:'5px 12px',fontSize:'.8rem'}} onClick={()=>openNotice(x)}>{t('Open','فتح')}</button>]}))}/></section>
   }
   case 'settings':{
    const ops=state.opsSettings??{deliveryGeofenceMeters:250,enforceDeliveryGeofence:true,pickupGeofenceMeters:250,enforcePickupGeofence:true}
    return <div className="stack">
     <section className="panel stack"><h2>{t('Workspace preferences','تفضيلات مساحة العمل')}</h2><label>{t('Display language','لغة العرض')}<select value={ar?'ar':'en'} onChange={e=>setAr(e.target.value==='ar')}><option value="en">English</option><option value="ar">العربية</option></select></label>{staff&&<p>{staff.role}</p>}<div><button className="btn" onClick={staffSignIn}>{staff?t('Sign out','تسجيل الخروج'):t('Staff sign-in','دخول الموظفين')}</button></div></section>
     {can('operations')&&<section className="panel stack">
      <h2>{t('Delivery & Pickup Geofence Controls','التحكم في نطاق الاستلام والتسليم (Geofence)')}</h2>
      <p className="small muted">{t('Prevent couriers from marking an order delivered unless they are within the configured radius of the customer.','منع المندوب من الضغط على «تم التسليم» إلا إذا كان داخل المسافة المحددة من العميل (افتراضي ٢٥٠ متر).')}</p>
      <div className="fields">
       <label>{t('Delivery radius from customer (meters)','نطاق التسليم من العميل (بالمتر)')}
        <input type="number" min={20} max={5000} defaultValue={ops.deliveryGeofenceMeters??250} onBlur={e=>void quick('ops-settings',{deliveryGeofenceMeters:Number(e.target.value)},'PUT')}/>
       </label>
       <label className="line" style={{alignSelf:'end',paddingBottom:10}}>
        <input type="checkbox" checked={Boolean(ops.enforceDeliveryGeofence)} onChange={e=>void quick('ops-settings',{enforceDeliveryGeofence:e.target.checked},'PUT')}/>
        {t('Enforce customer proximity on delivery','إلزام القرب من العميل عند التسليم')}
       </label>
       <label>{t('Pickup radius from restaurant (meters)','نطاق الاستلام من المطعم (بالمتر)')}
        <input type="number" min={20} max={5000} defaultValue={ops.pickupGeofenceMeters??250} onBlur={e=>void quick('ops-settings',{pickupGeofenceMeters:Number(e.target.value)},'PUT')}/>
       </label>
       <label className="line" style={{alignSelf:'end',paddingBottom:10}}>
        <input type="checkbox" checked={Boolean(ops.enforcePickupGeofence)} onChange={e=>void quick('ops-settings',{enforcePickupGeofence:e.target.checked},'PUT')}/>
        {t('Enforce restaurant proximity on pickup','إلزام القرب من المطعم عند الاستلام')}
       </label>
      </div>
     </section>}
    </div>
   }
  }
 }
 if(signIn)return <main className="content stack"><section className="panel stack"><div className="line"><img src="./logo.png" alt="Alalamia Express" className="login-logo"/><h1>{t('Staff sign-in','دخول الموظفين')}</h1></div>
  {error&&<p className="error" role="alert">{error}</p>}
  <form className="stack" onSubmit={authenticate}>
   {passwordSignIn&&<label>{t('Staff ID','معرف الموظف')}<input value={staffId} onChange={event=>setStaffId(event.target.value)} required autoComplete="username"/></label>}
   <label>{passwordSignIn?t('Password','كلمة المرور'):t('Staff access token','رمز وصول الموظف')}<input type="password" value={credential} onChange={event=>setCredential(event.target.value)} required autoComplete={passwordSignIn?'current-password':'off'}/></label>
   <button className="btn primary">{t('Sign in','دخول')}</button>
  </form>
  <div><button className="btn" onClick={()=>{setPasswordSignIn(value=>!value);setCredential('');setError('')}}>{passwordSignIn?t('Use access token','استخدم رمز الوصول'):t('Use staff password','استخدم كلمة مرور الموظف')}</button></div>
 </section></main>
 return <div className="shell"><aside id="sidebar" className={'sidebar '+(nav?'opened':'')}><div className="brand line"><span className="brandmark"><img src="./logo.png" alt="Alalamia Express"/></span><div><strong>Alalamia Express</strong><p>{t('Dispatch Operations','عمليات التوصيل')}</p></div></div><nav aria-label={t('Operations navigation','التنقل بين العمليات')}>{pages.filter(([id])=>financeVisible||!['wallets','accounts','profit'].includes(id)).map(([id,en,arabic,Icon])=><a href={'#'+id} key={id} aria-current={page===id?'page':undefined} onClick={()=>setNav(false)}><Icon size={17}/><span>{t(en,arabic)}</span>{id==='notifications'&&unread>0&&<b>{unread}</b>}</a>)}</nav><div className="sidebar-foot"><span/>{t('Local development workspace','مساحة تطوير محلية')}</div></aside>
 {nav&&<button className="scrim" aria-label={t('Close navigation','إغلاق التنقل')} onClick={()=>setNav(false)}/>}
 <div className="workspace"><header className="topbar line spread"><div className="line"><button className="btn menu" aria-controls="sidebar" aria-expanded={nav} aria-label={t('Toggle navigation','تبديل التنقل')} onClick={()=>setNav(!nav)}><Menu size={19}/></button><span className="small muted">{t('Operations','العمليات')} / </span><strong className="small">{title}</strong></div><div className="line"><Tag tone={online?'good':'warn'}>{online?t('API connected','متصل بالخدمة'):t('API offline','الخدمة غير متصلة')}</Tag><button className="btn" onClick={()=>setAr(!ar)}><Globe2 size={16}/>{ar?'English':'العربية'}</button><button className="btn" aria-label={t('Notifications','الإشعارات')} onClick={()=>go('notifications')}><Bell size={17}/>{unread||null}</button></div></header>
 <main className="content stack"><h1>{title}</h1>{error&&<p className="error" role="alert">{error}</p>}{render()}</main></div>{modal&&<Editor key={modal.title} modal={modal} close={()=>setModal(undefined)} t={t}/>}</div>
}
createRoot(document.getElementById('root')!).render(<Admin/>)

