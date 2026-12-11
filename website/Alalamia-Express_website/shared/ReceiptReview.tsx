import {useEffect,useState} from 'react'
import {api,json} from './api'
import {receiptFields,type FieldKey,type ReceiptDetail,type ReceiptFields,type ReceiptSummary} from './receipts'
import './receipt-review.css'

type Translate=(english:string,arabic:string)=>string
const fieldLabels:Record<FieldKey,[string,string]>={name:['Customer name','اسم العميل'],phone:['Customer phone','هاتف العميل'],address:['Delivery address','عنوان التوصيل'],restaurant:['Restaurant name','اسم المطعم'],reference:['External order reference','مرجع الطلب الخارجي'],date:['Receipt date and time','تاريخ ووقت الإيصال'],total:['Order total (EGP)','إجمالي الطلب (جنيه)'],cod:['Cash on delivery (EGP)','التحصيل عند الاستلام (جنيه)'],food:['Food subtotal (EGP)','قيمة الطعام'],deliveryFee:['Delivery fee (EGP)','رسوم التوصيل'],payment:['Payment method','طريقة الدفع'],coordinates:['Delivery coordinates (latitude, longitude)','إحداثيات التوصيل']}
const statusLabels={queued:['Queued','في الانتظار'],processing:['Reading image locally','جارٍ قراءة الصورة محلياً'],review:['Awaiting review','بانتظار المراجعة'],failed:['OCR failed','تعذرت قراءة الإيصال'],approved:['Approved','معتمد'],rejected:['Rejected','مرفوض']} as const
export const receiptStatus=(status:ReceiptSummary['status'],t:Translate)=>t(statusLabels[status][0],statusLabels[status][1])
function labelWarning(warning:string,t:Translate){
 const [kind,key]=warning.split(':')
 if((kind==='missing'||kind==='uncertain')&&Object.hasOwn(fieldLabels,key))return (kind==='missing'?t('Missing','مفقود'):t('Uncertain','غير مؤكد'))+' · '+t(...fieldLabels[key as FieldKey])
 if(warning==='legacy_requires_review')return t('Older receipt requires a fresh extraction or review.','يتطلب الإيصال القديم استخراجاً جديداً أو مراجعة.')
 if(warning==='ocr_unavailable')return t('Local OCR could not complete. Retry or review the image.','تعذرت القراءة المحلية. أعد المحاولة أو راجع الصورة.')
 return t('Text was too short or unclear. Review the image before approval.','النص قصير أو غير واضح. راجع الصورة قبل الاعتماد.')
}
const mask=(phone:string|null|undefined)=>phone?'••••••'+phone.slice(-3):'—'
const read=(detail:ReceiptDetail)=>detail.corrected??Object.fromEntries(receiptFields.map(key=>[key,detail.fields[key].value])) as ReceiptFields

