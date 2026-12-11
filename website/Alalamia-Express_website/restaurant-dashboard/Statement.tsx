import {useEffect,useState} from 'react'
import {Download,RefreshCw,Wallet,ArrowDownLeft,ArrowUpRight,Scale} from 'lucide-react'
import {api,money} from '../shared/api'
import type {JournalLine} from '../shared/finance'

type Row={id:string;at:number;reference:string;kind?:string;lines:JournalLine[]}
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

 const payable=(statement?.closing.payableMinor??0)/100
 const receivable=(statement?.closing.receivableMinor??0)/100
 const net=payable-receivable
 const kindText=(kind?:string)=>kind&&kindLabels[kind]?kindLabels[kind][arabic?1:0]:(kind??t('Transaction','حركة مالية'))

 return <section className="panel stack statement-panel">
  <div className="line spread">
   <div className="line">
    <Wallet size={20}/>
    <div>
     <h2>{t('Account Statement & Balances','كشف الحساب والمستحقات')}</h2>
     <p className="muted small">{t('Live financial summary of collected cash and delivery fees','ملخص مالي مباشر للكاش المحصّل ورسوم التوصيل')}</p>
    </div>
   </div>
   <div className="line">
    <select aria-label={t('Period','الفترة')} value={range} onChange={event=>{setRange(event.target.value);setStatement(undefined)}}>
     <option value="1">{t('Past 24 hours','آخر ٢٤ ساعة')}</option>
     <option value="7">{t('Past 7 days','آخر ٧ أيام')}</option>
     <option value="30">{t('Past 30 days','آخر ٣٠ يومًا')}</option>
    </select>
    <button className="btn" onClick={()=>setRevision(value=>value+1)} title={t('Refresh','تحديث')}><RefreshCw size={15}/>{t('Refresh','تحديث')}</button>
    <button className="btn" onClick={()=>void download('csv')}><Download size={15}/>CSV</button>
    <button className="btn" onClick={()=>void download('xlsx')}><Download size={15}/>Excel</button>
   </div>
  </div>

  {error&&<p className="error" role="alert">{t('Statement unavailable','كشف الحساب غير متاح حالياً')}</p>}

  <div className="statement-kpis">
   <article className="kpi-card kpi-good">
    <div className="line spread"><span className="small muted">{t('Payable to restaurant','مستحق للمطعم (كاش محصّل)')}</span><ArrowDownLeft size={18}/></div>
    <strong>{money(payable,locale)}</strong>
   </article>
   <article className="kpi-card kpi-warn">
    <div className="line spread"><span className="small muted">{t('Delivery fees due','مستحق على المطعم (رسوم توصيل)')}</span><ArrowUpRight size={18}/></div>
    <strong>{money(receivable,locale)}</strong>
   </article>
   <article className="kpi-card kpi-net">
    <div className="line spread"><span className="small muted">{t('Net balance','صافي المستحق للمطعم')}</span><Scale size={18}/></div>
    <strong>{money(net,locale)}</strong>
   </article>
  </div>

  <div className="table-scroll">
   <table>
    <thead>
     <tr>
      <th>{t('Date','التاريخ')}</th>
      <th>{t('Reference','المرجع / الطلب')}</th>
      <th>{t('Movement','نوع الحركة')}</th>
      <th>{t('For restaurant','مستحق للمطعم')}</th>
      <th>{t('Fees / Due','مستحق على المطعم')}</th>
     </tr>
    </thead>
    <tbody>
     {statement&&statement.rows.slice().reverse().map(row=>{
      const payLine=row.lines.find(l=>l.account==='restaurant_payable')
      const recLine=row.lines.find(l=>l.account==='restaurant_receivable')
      const payAmt=payLine?-payLine.minor/100:0
      const recAmt=recLine?recLine.minor/100:0
      return <tr key={row.id}>
       <td>{new Date(row.at).toLocaleString(locale,{dateStyle:'short',timeStyle:'short',timeZone:'Africa/Cairo'})}</td>
       <td><code dir="ltr">{row.reference.slice(0,18)}</code></td>
       <td><span className="badge">{kindText(row.kind)}</span></td>
       <td className={payAmt>0?'amt-good':payAmt<0?'amt-muted':''}>{payAmt!==0?money(payAmt,locale):'—'}</td>
       <td className={recAmt>0?'amt-warn':recAmt<0?'amt-muted':''}>{recAmt!==0?money(recAmt,locale):'—'}</td>
      </tr>
     })}
    </tbody>
   </table>
   {(!statement||statement.rows.length===0)&&<p className="empty">{t('No posted financial movements in this period.','لا توجد حركات مالية مسجلة في هذه الفترة بعد.')}</p>}
  </div>
 </section>
}
