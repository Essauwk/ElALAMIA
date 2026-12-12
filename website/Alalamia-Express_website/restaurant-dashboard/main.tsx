import {useEffect,useRef,useState,type FormEvent} from 'react'
import {createRoot} from 'react-dom/client'
import {Bike,ReceiptText,UploadCloud,PackageCheck,CheckCircle2,ScanLine,PenLine,MapPin} from 'lucide-react'
import {api,json} from '../shared/api'
import type {CustomerRecord,Order,Restaurant,RestaurantTracking} from '../shared/model'
import {TrackingMap,type MapMarker,type MapRoute} from '../shared/TrackingMap'
import {useLive} from '../shared/realtime'
import {Statement} from './Statement'
import '../shared/style.css'
import './portal.css'

type PublicOrder=Pick<Order,'id'|'status'|'created'|'estimate'|'pickedUp'|'delivered'|'actual'|'pickupVerifiedAt'>
type OrderFormFields={name:string;phone:string;address:string;itemsText:string;mapsLink:string;deliveryFee:string;total:string;coordinates:string;reference:string}
type ScanResult={id:string;status:string;progress:number;confidence?:number|null;fields?:Partial<OrderFormFields>;rawText?:string;warnings?:string[];order?:PublicOrder}

const emptyFields:OrderFormFields={name:'',phone:'',address:'',itemsText:'',mapsLink:'',deliveryFee:'25',total:'',coordinates:'',reference:''}
const statuses={queued:['Waiting for a rider','بانتظار مندوب'],offered:['Waiting for a rider','بانتظار مندوب'],assigned:['Rider assigned','تم تعيين مندوب'],picked_up:['Out for delivery','الطلب في الطريق'],delivered:['Delivered','تم التسليم'],cancelled:['Cancelled','تم الإلغاء'],failed:['Failed delivery','تعذر التسليم']} as const

