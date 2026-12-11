import {useEffect,useRef,useState,type FormEvent} from 'react'
import {api,json} from '../shared/api'
import {ReceiptReview,receiptStatus} from '../shared/ReceiptReview'
import type {CustomerAnalytics,ReceiptSummary} from '../shared/receipts'
import type {Restaurant} from '../shared/model'
import {cairoDayBoundary} from '../shared/cairo-date'

type Translate=(en:string,ar:string)=>string
type Profile={id:string;name:string|null;phone:string;addresses:{id:string;address:string}[]}
type Props={t:Translate;locale:string;restaurants:Restaurant[];staffReview?:boolean}
export function CustomerCenter({t,locale,restaurants,staffReview}:Props){
 const [start,setStart]=useState('')
 const [end,setEnd]=useState('')
 const [tenant,setTenant]=useState('')
 const [query,setQuery]=useState('')
 const [stats,setStats]=useState<CustomerAnalytics>()
 const [history,setHistory]=useState<ReceiptSummary[]>([])
 const [error,setError]=useState('')
 const [refresh,setRefresh]=useState(0)
 const [mode,setMode]=useState(false)
 const [key,setKey]=useState('')
 const unlocked=staffReview??Boolean(key)
 const [credential,setCredential]=useState('')
 const [selected,setSelected]=useState<ReceiptSummary>()
 const [phone,setPhone]=useState('')
 const [profile,setProfile]=useState<Profile|null>()
 const [showPhone,setShowPhone]=useState(false)
 const [busy,setBusy]=useState(false)
 const accessVersion=useRef(0)
 const range=new URLSearchParams({...(start?{from:String(cairoDayBoundary(start))}:{}),...(end?{to:String(cairoDayBoundary(end,true))}:{})}).toString()
 const search=new URLSearchParams(range)
 search.set('query',query)
 if(tenant)search.set('tenant',tenant)
 const historyQuery=search.toString()
 useEffect(()=>{
  let active=true
  const load=()=>{
   void Promise.all([api<CustomerAnalytics>('admin/analytics?'+range),api<ReceiptSummary[]>('admin/analytics/history?'+historyQuery)])
    .then(([summary,rows])=>{if(active){setStats(summary);setHistory(rows);setError('')}}).catch(e=>{if(active)setError(e.message)})
  }
  const timer=setTimeout(load,180)
  return()=>{active=false;clearTimeout(timer)}
 },[range,historyQuery,refresh])
 const refreshRows=()=>setRefresh(n=>n+1)
 const names=(id:string)=>restaurants.find(r=>r.id===id)?.name??id
 const headers={'X-Receipt-Reviewer':key}
 async function unlock(e:FormEvent){
  e.preventDefault()
  const version=++accessVersion.current
  setBusy(true);setError('')
  try{await api('admin/customer-center/access',{headers:{'X-Receipt-Reviewer':credential}});if(version===accessVersion.current){setKey(credential);setCredential('')}}
  catch(e){if(version===accessVersion.current)setError((e as Error).message)}finally{if(version===accessVersion.current)setBusy(false)}
 }
 function lock(){accessVersion.current++;setBusy(false);setKey('');setCredential('');setSelected(undefined);setProfile(undefined);setPhone('');setShowPhone(false)}
 async function lookup(e:FormEvent){
  e.preventDefault()
  const version=++accessVersion.current
  setBusy(true);setProfile(undefined);setShowPhone(false);setError('')
  try{
   const value=await api<Profile|null>('admin/customer-center/lookup?tenant='+encodeURIComponent(tenant),{...json({phone}),headers})
   if(version===accessVersion.current){setProfile(value);setPhone('')}
  }catch(e){if(version===accessVersion.current)setError((e as Error).message)}finally{if(version===accessVersion.current)setBusy(false)}
 }
 function selectTenant(id:string){accessVersion.current++;setBusy(false);setTenant(id);setProfile(undefined);setPhone('')}
 const number=(n:number)=>new Intl.NumberFormat(locale).format(n)
 const metrics=stats?[
  [t('Unique customers','العملاء الفريدون'),stats.customers],[t('New customers','العملاء الجدد'),stats.newCustomers],[t('Returning customers','العملاء العائدون'),stats.returningCustomers],[t('Receipts','الإيصالات'),stats.receipts],
  [t('OCR succeeded','نجحت القراءة'),stats.successful],[t('OCR failed','تعذرت القراءة'),stats.failed],[t('Awaiting review','بانتظار المراجعة'),stats.review],
  [t('Reviewed fields unchanged','حقول بقيت كما قرئت'),number(stats.unchangedFields)+' / '+number(stats.reviewedFields)]
 ]:[]
 return <>
 <section className="panel stack">
  <div className="line spread"><h2>{t('Customer analytics','تحليلات العملاء')}</h2><div className="line"><button type="button" className="btn" onClick={refreshRows}>{t('Refresh','تحديث')}</button>{staffReview!==false&&<button type="button" className="btn" onClick={()=>{if(mode)lock();setMode(v=>!v)}}>{mode?t('Close reviewer workspace','إغلاق مساحة المراجع'):t('Open Customer Data Center','فتح مركز بيانات العملاء')}</button>}</div></div>
  <div className="line"><label>{t('From date','من تاريخ')}<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>{t('Through date','حتى تاريخ')}<input type="date" min={start||undefined} value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
  {error&&<p className="error" role="alert">{error}</p>}
 </section>
 <div className="cards">{metrics.map(([label,value])=><article className="panel stack metric" key={label}><span className="small muted">{label}</span><strong>{typeof value==='number'?number(value):value}</strong></article>)}</div>
 {stats&&<section className="panel stack"><h2>{t('Delivery areas and order frequency','مناطق التوصيل وتكرار الطلبات')}</h2>
  <div className="line">{stats.areas.length?stats.areas.map(area=><span className="badge" key={area.area}>{area.area} · {number(area.orders)}</span>):<p className="small muted">{t('Area counts appear once at least three orders match a broad area.','تظهر الأعداد عند مطابقة ثلاثة طلبات على الأقل لمنطقة عامة.')}</p>}</div>
  <div className="line">{stats.frequency.map(row=><span className="badge" key={row.orders}>{number(row.orders)} {t('orders','طلبات')} · {number(row.customers)} {t('customers','عملاء')}</span>)}</div>
  <h2>{t('Restaurant aggregates','إجماليات المطاعم')}</h2><div className="table-scroll"><table><thead><tr>{[t('Restaurant','المطعم'),t('Receipts','الإيصالات'),t('Approved','المعتمدة'),t('Customers','العملاء')].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{stats.restaurants.map(row=><tr key={row.id}><td>{names(row.id)}</td><td>{number(row.receipts)}</td><td>{number(row.approved)}</td><td>{number(row.customers)}</td></tr>)}</tbody></table></div>
 </section>}
 {mode&&<section className="panel stack"><div className="line spread"><h2>{t('Customer Data Center · authorized review','مركز بيانات العملاء · المراجعة المصرح بها')}</h2>{key&&<button type="button" className="btn" onClick={lock}>{t('Lock reviewer access','قفل وصول المراجع')}</button>}</div>
  {!unlocked?<form className="line" onSubmit={unlock}><label>{t('Separate reviewer key','مفتاح المراجع المستقل')}<input required type="password" value={credential} autoComplete="off" onChange={e=>setCredential(e.target.value)}/></label><button className="btn primary" disabled={busy}>{t('Unlock','فتح')}</button></form>:<>
   <form className="line" onSubmit={lookup}><label>{t('Restaurant for lookup','المطعم للبحث')}<select required value={tenant} onChange={e=>selectTenant(e.target.value)}><option value="">{t('Choose restaurant','اختر مطعماً')}</option>{restaurants.map(r=><option value={r.id} key={r.id}>{r.name}</option>)}</select></label><label>{t('Customer phone','هاتف العميل')}<input required dir="ltr" type="password" autoComplete="off" value={phone} onChange={e=>setPhone(e.target.value)}/></label><button className="btn" disabled={busy}>{t('Find authorized customer','ابحث عن العميل المصرح به')}</button></form>
   {profile===null&&<p className="muted">{t('No authorized match for this restaurant.','لا توجد مطابقة مصرح بها لهذا المطعم.')}</p>}
   {profile&&<div className="stack"><strong>{profile.name??'—'}</strong><div className="line"><span dir="ltr">{showPhone?profile.phone:'••••••'+profile.phone.slice(-3)}</span><button type="button" className="btn" onClick={()=>setShowPhone(v=>!v)}>{showPhone?t('Mask phone','إخفاء الهاتف'):t('Reveal phone','إظهار الهاتف')}</button></div>{profile.addresses.map(address=><p key={address.id} dir="auto">{address.address}</p>)}</div>}
   {selected?<div className="stack"><div className="line spread"><span className="small wrap-id">{names(selected.tenant)} · {selected.id}</span><button type="button" className="btn" onClick={()=>setSelected(undefined)}>{t('Close receipt','إغلاق الإيصال')}</button></div><ReceiptReview key={selected.id} path={'admin/customer-center/'+selected.id} query={'?tenant='+encodeURIComponent(selected.tenant)} headers={headers} t={t} canDelete onChange={value=>{if(!value)setSelected(undefined);refreshRows()}}/></div>:<p className="small muted">{t('Open a receipt in processing history to review it.','افتح إيصالاً من سجل المعالجة لمراجعته.')}</p>}
  </>}
 </section>}
 <section className="panel stack"><h2>{t('Receipt processing history','سجل معالجة الإيصالات')}</h2>
  <div className="line"><label>{t('Search receipt ID, status or restaurant ID','ابحث بمعرف الإيصال أو الحالة أو المطعم')}<input value={query} onChange={e=>setQuery(e.target.value)}/></label><label>{t('Filter restaurant','تصفية حسب المطعم')}<select value={tenant} onChange={e=>selectTenant(e.target.value)}><option value="">{t('All restaurants','كل المطاعم')}</option>{restaurants.map(r=><option value={r.id} key={r.id}>{r.name}</option>)}</select></label></div>
  {!history.length?<p className="empty">{t('No receipts in this view.','لا توجد إيصالات في هذا العرض.')}</p>:<div className="table-scroll"><table><thead><tr>{[t('Receipt ID','معرف الإيصال'),t('Restaurant','المطعم'),t('Received','تاريخ الاستلام'),t('Status','الحالة'),t('Confidence','الثقة'),t('Review','المراجعة')].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{history.map(row=><tr key={row.id}><td dir="ltr">{row.id}</td><td>{names(row.tenant)}</td><td>{new Date(row.created).toLocaleString(locale,{timeZone:'Africa/Cairo'})}</td><td>{receiptStatus(row.status,t)}</td><td>{row.confidence===null?'—':row.confidence+'%'}</td><td>{unlocked?<button type="button" className="btn" onClick={()=>{setMode(true);setSelected(row)}}>{t('Open','فتح')}</button>:'—'}</td></tr>)}</tbody></table></div>}
 </section>
 </>
}
