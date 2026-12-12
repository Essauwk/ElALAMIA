import {existsSync,readFileSync,statSync} from 'node:fs'
import {extname,join,normalize,resolve} from 'node:path'
import type {IncomingMessage,ServerResponse} from 'node:http'

const mime:Record<string,string>={
 '.html':'text/html; charset=utf-8',
 '.js':'application/javascript; charset=utf-8',
 '.css':'text/css; charset=utf-8',
 '.json':'application/json; charset=utf-8',
 '.png':'image/png',
 '.jpg':'image/jpeg',
 '.jpeg':'image/jpeg',
 '.svg':'image/svg+xml',
 '.webp':'image/webp',
 '.ico':'image/x-icon',
 '.woff2':'font/woff2',
 '.apk':'application/vnd.android.package-archive'
}

const rootDir=process.cwd()

function serveFile(res:ServerResponse,filePath:string,downloadName?:string){
 const data=readFileSync(filePath)
 const headers:Record<string,string|number>={
  'Content-Type':mime[extname(filePath).toLowerCase()]??'application/octet-stream',
  'Content-Length':data.length,
  'Cache-Control':filePath.endsWith('.html')?'no-cache':'public, max-age=3600'
 }
 if(downloadName)headers['Content-Disposition']=`attachment; filename="${downloadName}"`
 res.writeHead(200,headers)
 res.end(data)
}

function serveSpa(res:ServerResponse,distDir:string,subPath:string){
 const absDist=resolve(rootDir,distDir)
 if(!existsSync(absDist))return false
 const clean=subPath.replace(/^\/+/,'')
 const candidate=clean?resolve(absDist,normalize(clean)):join(absDist,'index.html')
 if(candidate.startsWith(absDist)&&existsSync(candidate)&&statSync(candidate).isFile()){
  serveFile(res,candidate)
  return true
 }
 const indexFile=join(absDist,'index.html')
 if(existsSync(indexFile)){
  serveFile(res,indexFile)
  return true
 }
 return false
}