function Portal(){
 const [token,setToken]=useState(()=>sessionStorage.getItem('alalamia.restaurant')??'')
 const [loginMode,setLoginMode]=useState<'password'|'code'>('password')
 const [username,setUsername]=useState('')
 const [password,setPassword]=useState('')
 const [code,setCode]=useState('')
 const [session,setSession]=useState<Restaurant>()
 const [brand,setBrand]=useState<{name?:string;logo?:string}>(()=>{
  try{return JSON.parse(localStorage.getItem('alalamia.restaurant.brand')??'{}') as {name?:string;logo?:string}}catch{return {}}
 })
 const [orders,setOrders]=useState<PublicOrder[]>([])
 const [tracking,setTracking]=useState<RestaurantTracking>()
 const [selectedOrder,setSelectedOrder]=useState('')
 const [stream,setStream]=useState(false)
 useLive(token?'restaurant/live':undefined,token,setTracking,setStream)

 const [mode,setMode]=useState<'manual'|'ocr'>('manual')
 const [preview,setPreview]=useState('')
 const [scanId,setScanId]=useState('')
 const [scanStatus,setScanStatus]=useState('')
 const [scanProgress,setScanProgress]=useState(0)
 const [scanConfidence,setScanConfidence]=useState<number|null>(null)
 const [scanRawText,setScanRawText]=useState('')
 const [fields,setFields]=useState<OrderFormFields>(emptyFields)
 const [fieldsLoaded,setFieldsLoaded]=useState(false)
 const [pickupInputs,setPickupInputs]=useState<Record<string,string>>({})
 const [verifyingId,setVerifyingId]=useState('')

 const [arabic,setArabic]=useState(()=>localStorage.getItem('alalamia.portal.lang')!=='en')
 const t=(en:string,ar:string)=>arabic?ar:en
 const statusLabel=(status:Order['status'])=>statuses[status][arabic?1:0]
 useEffect(()=>{document.documentElement.dir=arabic?'rtl':'ltr';document.documentElement.lang=arabic?'ar':'en';localStorage.setItem('alalamia.portal.lang',arabic?'ar':'en')},[arabic])

 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [notice,setNotice]=useState('')
 const [requestedOrder,setRequestedOrder]=useState('')
 const [customerMatches,setCustomerMatches]=useState<CustomerRecord[]>([])
 const [custQuery,setCustQuery]=useState('')
 const fileVersion=useRef(0)

 // Auto-suggest repeat customers by name or phone
 useEffect(()=>{
  const q=custQuery.trim()
  if(!token||q.length<2){setCustomerMatches([]);return}
  const abort=new AbortController()
  const timer=setTimeout(async()=>{
   try{
    const rows=await api<CustomerRecord[]>('restaurant/customers?q='+encodeURIComponent(q),{headers:{Authorization:'Bearer '+token},signal:abort.signal})
    if(!abort.signal.aborted){
     setCustomerMatches(rows)
     // Auto-fill instantly if an exact phone match is found and address is still empty
     const cleanQ=q.replace(/[\s()-]+/g,'')
     const exact=rows.find(c=>c.phone.replace(/[\s()-]+/g,'')===cleanQ)
     if(exact&&cleanQ.length>=10){
      setFields(cur=>({
       ...cur,
       name:cur.name||exact.name,
       phone:exact.phone,
       address:cur.address||exact.address,
       mapsLink:cur.mapsLink||exact.mapsLink||''
      }))
     }
    }
   }catch{/* ignore */}
  },220)
  return()=>{abort.abort();clearTimeout(timer)}
 },[token,custQuery])

 function applyCustomer(c:CustomerRecord){
  setFields(cur=>({
   ...cur,
   name:c.name,
   phone:c.phone,
   address:c.address,
   mapsLink:c.mapsLink??''
  }))
  setCustomerMatches([])
  setCustQuery('')
 }

 useEffect(()=>{
  const params=new URLSearchParams(location.search)
  const rid=params.get('restaurant')?.trim()
  if(!rid)return
  void api<{name:string;logo?:string|null}>('restaurant/brand/'+encodeURIComponent(rid)).then(res=>{
   const next={name:res.name,logo:res.logo??undefined}
   setBrand(next)
   localStorage.setItem('alalamia.restaurant.brand',JSON.stringify(next))
  }).catch(()=>{})
 },[])

 useEffect(()=>{
  if(!token)return
  let active=true
  const headers={Authorization:'Bearer '+token}
  async function refresh(){
   try{
    const [shop,history,positions]=await Promise.all([api<Restaurant>('restaurant/session',{headers}),api<PublicOrder[]>('restaurant/orders',{headers}),stream?undefined:api<RestaurantTracking>('restaurant/tracking',{headers})])
    if(active){
     setSession(shop);setOrders(history);if(positions)setTracking(positions)
     const nextBrand={name:shop.name,logo:shop.logo}
     setBrand(nextBrand)
     localStorage.setItem('alalamia.restaurant.brand',JSON.stringify(nextBrand))
    }
   }catch(e){if(active)setError((e as Error).message)}
  }
  void refresh()
  const timer=setInterval(refresh,1800)
  return()=>{active=false;clearInterval(timer)}
 },[token,stream])

 // Poll OCR progress while scanning a receipt image
 useEffect(()=>{
  if(!token||!scanId||fieldsLoaded)return
  let active=true
  const headers={Authorization:'Bearer '+token}
  let timer:ReturnType<typeof setTimeout>|undefined
  async function poll(){
   try{
    const res=await api<ScanResult>('restaurant/receipt-scan/'+scanId,{headers})
    if(!active)return
    setScanStatus(res.status)
    setScanProgress(res.progress)
    setScanConfidence(res.confidence??null)
    if(res.order){
     const ord=res.order
     setOrders(all=>[ord,...all.filter(o=>o.id!==ord.id)])
     setNotice(t('Order already created · ','تم إنشاء هذا الطلب مسبقاً · ')+ord.id)
     setRequestedOrder(ord.id)
     reset()
     return
    }
    if(res.status!=='queued'&&res.status!=='processing'){
     setScanRawText(res.rawText??'')
     if(res.fields){
      const f=res.fields
      setFields(cur=>({
       ...emptyFields,
       ...cur,
       name:f.name||cur.name,
       phone:f.phone||cur.phone,
       address:f.address||cur.address,
       itemsText:f.itemsText||cur.itemsText,
       total:f.total||cur.total,
       deliveryFee:f.deliveryFee||cur.deliveryFee||'25',
       reference:f.reference||cur.reference,
       coordinates:f.coordinates||cur.coordinates
      }))
     }
     setFieldsLoaded(true)
     return
    }
   }catch{/* retry */}
   if(active)timer=setTimeout(()=>void poll(),700)
  }
  void poll()
  return()=>{active=false;clearTimeout(timer)}
 },[token,scanId,fieldsLoaded])

 async function login(e:FormEvent){
  e.preventDefault()
  setBusy(true);setError('')
  try{
   if(loginMode==='password'){
    const res=await api<{token:string;restaurant:Restaurant}>('restaurant/login',json({username:username.trim(),password}))
    sessionStorage.setItem('alalamia.restaurant',res.token)
    setSession(res.restaurant);setToken(res.token);setPassword('')
   }else{
    const value=code.trim()
    const shop=await api<Restaurant>('restaurant/session',{headers:{Authorization:'Bearer '+value}})
    sessionStorage.setItem('alalamia.restaurant',value)
    setSession(shop);setToken(value);setCode('')
   }
  }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }

 function reset(){
  fileVersion.current++
  setPreview('');setScanId('');setScanStatus('');setScanProgress(0);setScanConfidence(null);setScanRawText('');setFields(emptyFields);setFieldsLoaded(false)
 }

 async function verifyPickupCode(orderId:string){
  const entered=(pickupInputs[orderId]??'').trim()
  if(!entered){setError(t('Enter the 4-digit code shown on the rider app','أدخل كود الاستلام الظاهر على موبايل المندوب'));return}
  setVerifyingId(orderId);setError('');setNotice('')
  try{
   const res=await api<{ok:boolean;pickupVerifiedAt:number;order:PublicOrder}>('restaurant/orders/'+encodeURIComponent(orderId)+'/verify-pickup',{...json({code:entered}),headers:{Authorization:'Bearer '+token}})
   setOrders(all=>all.map(o=>o.id===orderId?res.order:o))
   setTracking(cur=>cur?{...cur,orders:cur.orders.map(o=>o.id===orderId?{...o,pickupVerifiedAt:res.pickupVerifiedAt}:o)}:cur)
   setPickupInputs(cur=>({...cur,[orderId]:''}))
   setNotice(t('Pickup code verified! The rider can now start delivery.','تم تأكيد كود الاستلام بنجاح ✓ — المندوب يقدر يضغط «تم الاستلام» ويبدأ التوصيل الآن.'))
  }catch(err){
   setError((err as Error).message)
  }finally{setVerifyingId('')}
 }

 function logout(){
  sessionStorage.removeItem('alalamia.restaurant')
  setToken('');setSession(undefined);setOrders([]);setTracking(undefined);setSelectedOrder('');setStream(false);setError('');setNotice('');setRequestedOrder('');reset()
 }

 function choose(file?:File){
  reset();setError('');setNotice('')
  if(!file)return
  if(!file.type.startsWith('image/')){setError(t('Please choose an image file.','يرجى اختيار ملف صورة.'));return}
  if(file.size>25*1024*1024){setError(t('Image is too large (max 25 MB).','حجم الصورة كبير جداً (الحد الأقصى ٢٥ ميغابايت).'));return}
  const version=fileVersion.current
  const reader=new FileReader()
  reader.onload=()=>{
   if(version!==fileVersion.current)return
   const rawUrl=String(reader.result)
   const image=new Image()
   image.onload=()=>{
    if(version!==fileVersion.current)return
    // Keep crisp lossless PNG for receipts when small enough, else high-quality JPEG so Arabic dots stay razor sharp
    const maxDim=1800
    let w=image.naturalWidth||image.width,h=image.naturalHeight||image.height
    if(w>maxDim||h>maxDim){
     const scale=maxDim/Math.max(w,h)
     w=Math.round(w*scale);h=Math.round(h*scale)
    }
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d')
    if(ctx){
     ctx.fillStyle='#ffffff'
     ctx.fillRect(0,0,w,h)
     ctx.drawImage(image,0,0,w,h)
     let out=canvas.toDataURL('image/png')
     if(out.length>2_800_000)out=canvas.toDataURL('image/jpeg',0.95)
     setPreview(out)
     void startScan(out,version)
    }else{
     setPreview(rawUrl)
     void startScan(rawUrl,version)
    }
   }
   image.onerror=()=>{if(version===fileVersion.current)setError(t('The image could not be decoded. Try PNG or JPG.','تعذر فتح الصورة. جرّب صورة بصيغة JPG أو PNG.'))}
   image.src=rawUrl
  }
  reader.onerror=()=>setError(t('The image could not be read.','تعذر قراءة الملف.'))
  reader.readAsDataURL(file)
 }

 async function startScan(dataUrl:string,version:number){
  setScanStatus('queued');setScanProgress(5);setError('')
  try{
   const res=await api<ScanResult>('restaurant/receipt-scan',{...json({image:dataUrl}),headers:{Authorization:'Bearer '+token}})
   if(version!==fileVersion.current)return
   if(res.order){
    const ord=res.order
    setOrders(all=>[ord,...all.filter(o=>o.id!==ord.id)])
    setNotice(t('Order already created · ','تم إنشاء هذا الطلب مسبقاً · ')+ord.id)
    setRequestedOrder(ord.id)
    reset()
    return
   }
   setScanId(res.id)
   setScanStatus(res.status)
   setScanProgress(res.progress)
  }catch(e){
   if(version===fileVersion.current)setError((e as Error).message)
  }
 }

 async function submitOrder(e:FormEvent){
  e.preventDefault()
  setBusy(true);setError('');setNotice('')
  try{
   const endpoint=mode==='ocr'&&scanId?'restaurant/receipt-scan/'+scanId+'/confirm':'restaurant/manual-order'
   const payload=mode==='ocr'&&scanId?{fields}:fields
   const res=await api<{id:string;status:string;order:PublicOrder}>(endpoint,{...json(payload),headers:{Authorization:'Bearer '+token}})
   const ord=res.order
   setOrders(all=>[ord,...all.filter(o=>o.id!==ord.id)])
   setNotice(t('Order dispatched to riders · ','تم إرسال الطلب للمندوبين بنجاح · ')+ord.id)
   setRequestedOrder(ord.id)
   setSelectedOrder(ord.id)
   reset()
  }catch(err){
   setError((err as Error).message)
  }finally{setBusy(false)}
 }

 const setField=<K extends keyof OrderFormFields>(key:K,val:OrderFormFields[K])=>setFields(cur=>({...cur,[key]:val}))
 const scanning=mode==='ocr'&&Boolean(scanId)&&!fieldsLoaded
 const order=tracking?.orders.find(o=>o.id===selectedOrder)??tracking?.orders.at(-1)
 const waiting=(tracking?.orders.find(o=>o.id===requestedOrder)?.status??orders.find(o=>o.id===requestedOrder)?.status)==='queued'
 const markers:MapMarker[]=tracking?[{id:tracking.restaurant.id,point:tracking.restaurant.position,label:tracking.restaurant.name,kind:'restaurant',color:'#7c3aed'}]:[]
 if(order?.location)markers.push({id:order.id,point:order.location,label:order.riderName??t('Assigned rider','المندوب المعيّن'),kind:'rider',color:'#2172ed'})
 if(order?.customerLocation)markers.push({id:order.id+'-cust',point:order.customerLocation,label:order.customerName||t('Customer','العميل'),kind:'customer',color:'#059669'})
 let route:MapRoute|undefined
 if(tracking&&order){
  if(order.status==='picked_up'&&order.customerLocation){
   route={from:order.location??tracking.restaurant.position,to:order.customerLocation,color:'#059669'}
  }else if(order.status==='assigned'&&order.location){
   route={from:order.location,to:tracking.restaurant.position,color:'#2172ed'}
  }else if(order.customerLocation){
   route={from:tracking.restaurant.position,to:order.customerLocation,color:'#7c3aed'}
  }
 }

 const orderFieldsForm=(
  <form className="ocr-form stack" onSubmit={submitOrder}>
   <div className="ocr-fields">
    <label>{t('Customer name','اسم العميل')}<input value={fields.name} onChange={e=>{setField('name',e.target.value);setCustQuery(e.target.value)}} placeholder={t('e.g. Ahmed Ali','مثال: أحمد علي')} disabled={scanning||busy}/></label>
    <label>{t('Customer phone *','رقم هاتف العميل *')}<input required dir="ltr" value={fields.phone} onChange={e=>{setField('phone',e.target.value);setCustQuery(e.target.value)}} placeholder="01012345678" disabled={scanning||busy}/></label>
    {customerMatches.length>0&&<div className="full-span cust-suggest-box">
     <span className="small muted">{t('Saved repeat customers — click to auto-fill','عملاء مسجلون سابقاً — اضغط لملء البيانات تلقائياً')}:</span>
     <div className="cust-suggest-list">
      {customerMatches.map(c=><button key={c.id} type="button" className="cust-suggest-btn" onClick={()=>applyCustomer(c)}>
       <strong>{c.name}</strong>
       <span dir="ltr">{c.phone}</span>
       <span className="muted">{c.address}</span>
      </button>)}
     </div>
    </div>}
    <label className="full-span">{t('Delivery address (detailed) *','عنوان التوصيل بالتفصيل *')}<input required value={fields.address} onChange={e=>setField('address',e.target.value)} placeholder={t('City, street, building, floor, landmark…','المدينة، الشارع، العمارة، الدور، علامة مميزة…')} disabled={scanning||busy}/></label>
    <label className="full-span">
     <span className="line" style={{gap:5}}><MapPin size={15}/>{t('Google Maps link for customer (optional)','لينك جوجل مابس لعنوان العميل (اختياري)')}</span>
     <input dir="ltr" value={fields.mapsLink} onChange={e=>setField('mapsLink',e.target.value)} placeholder="https://maps.app.goo.gl/... أو https://maps.google.com/?q=31.13,30.64" disabled={scanning||busy}/>
    </label>
    <label className="full-span">{t('Order details / Items','تفاصيل الأوردر (الأصناف)')}
     <textarea rows={2} value={fields.itemsText} onChange={e=>setField('itemsText',e.target.value)} placeholder={t('e.g. 2 Chicken Shawarma + 1 Fries + Pepsi','مثال: ٢ شاورما فراخ + ١ بطاطس + بيبسي')} disabled={scanning||busy}/>
    </label>
    <label>{t('Delivery fee (EGP) *','سعر التوصيل (ج) *')}<input required dir="ltr" type="number" step="1" min="1" value={fields.deliveryFee} onChange={e=>setField('deliveryFee',e.target.value)} placeholder="25" disabled={scanning||busy}/></label>
    <label>{t('Order value (info only, optional)','قيمة الأوردر (للمعلومية فقط — اختياري)')}<input dir="ltr" type="number" step="0.5" min="0" value={fields.total} onChange={e=>setField('total',e.target.value)} placeholder="150" disabled={scanning||busy}/></label>
    <label>{t('Receipt / Order ref','رقم الفاتورة (اختياري)')}<input dir="ltr" value={fields.reference} onChange={e=>setField('reference',e.target.value)} placeholder="1042" disabled={scanning||busy}/></label>
   </div>
   <button className="btn primary confirm-btn" disabled={scanning||busy||(mode==='ocr'&&!scanId)}>
    {scanning?t('Reading receipt…','جاري قراءة الإيصال…'):busy?t('Sending order…','جارٍ إرسال الطلب…'):t('Confirm & Request Rider','تأكيد البيانات وطلب مندوب')}
   </button>
  </form>
 )

 return <>
  <header className="portal-head">
   <div className="bound line spread">
    <div className="line">
     <span className="brand-icon"><img src={session?.logo||brand.logo||'./logo.png'} alt={session?.name||'Alalamia Express'}/></span>
     <div><strong>{session?.name||'Alalamia Express'}</strong><p className="muted small">{session?t('Powered by Alalamia Express','بوابة المطعم · العالمية إكسبرس'):t('Restaurant portal','بوابة المطعم')}</p></div>
    </div>
    <div className="line">
     <button className="btn" onClick={()=>setArabic(a=>!a)}>{arabic?'English':'العربية'}</button>
     {session&&<button className="btn" onClick={logout} disabled={busy}>{t('Sign out','تسجيل الخروج')}</button>}
    </div>
   </div>
  </header>

  <main className="bound stack portal-main">
   {error&&<p className="error" role="alert">{error}</p>}
   {!session?
    <section className="panel stack login">
     <div className="login-brand-box">
      <img src={brand.logo||'./logo.png'} alt={brand.name||'Alalamia Express'} className="login-logo"/>
      {brand.name&&<p className="muted small" style={{textAlign:'center',marginTop:6}}>{brand.name}</p>}
     </div>
     <h1 style={{textAlign:'center'}}>{t('Restaurant sign-in','دخول المطعم')}</h1>
     <div className="line" style={{justifyContent:'center',gap:8}}>
      <button type="button" className={'btn '+(loginMode==='password'?'primary':'')} onClick={()=>{setLoginMode('password');setError('')}}>{t('Username & Password','اسم المستخدم وكلمة المرور')}</button>
      <button type="button" className={'btn '+(loginMode==='code'?'primary':'')} onClick={()=>{setLoginMode('code');setError('')}}>{t('Access Code','رمز الدخول')}</button>
     </div>
     <form className="stack" onSubmit={login}>
      {loginMode==='password'?<>
       <label>{t('Username','اسم المستخدم')}<input required dir="ltr" value={username} onChange={e=>setUsername(e.target.value)} autoComplete="username" placeholder="مثال: essa_rest"/></label>
       <label>{t('Password','كلمة المرور')}<input required dir="ltr" type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password"/></label>
      </>:
       <label>{t('Access code','رمز الدخول')}<input required dir="ltr" type="password" value={code} onChange={e=>setCode(e.target.value)} autoComplete="off"/></label>
      }
      <button className="btn primary" disabled={busy}>{t('Sign in','دخول')}</button>
     </form>
    </section>
   :<>
    <section className="hero stack">
     <div className="line" style={{gap:16}}>
      {session.logo&&<span className="hero-rest-logo"><img src={session.logo} alt={session.name}/></span>}
      <div className="stack" style={{gap:4}}>
       <h1>{session.name}</h1>
       <p>{session.formattedAddress}</p>
      </div>
     </div>
     <Bike className="hero-art" aria-hidden="true"/>
    </section>

    <section className="panel stack">
     <div className="line spread">
      <div className="line"><ReceiptText size={20}/><h2>{t('Request a Rider','طلب مندوب جديد')}</h2></div>
      <div className="mode-tabs line">
       <button type="button" className={'btn '+(mode==='manual'?'primary':'')} onClick={()=>{setMode('manual');setError('')}}><PenLine size={15}/>{t('Manual entry','إدخال يدوي')}</button>
       <button type="button" className={'btn '+(mode==='ocr'?'primary':'')} onClick={()=>{setMode('ocr');setError('')}}><ScanLine size={15}/>{t('Scan receipt (OCR)','قراءة صورة ريسيت')}</button>
       {mode==='ocr'&&preview&&<button type="button" className="btn" onClick={reset} disabled={busy}>{t('Replace image','تغيير الصورة')}</button>}
      </div>
     </div>

     {mode==='manual'?
      orderFieldsForm
     :!preview?
      <label className="upload" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();choose(e.dataTransfer.files[0])}}>
       <UploadCloud size={32}/>
       <strong>{t('Drop or choose a receipt image','اسحب أو اختر صورة الريسيت')}</strong>
       <span className="muted small">{t('OCR reads the receipt automatically and lets you review or edit every field','هيتم قراءة بيانات الريسيت تلقائياً وتقدر تعدل أي خانة يدوياً قبل التأكيد')}</span>
       <input type="file" accept="image/*" onChange={e=>choose(e.target.files?.[0])}/>
      </label>
     :
      <div className="ocr-workspace">
       <div className="ocr-image-col stack">
        <img src={preview} alt={t('Receipt preview','معاينة الريسيت')} className="receipt-preview"/>
        {scanning?
         <div className="ocr-status">
          <div className="line spread"><span className="line small"><ScanLine size={16}/>{t('Reading receipt with OCR…','جاري قراءة الريسيت…')}</span><strong>{scanProgress}%</strong></div>
          <progress max={100} value={scanProgress}/>
         </div>
        :
         <div className="ocr-status ocr-done line spread">
          <span className="line small"><CheckCircle2 size={16}/>{scanStatus==='failed'?t('Could not auto-read clearly — edit fields manually','الصورة غير واضحة — أدخل البيانات يدوياً'):t('Receipt scanned — review or edit any field','تمت قراءة الريسيت — راجع أو عدّل أي خانة')}</span>
          {scanConfidence!==null&&<span className="badge good">{t('Confidence','دقة')} {scanConfidence}%</span>}
         </div>
        }
        {scanRawText&&<details style={{background:'#f8fafc',border:'1px solid #e2e8f0',borderRadius:10,padding:'8px 10px',fontSize:'.8rem'}}>
         <summary style={{cursor:'pointer',fontWeight:700,color:'#334155'}}>{t('Raw OCR text (click to view)','النص المقروء من الصورة (اضغط للعرض)')}</summary>
         <pre style={{whiteSpace:'pre-wrap',marginTop:8,fontFamily:'inherit',color:'#475569',maxHeight:160,overflow:'auto'}}>{scanRawText}</pre>
        </details>}
       </div>
       {orderFieldsForm}
      </div>
     }
    </section>

    {notice&&<p className="panel wrap-id notice-ok" role="status">{notice}</p>}
    {session&&waiting&&<p className="panel" role="status">{t('Waiting for an available rider in your zone. Dispatch retries automatically.','بانتظار مندوب متاح جوه منطقتك. النظام بيوزّع الطلب تلقائياً أول ما مندوب يبقى متاح.')}</p>}

    <div className="portal-grid">
     {tracking&&<section className="panel stack">
      <div className="line spread"><h2>{t('Live Order Tracking','متابعة الطلب المباشرة')}</h2></div>
      {!!tracking.orders.length&&<label>{t('Tracked order','الطلب المتابَع')}<select value={order?.id??''} onChange={e=>setSelectedOrder(e.target.value)}>{[...tracking.orders].reverse().map(item=><option key={item.id} value={item.id}>{item.id}</option>)}</select></label>}
      <TrackingMap markers={markers} route={route} label="Restaurant, rider and customer route map" simulationLabel="Live map"/>
      {order&&<div className="line spread"><span className="badge">{order.approaching?t('Rider approaching','المندوب يقترب'):statusLabel(order.status)}</span>{order.riderName&&<strong>{order.riderName}</strong>}{order.status==='assigned'&&order.arrivalAt&&<span className="small">{t('ETA','الوصول المتوقع')} · {new Date(order.arrivalAt).toLocaleTimeString(arabic?'ar-EG':'en-EG',{timeZone:'Africa/Cairo'})}</span>}</div>}
      {order&&order.status==='assigned'&&(
       order.pickupVerifiedAt
        ?<div style={{background:'#ecfdf5',border:'1px solid #86efac',color:'#166534',borderRadius:12,padding:'10px 14px',fontWeight:700,fontSize:'.9rem'}}>
          ✓ {t('Pickup code verified — rider can confirm pickup now','تم تأكيد كود الاستلام ✓ — المندوب يقدر يضغط «تم الاستلام» ويبدأ رحلته الآن')}
         </div>
        :<div style={{background:'#fffbeb',border:'1.5px solid #fcd34d',borderRadius:14,padding:'12px 14px',display:'grid',gap:8}}>
          <strong style={{color:'#92400e',fontSize:'.92rem'}}>🔐 {t('Verify rider pickup code before handover','تأكيد كود المندوب قبل تسليم الأوردر (للأمان)')}</strong>
          <p className="small muted" style={{margin:0}}>{t('Ask the rider for the 4-digit code shown on their app and enter it here to unlock pickup.','اطلب من المندوب الكود المكوّن من 4 أرقام الظاهر في تطبيقه وأدخله هنا لتفعيل زر الاستلام عنده.')}</p>
          <div className="line" style={{gap:8}}>
           <input
            dir="ltr"
            maxLength={6}
            placeholder="مثال: 4821"
            value={pickupInputs[order.id]??''}
            onChange={e=>setPickupInputs(cur=>({...cur,[order.id]:e.target.value}))}
            style={{maxWidth:160,textAlign:'center',fontWeight:800,fontSize:'1.1rem',letterSpacing:3}}
           />
           <button type="button" className="btn primary" disabled={verifyingId===order.id} onClick={()=>void verifyPickupCode(order.id)}>
            {verifyingId===order.id?t('Verifying…','جاري التأكيد…'):t('Confirm Handover','تأكيد تسليم الطلب للمندوب')}
           </button>
          </div>
         </div>
      )}
     </section>}

     <section className="panel stack">
      <div className="line"><PackageCheck size={19}/><h2>{t('Order history','سجل الطلبات')}</h2></div>
      {!orders.length?<p className="empty">{t('Your deliveries will appear here.','ستظهر طلبات التوصيل هنا.')}</p>
       :<div className="orders-list">{[...orders].sort((a,b)=>b.created-a.created).map(o=><article className="history stack" key={o.id}><div className="line spread"><strong>{new Date(o.created).toLocaleString(arabic?'ar-EG':'en-EG',{dateStyle:'short',timeStyle:'short',timeZone:'Africa/Cairo'})}</strong><span className={'badge '+(o.status==='delivered'?'good':o.status==='queued'?'warn':'')}>{statusLabel(o.status)}</span></div><span dir="ltr" className="small wrap-id muted">{o.id}</span></article>)}</div>}
     </section>
    </div>

    <Statement key={session.id} token={token} arabic={arabic}/>
   </>}
  </main>
 </>
}
createRoot(document.getElementById('root')!).render(<Portal/>)