export function ReceiptReview({path,query='',headers,t,original,onChange,canDelete=false}:{path:string;query?:string;headers:Record<string,string>;t:Translate;original?:string;onChange?:(value:ReceiptSummary|undefined)=>void;canDelete?:boolean}){
 const [detail,setDetail]=useState<ReceiptDetail>()
 const [values,setValues]=useState<ReceiptFields>()
 const [image,setImage]=useState('')
 const [showPhone,setShowPhone]=useState(false)
 const [deleteConfirm,setDeleteConfirm]=useState(false)
 const [rejectConfirm,setRejectConfirm]=useState(false)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [loading,setLoading]=useState(true)
 const [reload,setReload]=useState(0)
 const headerKey=JSON.stringify(headers)
 useEffect(()=>{
  let alive=true
  let polling:ReturnType<typeof setTimeout>|undefined
  const auth=JSON.parse(headerKey) as Record<string,string>
  let request=path+query
  const refresh=async()=>{
   try{
    if(request!==path+query){
     const status=await api<ReceiptSummary>(request,{headers:auth})
     if(!alive)return
     if(status.status==='processing'||status.status==='queued'){
      setDetail(old=>old?{...old,...status}:old)
      polling=setTimeout(refresh,650)
      return
     }
    }
    const item=await api<ReceiptDetail>(path+query,{headers:auth})
    if(!alive)return
    setDetail(item);setValues(read(item));setError('');setLoading(false)
    if(item.status==='processing'||item.status==='queued'){request=path+'/status'+query;polling=setTimeout(refresh,650)}
   }catch(e){if(alive){setError((e as Error).message);setLoading(false)}}
  }
  void refresh()
  return()=>{alive=false;clearTimeout(polling)}
 },[path,query,headerKey,reload])
 useEffect(()=>{
  if(original||!detail?.imageAvailable)return
  const controller=new AbortController()
  let url=''
  void fetch('/api/'+path+'/image'+query,{headers:JSON.parse(headerKey),signal:controller.signal}).then(async response=>{
   if(!response.ok||!response.headers.get('content-type')?.includes('image/png'))throw Error('Receipt image unavailable')
   const blob=await response.blob()
   if(!controller.signal.aborted){url=URL.createObjectURL(blob);setImage(url)}
  }).catch(e=>{if(!controller.signal.aborted)setError(e.message)})
  return()=>{controller.abort();if(url)URL.revokeObjectURL(url)}
 },[path,query,headerKey,original,detail?.imageAvailable])
 async function action(operation:'approve'|'correct'|'reject'|'retry'|'delete'){
  setBusy(true);setError('')
  try{
   if(operation==='delete'){
    await api(path+query,{headers,method:'DELETE'})
    onChange?.(undefined)
   }else{
    const saved=await api<ReceiptSummary>(path+'/'+operation+query,{...json({fields:values}),headers})
    setDetail(before=>before?{...before,...saved}:before)
    onChange?.(saved)
    setReload(n=>n+1)
   }
   setDeleteConfirm(false);setRejectConfirm(false)
  }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 const processing=detail?.status==='queued'||detail?.status==='processing'
 const locked=busy||processing||detail?.linked
 return <div className="receipt-review stack">
 {error&&<p className="error" role="alert">{error}</p>}
 {loading&&<p className="small muted">{t('Loading receipt…','جارٍ تحميل الإيصال…')}</p>}
 {detail&&<>
  <div className="line spread"><strong>{receiptStatus(detail.status,t)}</strong><span className="small muted">{new Date(detail.created).toLocaleString()}</span></div>
  {detail.linked&&<p className="small muted">{t('This receipt is linked to an order.','هذا الإيصال مرتبط بطلب.')}</p>}
  {processing&&<progress aria-label={t('OCR progress','تقدم قراءة الإيصال')} max={100} value={detail.progress}/>}
  {(original||image)&&<img className="receipt-original" src={original||image} alt={t('Original receipt image','صورة الإيصال الأصلية')}/>}
  {!processing&&values&&<>
   <div className="line"><span className="badge">{t('OCR confidence','ثقة القراءة')} · {detail.confidence===null?'—':detail.confidence+'%'}</span>{detail.durationMs!==null&&<span className="small muted">{(detail.durationMs/1000).toFixed(1)} s</span>}
   <button type="button" className="btn" onClick={()=>setShowPhone(p=>!p)}>{showPhone?t('Mask phone','إخفاء الهاتف'):t('Reveal phone','إظهار الهاتف')}</button></div>
   {!!detail.warnings.length&&<ul className="receipt-warnings small">{detail.warnings.map(w=><li key={w}>{labelWarning(w,t)}</li>)}</ul>}
   <div className="receipt-fields">{receiptFields.map(key=><label key={key}>{t(...fieldLabels[key])}
    <input type={key==='phone'&&!showPhone?'password':'text'} autoComplete="off" dir={key==='phone'?'ltr':'auto'} maxLength={400} disabled={Boolean(locked)} value={values[key]??''} onChange={e=>setValues(current=>current?{...current,[key]:e.target.value||null}:current)}/>
    <span className="small muted">{t('OCR','القراءة')} · {key==='phone'&&!showPhone?mask(detail.fields[key].raw):detail.fields[key].raw??'—'} · {detail.fields[key].confidence??'—'}{detail.fields[key].confidence!==null?'%':''}</span>
   </label>)}</div>
   <details><summary>{t('Reveal raw OCR text','إظهار النص الخام')}</summary><pre dir="auto" className="receipt-text">{detail.text||'—'}</pre></details>
   <details><summary>{t('Review history','سجل المراجعة')} ({detail.history.length})</summary>
    {detail.history.map((item,i)=><div key={i} className="receipt-history small"><strong>{({approve:t('Approved','اعتماد'),correct:t('Corrected','تصحيح'),reject:t('Rejected','رفض')})[item.action]} · {item.actor}</strong><div>{new Date(item.at).toLocaleString()}</div>
    {receiptFields.filter(key=>item.before?.[key]!==item.after?.[key]).map(key=><div key={key}>{t(...fieldLabels[key])}: {key==='phone'&&!showPhone?mask(item.before?.phone):item.before?.[key]??'—'} → {key==='phone'&&!showPhone?mask(item.after?.phone):item.after?.[key]??'—'}</div>)}</div>)}
   </details>
   <div className="line">
    {!detail.linked&&<><button type="button" className="btn primary" disabled={Boolean(locked)} onClick={()=>void action('approve')}>{t('Confirm and approve','تأكيد واعتماد')}</button>
    <button type="button" className="btn" disabled={Boolean(locked)} onClick={()=>void action('correct')}>{t('Save corrections','حفظ التصحيحات')}</button>
    {detail.status!=='approved'&&<button type="button" className="btn" disabled={Boolean(locked)||!detail.imageAvailable} onClick={()=>void action('retry')}>{t('Retry OCR','إعادة القراءة')}</button>}
    <button type="button" className="btn danger" disabled={Boolean(locked)||detail.status==='rejected'} onClick={()=>setRejectConfirm(true)}>{t('Reject','رفض')}</button></>}
    {canDelete&&<button type="button" className="btn danger" disabled={Boolean(locked&&!detail.linked)||busy} onClick={()=>setDeleteConfirm(true)}>{t('Delete receipt','حذف الإيصال')}</button>}
   </div>
   {rejectConfirm&&<div className="line" role="group" aria-label={t('Confirm rejection','تأكيد الرفض')}><span>{t('Reject this receipt?','هل تريد رفض الإيصال؟')}</span><button type="button" className="btn danger" disabled={busy} onClick={()=>void action('reject')}>{t('Confirm rejection','تأكيد الرفض')}</button><button type="button" className="btn" onClick={()=>setRejectConfirm(false)}>{t('Cancel','إلغاء')}</button></div>}
   {deleteConfirm&&<div className="line" role="group" aria-label={t('Confirm deletion','تأكيد الحذف')}><span>{t('Delete this receipt and associated review data?','هل تريد حذف الإيصال وبيانات مراجعته؟')}</span><button type="button" className="btn danger" disabled={busy} onClick={()=>void action('delete')}>{t('Confirm deletion','تأكيد الحذف')}</button><button type="button" className="btn" onClick={()=>setDeleteConfirm(false)}>{t('Cancel','إلغاء')}</button></div>}
  </>}
 </>}
 </div>
}
