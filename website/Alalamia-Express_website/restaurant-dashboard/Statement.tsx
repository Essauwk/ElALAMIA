import {useEffect,useState} from 'react'
import {Download,RefreshCw,Wallet,ArrowDownLeft,ArrowUpRight,Scale} from 'lucide-react'
import {api,money} from '../shared/api'
import type {JournalLine} from '../shared/finance'

type Row={id:string;at:number;reference:string;kind?:string;orderTotal?:number;customerName?:string;lines:JournalLine[]}
type Balances={receivableMinor:number;payableMinor:number}
type AccountStatement={rows:Row[];opening:Balances;closing:Balances}

const kindLabels:Record<string,[string,string]>={
 collection:['Cash collected (COD)','تحصيل كاش من العميل'],
 delivery:['Delivery fee','رسوم توصيل'],
 'restaurant-payment':['Payout to restaurant','سداد مستحقات للمطعم'],
 'restaurant-receipt':['Fee settlement','تسوية رسوم توصيل'],
 'cancellation-charge':['Cancellation fee','رسوم إلغاء'],
 'return-charge':['Return fee','رسوم مرتجع'],
 'customer-refund':['Customer refund','استرداد للعميل'],
 reversal:['Reversal','عكس قيد']
}

export function Statement({token,arabic}:{token:string;arabic:boolean}){
 const [statement,setStatement]=useState<AccountStatement>()
 const [error,setError]=useState(false)
 const [range,setRange]=useState('30')
 const [revision,setRevision]=useState(0)
 const locale=arabic?'ar-EG':'en-EG'
 const t=(en:string,ar:string)=>arabic?ar:en
 const headers={Authorization:'Bearer '+token}
 const statementPath=()=> 'restaurant/statement?from='+Math.max(0,Date.now()-Number(range)*86400000)

 useEffect(()=>{
  const abort=new AbortController()
  let timer:ReturnType<typeof setTimeout>|undefined
  async function load(){
   const from=Math.max(0,Date.now()-Number(range)*86400000)
   try{
    const result=await api<AccountStatement>('restaurant/statement?from='+from+'&balances=1',{headers:{Authorization:'Bearer '+token},signal:abort.signal})
    if(!abort.signal.aborted){setStatement(result);setError(false)}
   }catch{if(!abort.signal.aborted)setError(true)}
   if(!abort.signal.aborted)timer=setTimeout(()=>void load(),5000)
  }
  void load()
  return()=>{abort.abort();clearTimeout(timer)}
 },[range,revision,token])

 async function download(format:'csv'|'xlsx'){
  setError(false)
  try{
   const response=await fetch('/api/'+statementPath()+'&format='+format,{headers})
   if(!response.ok)throw Error('Statement unavailable')
   const url=URL.createObjectURL(await response.blob())
   const link=document.createElement('a')
   link.href=url;link.download='restaurant-statement.'+format;link.click()
   setTimeout(()=>URL.revokeObjectURL(url),1000)
  }catch{setError(true)}
 }

 const receivable=(statement?.closing.receivableMinor??0)/100
 const kindText=(kind?:string)=>kind&&kindLabels[kind]?kindLabels[kind][arabic?1:0]:(kind??t('Transaction','حركة مالية'))

 // Consolidate cash collection & delivery fee rows for the same Order into a single clean row
 type ConsolidatedRow={id:string;at:number;reference:string;customerName?:string;label:string;tone:string;orderAmt:number;feeAmt:number;payAmt:number}
 const grouped:ConsolidatedRow[]=[]
 const byRef=new Map<string,ConsolidatedRow>()
 for(const row of (statement?.rows??[])){
  const payLine=row.lines.find(l=>l.account==='restaurant_payable')
  const recLine=row.lines.find(l=>l.account==='restaurant_receivable')
  const payAmt=payLine?-payLine.minor/100:0
  const recAmt=recLine?recLine.minor/100:0
  const isOrderRow=row.kind==='collection'||row.kind==='delivery'
  const existing=isOrderRow?byRef.get(row.reference):undefined
  if(existing){
   existing.payAmt=Number((existing.payAmt+payAmt).toFixed(2))
   existing.feeAmt=Number((existing.feeAmt+recAmt).toFixed(2))
   if(row.orderTotal&&!existing.orderAmt)existing.orderAmt=row.orderTotal
   if(row.customerName&&!existing.customerName)existing.customerName=row.customerName
   existing.at=Math.max(existing.at,row.at)
   existing.label=t('Completed order','طلب مكتمل')
   existing.tone='good'
  }else{
   const item:ConsolidatedRow={
    id:row.id,
    at:row.at,
    reference:row.reference,
    customerName:row.customerName,
    label:isOrderRow?t('Completed order','طلب مكتمل'):kindText(row.kind),
    tone:isOrderRow?'good':'',
    orderAmt:row.orderTotal??0,
    feeAmt:recAmt,
    payAmt
   }
   grouped.push(item)
   if(isOrderRow)byRef.set(row.reference,item)
  }
 }
 grouped.sort((a,b)=>b.at-a.at)
 const totalOrdersValue=grouped.reduce((sum,r)=>sum+r.orderAmt,0)

 return <section className="panel stack statement-panel">
  <div className="line spread" style={{flexWrap:'wrap',gap:12}}>
   <div className="line">
    <span style={{width:40,height:40,borderRadius:12,background:'#eef4ff',color:'#1558d6',display:'grid',placeItems:'center'}}><Wallet size={20}/></span>
    <div>
     <h2>{t('Account Statement & Orders Log','كشف الحساب وسجل الأوردرات')}</h2>
     <p className="muted small">{t('Order value and delivery fee together in one row per order','قيمة الأوردر وسعر التوصيل معاً في سطر واحد لكل طلب')}</p>
    </div>
   </div>
   <div className="line" style={{flexWrap:'wrap',gap:8}}>
    <select aria-label={t('Period','الفترة')} value={range} onChange={event=>{setRange(event.target.value);setStatement(undefined)}}>
     <option value="1">{t('Past 24 hours','آخر ٢٤ ساعة')}</option>
     <option value="7">{t('Past 7 days','آخر ٧ أيام')}</option>
     <option value="30">{t('Past 30 days','آخر ٣٠ يومًا')}</option>
    </select>
    <button className="btn" onClick={()=>setRevision(value=>value+1)} title={t('Refresh','تحديث')}><RefreshCw size={15}/>{t('Refresh','تحديث')}</button>
    <button className="btn" onClick={()=>void download('csv')}><Download size={15}/>CSV</button>
    <button className="btn primary" onClick={()=>void download('xlsx')}><Download size={15}/>Excel</button>
   </div>
  </div>

  {error&&<p className="error" role="alert">{t('Statement unavailable','كشف الحساب غير متاح حالياً')}</p>}

  <div className="statement-kpis">
   <article className="kpi-card kpi-good" style={{background:'linear-gradient(135deg,#f0fdf4,#ffffff)',border:'1px solid #bbf7d0',borderInlineStart:'4px solid #16a34a'}}>
    <div className="line spread"><span className="small muted">{t('Orders value','إجمالي قيمة الأوردرات')}</span><ArrowDownLeft size={18} color="#16a34a"/></div>
    <strong style={{fontSize:'1.45rem',color:'#15803d'}}>{money(totalOrdersValue,locale)}</strong>
   </article>
   <article className="kpi-card kpi-warn" style={{background:'linear-gradient(135deg,#fffbeb,#ffffff)',border:'1px solid #fde68a',borderInlineStart:'4px solid #d97706'}}>
    <div className="line spread"><span className="small muted">{t('Delivery fees','إجمالي رسوم التوصيل')}</span><ArrowUpRight size={18} color="#d97706"/></div>
    <strong style={{fontSize:'1.45rem',color:'#b45309'}}>{money(receivable,locale)}</strong>
   </article>
   <article className="kpi-card kpi-net" style={{background:'linear-gradient(135deg,#eff6ff,#ffffff)',border:'1px solid #bfdbfe',borderInlineStart:'4px solid #1558d6'}}>
    <div className="line spread"><span className="small muted">{t('Total with delivery','الإجمالي شامل التوصيل')}</span><Scale size={18} color="#1558d6"/></div>
    <strong style={{fontSize:'1.45rem',color:'#1d4ed8'}}>{money(totalOrdersValue+receivable,locale)}</strong>
   </article>
  </div>

  <div className="table-scroll" style={{border:'1px solid #e2e8f0',borderRadius:14,overflow:'hidden'}}>
   <table>
    <thead style={{background:'#f8fafc'}}>
     <tr>
      <th>{t('Date','التاريخ')}</th>
      <th>{t('Order / Customer','الطلب / العميل')}</th>
      <th>{t('Status','الحالة')}</th>
      <th>{t('Order value','قيمة الأوردر')}</th>
      <th>{t('Delivery fee','سعر التوصيل')}</th>
      <th>{t('Total','الإجمالي')}</th>
     </tr>
    </thead>
    <tbody>
     {grouped.map(row=>{
      const grand=Number((row.orderAmt+row.feeAmt).toFixed(2))
      return <tr key={row.id}>
       <td className="small muted">{new Date(row.at).toLocaleString(locale,{dateStyle:'short',timeStyle:'short',timeZone:'Africa/Cairo'})}</td>
       <td>
        <div className="stack" style={{gap:2}}>
         <code dir="ltr" style={{background:'#f1f5f9',padding:'2px 7px',borderRadius:6,fontWeight:700,fontSize:'.8rem',width:'fit-content'}}>{row.reference.slice(0,16)}</code>
         {row.customerName&&<span className="small muted">{row.customerName}</span>}
        </div>
       </td>
       <td><span className={'badge '+row.tone}>{row.label}</span></td>
       <td style={{fontWeight:800,color:row.orderAmt>0?'#15803d':'#94a3b8'}}>{row.orderAmt>0?money(row.orderAmt,locale):'—'}</td>
       <td style={{fontWeight:800,color:row.feeAmt>0?'#b45309':'#94a3b8'}}>{row.feeAmt!==0?money(row.feeAmt,locale):'—'}</td>
       <td style={{fontWeight:900,color:'#1d4ed8'}}>{grand>0?money(grand,locale):'—'}</td>
      </tr>
     })}
    </tbody>
   </table>
   {(!statement||grouped.length===0)&&<p className="empty">{t('No posted financial movements in this period.','لا توجد حركات مالية مسجلة في هذه الفترة بعد.')}</p>}
  </div>
 </section>
}