function landingHtml(hasApk:boolean){
 return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>العالمية إكسبرس | Alalamia Express</title>
<link rel="icon" type="image/png" href="/admin/logo.png">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:system-ui,-apple-system,Segoe UI,Tahoma,sans-serif;background:linear-gradient(155deg,#0d2047 0%,#16356e 60%,#0f2757 100%);min-height:100vh;color:#fff;display:flex;align-items:center;justify-content:center;padding:20px}
.card{width:min(100%,460px);background:#fff;color:#111c33;border-radius:26px;padding:32px 26px;box-shadow:0 24px 60px rgba(0,0,0,.35);text-align:center}
.logo{width:96px;height:96px;object-fit:contain;padding:10px;border-radius:22px;background:#f4f7fc;border:1px solid #e2e9f5;margin:0 auto 14px;display:block}
h1{font-size:1.65rem;font-weight:900;color:#0d2047;margin-bottom:6px}
p{color:#64748b;font-size:.92rem;margin-bottom:24px;line-height:1.6}
.btns{display:grid;gap:12px}
a.btn{display:flex;align-items:center;justify-content:center;gap:10px;padding:15px 18px;border-radius:15px;text-decoration:none;font-weight:800;font-size:1rem;transition:transform .12s,opacity .15s}
a.btn:active{transform:scale(.98)}
.apk{background:linear-gradient(135deg,#0f9d6b,#059669);color:#fff;box-shadow:0 8px 20px rgba(15,157,107,.32)}
.rest{background:#1558d6;color:#fff;box-shadow:0 6px 16px rgba(21,88,214,.25)}
.admin{background:#f3f6fc;color:#0d2047;border:1.5px solid #d5e1f2}
.note{margin-top:18px;font-size:.78rem;color:#64748b}
</style>
</head>
<body>
<main class="card">
<img src="/admin/logo.png" alt="العالمية إكسبرس" class="logo" onerror="this.style.display='none'">
<h1>العالمية إكسبرس</h1>
<p>منصة التوصيل المتكاملة — الإدارة، المطاعم، وتطبيق المندوبين</p>
<div class="btns">
${hasApk?'<a class="btn apk" href="/download/alalamia-courier.apk">📱 تحميل تطبيق المندوب (Android APK)</a>':'<a class="btn apk" href="#soon" style="opacity:.6;pointer-events:none">📱 تطبيق المندوب — جاري رفع النسخة</a>'}
<a class="btn rest" href="/restaurant/">🍽️ دخول بوابة المطاعم</a>
<a class="btn admin" href="/admin/">🛡️ دخول لوحة الإدارة</a>
</div>
<p class="note">تطبيق المندوب يعمل مباشرة على خوادم العالمية إكسبرس</p>
</main>
</body>
</html>`
}

function devConsoleHtml(){
 return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>لوحة تحكم المطور | العالمية إكسبرس</title>
<link rel="icon" type="image/png" href="/admin/logo.png">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:system-ui,-apple-system,Segoe UI,Tahoma,sans-serif;background:#0b1324;color:#e2e8f0;min-height:100vh;padding:24px 16px}
.wrap{max-width:960px;margin:0 auto;display:grid;gap:18px}
.head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;background:#111c36;border:1px solid #22345c;border-radius:18px;padding:18px 22px}
.brand{display:flex;align-items:center;gap:12px}
.brand img{width:46px;height:46px;border-radius:12px;background:#fff;padding:4px;object-fit:contain}
h1{font-size:1.3rem;font-weight:900;color:#fff}
h2{font-size:1.05rem;font-weight:800;color:#fff;margin-bottom:12px}
.muted{color:#94a3b8;font-size:.86rem}
.card{background:#111c36;border:1px solid #22345c;border-radius:18px;padding:20px;display:grid;gap:14px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}
.stat{background:#0b1324;border:1px solid #1e2f54;border-radius:14px;padding:14px;text-align:center}
.stat strong{display:block;font-size:1.5rem;color:#38bdf8;font-weight:900}
.stat span{font-size:.8rem;color:#94a3b8}
label{display:grid;gap:6px;font-size:.86rem;font-weight:700;color:#cbd5e1}
input,select{background:#0b1324;border:1.5px solid #263a66;border-radius:11px;padding:11px 13px;color:#fff;font-size:.94rem;width:100%}
input:focus,select:focus{outline:none;border-color:#38bdf8}
.grid3{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;align-items:end}
.btn{border:none;border-radius:11px;padding:11px 16px;font-weight:800;font-size:.9rem;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:7px;transition:opacity .15s}
.btn:disabled{opacity:.5;cursor:not-allowed}
.btn-primary{background:#2563eb;color:#fff}
.btn-green{background:#059669;color:#fff}
.btn-amber{background:#d97706;color:#fff}
.btn-red{background:#dc2626;color:#fff}
.btn-ghost{background:#1e293b;color:#e2e8f0;border:1px solid #334155}
table{width:100%;border-collapse:collapse;font-size:.9rem}
th,td{padding:11px 10px;border-bottom:1px solid #1e2f54;text-align:right}
th{color:#94a3b8;font-weight:700;font-size:.82rem}
.badge{display:inline-block;padding:3px 10px;border-radius:99px;font-size:.78rem;font-weight:800;background:#1e3a8a;color:#bfdbfe}
.msg{padding:12px 15px;border-radius:12px;font-weight:700;font-size:.9rem}
.msg-ok{background:#064e3b;border:1px solid #059669;color:#a7f3d0}
.msg-err{background:#7f1d1d;border:1px solid #dc2626;color:#fecaca}
.danger-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
.danger-box{background:#0b1324;border:1.5px solid #334155;border-radius:14px;padding:16px;display:grid;gap:10px}
.danger-box.hard{border-color:#7f1d1d}
.hidden{display:none!important}
</style>
</head>
<body>
<div class="wrap">
 <header class="head">
  <div class="brand">
   <img src="/admin/logo.png" alt="Logo" onerror="this.style.display='none'">
   <div>
    <h1>🛠️ لوحة تحكم المطور (Developer Console)</h1>
    <p class="muted">إدارة حسابات موظفي لوحة الإدارة + تصفير ونسخ قاعدة البيانات</p>
   </div>
  </div>
  <div style="display:flex;gap:8px;align-items:center">
   <span id="storeBadge" class="badge hidden"></span>
   <button id="refreshBtn" class="btn btn-ghost hidden" onclick="loadOverview()">تحديث</button>
   <button id="logoutBtn" class="btn btn-ghost hidden" onclick="logout()">تسجيل خروج</button>
  </div>
 </header>

 <div id="alertBox" class="msg hidden"></div>

 <section id="loginCard" class="card" style="max-width:460px;margin:30px auto;width:100%">
  <h2>🔐 دخول المطور (Developer Console)</h2>
  <p class="muted">هذه الصفحة خاصة بالمطور فقط وغير مربوطة بالصفحات العامة.</p>
  <form onsubmit="login(event)" style="display:grid;gap:12px">
   <label>كلمة مرور المطور (Password)
    <input id="tokenInput" type="password" dir="ltr" required placeholder="أدخل كلمة مرور المطور" autocomplete="off">
   </label>
   <button class="btn btn-primary" type="submit">دخول لوحة المطور</button>
  </form>
 </section>

 <div id="appBody" class="hidden" style="display:grid;gap:18px">
  <section class="card">
   <h2>📊 حالة قاعدة البيانات المباشرة</h2>
   <div id="statsGrid" class="stats"></div>
  </section>

  <section class="card">
   <h2>👥 إدارة مستخدمي لوحة الإدارة (/admin/)</h2>
   <p class="muted">أضف أو عدّل أي موظف بصلاحيته، وهيقدر يسجل دخول فوراً من صفحة <code>/admin/</code> بـ Staff ID + Password.</p>
   <form id="staffForm" onsubmit="saveStaff(event)" class="grid3">
    <label>معرّف الموظف (Staff ID)
     <input id="staffId" dir="ltr" required placeholder="مثال: ahmed_ops" pattern="[A-Za-z0-9._-]{2,100}">
    </label>
    <label>كلمة المرور (Password)
     <input id="staffPass" dir="ltr" required minlength="4" placeholder="كلمة سر قوية">
    </label>
    <label>الصلاحية (Role)
     <select id="staffRole">
      <option value="owner">owner — مدير عام (كل الصلاحيات)</option>
      <option value="system-admin">system-admin — مدير النظام (حسابات ومطاعم ومناديب)</option>
      <option value="operations-manager">operations-manager — مدير عمليات (مناطق ومطاعم ومناديب)</option>
      <option value="dispatcher">dispatcher — تشغيل وتوزيع طلبات</option>
      <option value="finance-manager">finance-manager — مدير مالي (حسابات واعتماد تسويات)</option>
      <option value="accountant">accountant — محاسب (قراءة وطلبات مالية)</option>
      <option value="receipt-reviewer">receipt-reviewer — مراجعة الإيصالات فقط</option>
     </select>
    </label>
    <button class="btn btn-primary" type="submit">➕ إضافة / تحديث الموظف</button>
   </form>

   <div style="overflow-x:auto">
    <table>
     <thead>
      <tr>
       <th>معرّف الموظف (Staff ID)</th>
       <th>الصلاحية (Role)</th>
       <th>كلمة المرور</th>
       <th>جلسات نشطة</th>
       <th>تحكم</th>
      </tr>
     </thead>
     <tbody id="staffTable"></tbody>
    </table>
   </div>
  </section>

  <section class="card">
   <h2>🗄️ النسخ الاحتياطي وتصفير قاعدة البيانات (Database Reset)</h2>
   <div style="display:flex;gap:10px;flex-wrap:wrap">
    <button class="btn btn-green" onclick="downloadBackup()">⬇️ تنزيل نسخة احتياطية كاملة (JSON Backup)</button>
   </div>
   <div class="danger-grid">
    <div class="danger-box">
     <strong style="color:#fbbf24">🧹 تصفير الطلبات والحسابات اليومية فقط</strong>
     <p class="muted">يمسح: الطلبات (Orders)، الشيفتات، القيود المالية، سجل التتبع، والإشعارات.<br><strong style="color:#a7f3d0">يحتفظ بـ:</strong> المناطق، المطاعم، المناديب، العملاء، وحسابات الموظفين.</p>
     <button class="btn btn-amber" onclick="resetDb('operations')">تصفير الطلبات والحسابات</button>
    </div>
    <div class="danger-box hard">
     <strong style="color:#f87171">⚠️ تصفير قاعدة البيانات بالكامل (Factory Reset)</strong>
     <p class="muted">يمسح كل البيانات (المناطق، المطاعم، المناديب، العملاء، الطلبات، الحسابات).<br><strong style="color:#a7f3d0">يحتفظ فقط بـ:</strong> حسابات موظفي لوحة الإدارة.</p>
     <button class="btn btn-red" onclick="resetDb('full')">تصفير كامل لقاعدة البيانات</button>
    </div>
   </div>
  </section>
 </div>
</div>

<script>
const roleLabels={owner:'مدير عام (owner)','system-admin':'مدير النظام (system-admin)','operations-manager':'مدير عمليات (operations-manager)',dispatcher:'توزيع (dispatcher)','finance-manager':'مدير مالي (finance-manager)',accountant:'محاسب (accountant)','receipt-reviewer':'مراجعة إيصالات (receipt-reviewer)'};
let token=sessionStorage.getItem('alalamia.dev.token')||'';

function showMsg(text,ok){
 const el=document.getElementById('alertBox');
 el.textContent=text;
 el.className='msg '+(ok?'msg-ok':'msg-err');
}
function hideMsg(){document.getElementById('alertBox').className='msg hidden';}

async function req(path,opts={}){
 const res=await fetch('/api/dev-console/'+path,{
  ...opts,
  headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,...(opts.headers||{})}
 });
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'Request failed ('+res.status+')');
 return data;
}

async function login(e){
 e.preventDefault();
 hideMsg();
 token=document.getElementById('tokenInput').value.trim();
 try{
  await loadOverview();
  sessionStorage.setItem('alalamia.dev.token',token);
 }catch(err){
  token='';
  showMsg('كلمة مرور المطور غير صحيحة: '+err.message,false);
 }
}

function logout(){
 sessionStorage.removeItem('alalamia.dev.token');
 token='';
 document.getElementById('loginCard').classList.remove('hidden');
 document.getElementById('appBody').classList.add('hidden');
 document.getElementById('logoutBtn').classList.add('hidden');
 document.getElementById('refreshBtn').classList.add('hidden');
 document.getElementById('storeBadge').classList.add('hidden');
 hideMsg();
}

async function loadOverview(){
 const data=await req('overview');
 document.getElementById('loginCard').classList.add('hidden');
 document.getElementById('appBody').classList.remove('hidden');
 document.getElementById('logoutBtn').classList.remove('hidden');
 document.getElementById('refreshBtn').classList.remove('hidden');
 const sb=document.getElementById('storeBadge');
 sb.textContent='DB: '+data.store.toUpperCase();
 sb.classList.remove('hidden');

 const s=data.stats;
 document.getElementById('statsGrid').innerHTML=[
  ['الطلبات الكلية',s.orders],
  ['طلبات نشطة',s.activeOrders],
  ['المناديب',s.riders],
  ['المطاعم',s.restaurants],
  ['المناطق',s.zones],
  ['العملاء',s.customers],
  ['الشيفتات',s.shifts],
  ['القيود المالية',s.journal]
 ].map(([label,val])=>'<div class="stat"><strong>'+val+'</strong><span>'+label+'</span></div>').join('');

 const tbody=document.getElementById('staffTable');
 if(!data.staffAccounts.length){
  tbody.innerHTML='<tr><td colspan="5" class="muted" style="text-align:center;padding:20px">لا يوجد موظفون مضافون بعد — أضف أول موظف من الأعلى</td></tr>';
 }else{
  tbody.innerHTML=data.staffAccounts.map(a=>'<tr>'+
   '<td dir="ltr" style="font-weight:800">'+escapeHtml(a.id)+'</td>'+
   '<td><span class="badge">'+(roleLabels[a.role]||a.role)+'</span></td>'+
   '<td>'+(a.hasPassword?'✓ مفعّلة':'—')+'</td>'+
   '<td>'+a.activeSessions+'</td>'+
   '<td><button class="btn btn-red" style="padding:6px 12px;font-size:.8rem" onclick="deleteStaff(\\''+escapeHtml(a.id)+'\\')">حذف</button></td>'+
  '</tr>').join('');
 }
}

function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

async function saveStaff(e){
 e.preventDefault();
 hideMsg();
 const staffId=document.getElementById('staffId').value.trim();
 const password=document.getElementById('staffPass').value;
 const role=document.getElementById('staffRole').value;
 try{
  await req('staff',{method:'POST',body:JSON.stringify({staffId,password,role})});
  document.getElementById('staffForm').reset();
  showMsg('تم حفظ حساب الموظف «'+staffId+'» بنجاح ✓ — يقدر يدخل دلوقتي على /admin/',true);
  await loadOverview();
 }catch(err){showMsg(err.message,false);}
}

async function deleteStaff(id){
 if(!confirm('هل أنت متأكد من حذف حساب الموظف «'+id+'»؟'))return;
 hideMsg();
 try{
  await req('staff/'+encodeURIComponent(id),{method:'DELETE'});
  showMsg('تم حذف حساب الموظف «'+id+'» بنجاح.',true);
  await loadOverview();
 }catch(err){showMsg(err.message,false);}
}

async function resetDb(mode){
 hideMsg();
 if(mode==='operations'){
  if(!confirm('تأكيد: هيتم تصفير كل الطلبات والشيفتات والحسابات اليومية (مع الاحتفاظ بالمناطق والمطاعم والمناديب والموظفين). متابعة؟'))return;
 }else{
  const check=prompt('تحذير: ده هيمسح كل المناطق والمطاعم والمناديب والعملاء والطلبات! اكتب RESET للتأكيد:');
  if(check!=='RESET'){showMsg('تم إلغاء التصفير الكامل.',false);return;}
 }
 try{
  await req('reset',{method:'POST',body:JSON.stringify({mode})});
  showMsg(mode==='operations'?'تم تصفير الطلبات والحسابات بنجاح ✓ (المناطق والمطاعم والمناديب سليمة)':'تم التصفير الكامل لقاعدة البيانات بنجاح ✓',true);
  await loadOverview();
 }catch(err){showMsg(err.message,false);}
}

async function downloadBackup(){
 hideMsg();
 try{
  const res=await fetch('/api/dev-console/backup',{headers:{'Authorization':'Bearer '+token}});
  if(!res.ok)throw new Error('تعذر تنزيل النسخة الاحتياطية');
  const blob=await res.blob();
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download='alalamia-backup-'+new Date().toISOString().slice(0,10)+'.json';
  a.click();
  URL.revokeObjectURL(url);
  showMsg('تم تنزيل النسخة الاحتياطية بنجاح ✓',true);
 }catch(err){showMsg(err.message,false);}
}

if(token){loadOverview().catch(()=>logout());}
</script>
</body>
</html>`
}

export function handleStaticSite(req:IncomingMessage,res:ServerResponse):boolean{
 if(req.method!=='GET'&&req.method!=='HEAD')return false
 const url=new URL(req.url??'/','http://localhost')
 const p=url.pathname

 if(p==='/download/alalamia-courier.apk'){
  const apkPath=resolve(rootDir,'public','alalamia-courier.apk')
  if(!existsSync(apkPath)){
   res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'})
   res.end('APK file not uploaded yet')
   return true
  }
  serveFile(res,apkPath,'Alalamia-Express-Courier.apk')
  return true
 }

 if(p==='/admin'){
  res.writeHead(302,{Location:'/admin/'})
  res.end()
  return true
 }
 if(p.startsWith('/admin/')){
  return serveSpa(res,'admin-dashboard/dist',p.slice('/admin/'.length))
 }

 if(p==='/restaurant'){
  res.writeHead(302,{Location:'/restaurant/'})
  res.end()
  return true
 }
 if(p.startsWith('/restaurant/')){
  return serveSpa(res,'restaurant-dashboard/dist',p.slice('/restaurant/'.length))
 }

 if(p==='/dev-console'||p==='/dev-console/'){
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'})
  res.end(devConsoleHtml())
  return true
 }

 if(p==='/'||p==='/app'||p==='/download'){
  const hasApk=existsSync(resolve(rootDir,'public','alalamia-courier.apk'))
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'})
  res.end(landingHtml(hasApk))
  return true
 }

 return false
}
