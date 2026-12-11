import {useState,type FormEvent} from 'react'
import {api,json,money} from '../shared/api'
import {financialReport} from '../shared/finance'
import type {State} from '../shared/model'
import type {StaffSession} from '../shared/staff'

export function FinanceDesk({state,locale,t,staff}:{state:State;locale:string;t:(en:string,ar:string)=>string;staff?:StaffSession}){
 const [key,setKey]=useState('')
 const [kind,setKind]=useState('remittance')
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const [id,setId]=useState(()=>crypto.randomUUID())
 const canRequest=Boolean(staff?.financeRead||key)
 const canApprove=Boolean(staff?staff.financeApprove:key)
 const report=financialReport(state.finance?.journal??[])
 async function send(path:string,body:unknown){
  setBusy(true);setError('')
  try{
   await api('admin/finance/'+path,{...json(body),headers:{'x-finance-key':key}})
   return true
  }catch(error){setError((error as Error).message);return false}finally{setBusy(false)}
 }
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  const form=event.currentTarget
  const fields=new FormData(form)
  const supporting=fields.get('document')
  setBusy(true);setError('')
  try{
   let document:string|undefined
   if(supporting instanceof File&&supporting.size){
    if(supporting.size>2_097_152)throw Error(t('Attachment exceeds 2 MiB','المرفق أكبر من ٢ ميبيبايت'))
    document=await new Promise<string>((resolve,reject)=>{
     const reader=new FileReader()
     reader.onload=()=>resolve(String(reader.result))
     reader.onerror=()=>reject(reader.error)
     reader.readAsDataURL(supporting)
    })
   }
   const payload={id,kind,minor:Number(fields.get('minor')),reference:fields.get('reference'),reason:fields.get('reason'),partyId:fields.get('partyId')??undefined,document}
   if(await send('requests',payload)){setId(crypto.randomUUID());form.reset()}
  }catch(error){setError((error as Error).message)}finally{setBusy(false)}
 }
 async function download(documentId:string,extension:string){
  try{
   const token=sessionStorage.getItem('alalamia.staff')
   const response=await fetch('/api/admin/finance/documents/'+encodeURIComponent(documentId),{headers:{'x-finance-key':key,...(token?{Authorization:'Bearer '+token}:{})}})
   if(!response.ok)throw Error(t('Expense document unavailable','مستند المصروف غير متاح'))
   const url=URL.createObjectURL(await response.blob())
   const link=document.createElement('a')
   link.href=url;link.download='expense-document.'+extension;link.click()
   setTimeout(()=>URL.revokeObjectURL(url),1000)
  }catch(error){setError((error as Error).message)}
 }
 async function addRule(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  const form=event.currentTarget
  const values=new FormData(form)
  const payload={id:values.get('id'),effectiveAt:new Date(String(values.get('effective'))).getTime(),feeMinor:Number(values.get('fee')),riderMinor:Number(values.get('rider')),restaurantId:values.get('restaurant')||undefined,zoneId:values.get('zone')||undefined,
   straightLineRateMinor:Number(values.get('distance'))||undefined,commissionBasisPoints:Number(values.get('commission'))||undefined,allowCashRefund:values.has('allowCashRefund'),
   cancellationMinor:values.get('cancellation')===''?undefined:Number(values.get('cancellation')),returnMinor:values.get('return')===''?undefined:Number(values.get('return'))}
  if(await send('rules',payload))form.reset()
 }
 async function period(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  const form=event.currentTarget
  const data=new FormData(form)
  const action=data.get('action')==='reopen'?'reopen':'close'
  const through=new Date(String(data.get('cutoff'))).getTime()
  if(await send(action,{through,reason:String(data.get('reason')??'')}))form.reset()
 }
 async function reviewHistory(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  const form=event.currentTarget
  const fields=new FormData(form)
  if(await send('reconcile/'+encodeURIComponent(String(fields.get('order'))),{reference:fields.get('reference'),reason:fields.get('reason'),disposition:fields.get('disposition')}))form.reset()
 }
 const unreconciled=state.orders.filter(order=>order.status==='delivered'&&!order.finance&&order.financialStatus!=='posted'&&!state.finance?.historicalReviews?.some(row=>row.orderId===order.id))
 const actions={pending:['approve','reject'],approved:['post'],rejected:[],posted:['reverse'],reversed:[]}
 return <section className="panel stack">
  <h2>{t('Accounting journal and trial balance','دفتر اليومية وميزان المراجعة')}</h2>
  <p>{t('Trial balance difference','فرق ميزان المراجعة')} {money(report.imbalanceMinor/100,locale)}</p>
  <dl>{report.trialBalance.map(item=><div className="line spread" key={item.account}><dt>{item.account.replaceAll('_',' ')}</dt><dd>{money(item.minor/100,locale)}</dd></div>)}</dl>
  <details>
   <summary>{t('Balance sheet and cash flow','الميزانية والتدفقات النقدية')}</summary>
   <dl>
    <dt>{t('Assets','الأصول')}</dt><dd>{money(report.balanceSheet.assetsMinor/100,locale)}</dd>
    <dt>{t('Liabilities','الالتزامات')}</dt><dd>{money(report.balanceSheet.liabilitiesMinor/100,locale)}</dd>
    <dt>{t('Equity including retained profit','حقوق الملكية بما فيها الأرباح المحتجزة')}</dt><dd>{money(report.balanceSheet.equityMinor/100,locale)}</dd>
    <dt>{t('Cash inflows','التدفقات النقدية الداخلة')}</dt><dd>{money(report.cashFlow.inflowsMinor/100,locale)}</dd>
    <dt>{t('Cash outflows','التدفقات النقدية الخارجة')}</dt><dd>{money(report.cashFlow.outflowsMinor/100,locale)}</dd>
    <dt>{t('Cash closing balance','الرصيد النقدي الختامي')}</dt><dd>{money(report.cashFlow.closingMinor/100,locale)}</dd>
   </dl>
  </details>
  {report.journal.slice(-20).reverse().map(entry=><div className="line spread" key={entry.id}><span>{entry.kind}</span><span className="wrap-id">{entry.reference}</span><time>{new Date(entry.at).toLocaleString(locale,{timeZone:'Africa/Cairo'})}</time></div>)}
  <h2>{t('Settlements and expense approvals','التسويات واعتماد المصروفات')}</h2>
  {!staff&&<label>{t('Finance access key','مفتاح الشؤون المالية')}<input type="password" value={key} onChange={event=>setKey(event.target.value)} autoComplete="off"/></label>}
  <form className="stack" onSubmit={submit}>
   <label>{t('Type','النوع')}<select value={kind} onChange={event=>setKind(event.target.value)}><option value="remittance">{t('Rider cash remittance','توريد نقدية المندوب')}</option><option value="rider-payment">{t('Rider earnings payment','صرف مستحقات المندوب')}</option><option value="restaurant-payment">{t('Restaurant payment','صرف مستحقات المطعم')}</option><option value="restaurant-receipt">{t('Restaurant invoice payment','تحصيل فاتورة المطعم')}</option><option value="customer-refund">{t('Customer cash refund','رد نقدي للعميل')}</option><option value="rider-bonus">{t('Rider bonus','مكافأة المندوب')}</option><option value="rider-deduction">{t('Rider deduction','خصم من مستحقات المندوب')}</option><option value="expense">{t('Operating expense','مصروف تشغيلي')}</option></select></label>
   {kind!=='expense'&&<label>{t('Account or order','الحساب أو الطلب')}<select key={kind} name="partyId" required><option value="">{t('Select account or order','اختر الحساب أو الطلب')}</option>{kind==='customer-refund'?state.orders.filter(order=>order.status==='delivered'&&order.finance?.collectedAt&&order.finance.rule.allowCashRefund).map(order=><option key={order.id} value={order.id}>{order.id}</option>):(kind==='restaurant-payment'||kind==='restaurant-receipt'?state.restaurants:state.riders).map(party=><option key={party.id} value={party.id}>{party.name}</option>)}</select></label>}
   <label>{t('Amount in piastres','المبلغ بالقروش')}<input name="minor" type="number" min="1" step="1" required/></label>
   <label>{t('Reference','المرجع')}<input name="reference" required/></label>
   <label>{t('Reason','السبب')}<input name="reason" required/></label>
   {kind==='expense'&&<label>{t('Supporting document','المستند الداعم')}<input name="document" type="file" accept="application/pdf,image/png,image/jpeg"/></label>}
   <button className="btn primary" disabled={!canRequest||busy}>{t('Create request','إنشاء طلب')}</button>
  </form>
  {error&&<p role="alert" className="error">{error}</p>}
  {(state.finance?.requests??[]).slice().reverse().map(request=><article className="line spread" key={request.id}>
   <span>{request.reference} · {request.status} · {money(request.minor/100,locale)}</span>
   {request.document&&<button className="btn" onClick={()=>void download(request.id,request.document!.split('.').at(-1)!)}>{t('Download document','تنزيل المستند')}</button>}
   <div className="line">{actions[request.status].map(action=><button className="btn" key={action} disabled={!canApprove||busy} onClick={()=>void send(request.id+'/'+action,{})}>{action}</button>)}</div>
  </article>)}
  <details>
   <summary>{t('Effective-dated pricing rules','قواعد التسعير حسب تاريخ السريان')}</summary>
   {(state.finance?.rules??[]).map(rule=><p key={rule.id}>{rule.id} · {new Date(rule.effectiveAt).toLocaleString(locale)} · {money(rule.feeMinor/100,locale)} / {money(rule.riderMinor/100,locale)}</p>)}
   <form className="stack" onSubmit={addRule}>
    <label>{t('Rule ID','معرف القاعدة')}<input name="id" required/></label>
    <label>{t('Effective date and time','تاريخ ووقت السريان')}<input name="effective" type="datetime-local" required/></label>
    <label>{t('Delivery fee in piastres','رسوم التوصيل بالقروش')}<input name="fee" type="number" min="0" step="1" required/></label>
    <label>{t('Rider compensation in piastres','أجر المندوب بالقروش')}<input name="rider" type="number" min="0" step="1" required/></label>
    <label>{t('Straight-line distance rate in piastres per km','سعر الكيلومتر المباشر بالقروش')}<input name="distance" type="number" min="0" step="1"/></label>
    <label>{t('Food commission in basis points','عمولة الطعام بنقاط الأساس')}<input name="commission" type="number" min="0" max="10000" step="1"/></label>
    <label>{t('Restaurant','المطعم')}<select name="restaurant"><option value="">{t('All restaurants','كل المطاعم')}</option>{state.restaurants.map(shop=><option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></label>
    <label>{t('Zone','المنطقة')}<select name="zone"><option value="">{t('All zones','كل المناطق')}</option>{state.zones.map(zone=><option key={zone.id} value={zone.id}>{zone.name}</option>)}</select></label>
    <label className="line"><input name="allowCashRefund" type="checkbox"/>{t('Allow authorized refunds from collected cash','السماح برد مبالغ معتمدة من النقد المحصل')}</label>
    <label>{t('Cancellation charge in piastres','رسوم الإلغاء بالقروش')}<input name="cancellation" type="number" min="0" step="1"/></label>
    <label>{t('Return charge in piastres','رسوم الإرجاع بالقروش')}<input name="return" type="number" min="0" step="1"/></label>
    <button className="btn" disabled={!canApprove||busy}>{t('Save approved rule','حفظ القاعدة المعتمدة')}</button>
   </form>
  </details>
  <details>
   <summary>{t('Accounting period controls','إدارة الفترة المحاسبية')}</summary>
   {state.finance?.closedThrough? <p>{t('Closed through','مغلق حتى')} {new Date(state.finance.closedThrough).toLocaleString(locale)}</p>:null}
   <form className="stack" onSubmit={period}>
    <label>{t('Action','الإجراء')}<select name="action"><option value="close">{t('Close','إغلاق')}</option><option value="reopen">{t('Reopen','إعادة فتح')}</option></select></label>
    <label>{t('Cutoff in your local time','وقت القطع بالتوقيت المحلي')}<input name="cutoff" type="datetime-local" step="1" required/></label>
    <label>{t('Reason for reopening','سبب إعادة الفتح')}<input name="reason"/></label>
    <button className="btn" disabled={!canApprove||busy}>{t('Apply period action','تطبيق الإجراء')}</button>
   </form>
  </details>
  {Boolean(unreconciled.length||state.finance?.historicalReviews?.length)&&<details>
   <summary>{t('Historical reconciliation','مطابقة السجل التاريخي')}</summary>
   {state.finance?.historicalReviews?.map(row=><p key={row.orderId}>{row.orderId} · {row.reference} · {row.disposition}</p>)}
   {!!unreconciled.length&&<form className="stack" onSubmit={reviewHistory}>
    <label>{t('Historical order','طلب تاريخي')}<select name="order" required><option value="">{t('Select an order','اختر طلباً')}</option>{unreconciled.map(order=><option key={order.id}>{order.id}</option>)}</select></label>
    <label>{t('Disposition','نتيجة المطابقة')}<select name="disposition"><option value="external-ledger-confirmed">{t('Confirmed in external ledger','مؤكد في دفتر خارجي')}</option><option value="no-posting-required">{t('No posting required','لا يتطلب ترحيلاً')}</option></select></label>
    <label>{t('Evidence reference','مرجع الدليل')}<input name="reference" required/></label>
    <label>{t('Reason','السبب')}<input name="reason" required/></label>
    <button className="btn" disabled={!canApprove||busy}>{t('Record review','تسجيل المراجعة')}</button>
   </form>}
  </details>}
  {Boolean(state.finance?.audit?.length)&&<details>
   <summary>{t('Financial audit history','سجل التدقيق المالي')}</summary>
   {state.finance?.audit?.slice(-50).reverse().map(event=><p key={event.id}>{event.action} · {event.reference} · {new Date(event.at).toLocaleString(locale)} {event.reason}</p>)}
  </details>}
 </section>
}
