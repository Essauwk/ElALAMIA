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
<title>لوحة تحكم المطور السرية (Super Power) | العالمية إكسبرس</title>
<link rel="icon" type="image/png" href="/admin/logo.png">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:system-ui,-apple-system,Segoe UI,Tahoma,sans-serif;background:#091020;color:#e2e8f0;min-height:100vh;padding:20px 14px}
.wrap{max-width:1180px;margin:0 auto;display:grid;gap:16px}
.head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;background:#111c36;border:1px solid #22345c;border-radius:18px;padding:16px 20px}
.brand{display:flex;align-items:center;gap:12px}
.brand img{width:46px;height:46px;border-radius:12px;background:#fff;padding:4px;object-fit:contain}
h1{font-size:1.25rem;font-weight:900;color:#fff}
h2{font-size:1.02rem;font-weight:800;color:#fff;margin-bottom:8px}
.muted{color:#94a3b8;font-size:.84rem}
.tabs{display:flex;gap:8px;flex-wrap:wrap}
.tab{background:#111c36;border:1px solid #22345c;color:#cbd5e1;padding:10px 16px;border-radius:12px;font-weight:800;font-size:.88rem;cursor:pointer}
.tab.active{background:#2563eb;border-color:#3b82f6;color:#fff}
.card{background:#111c36;border:1px solid #22345c;border-radius:18px;padding:18px;display:grid;gap:14px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:10px}
.stat{background:#091020;border:1px solid #1e2f54;border-radius:14px;padding:13px;text-align:center}
.stat strong{display:block;font-size:1.45rem;color:#38bdf8;font-weight:900}
.stat span{font-size:.78rem;color:#94a3b8}
label{display:grid;gap:5px;font-size:.84rem;font-weight:700;color:#cbd5e1}
input,select{background:#091020;border:1.5px solid #263a66;border-radius:10px;padding:10px 12px;color:#fff;font-size:.9rem;width:100%}
input[type=checkbox]{width:18px;height:18px}
input:focus,select:focus{outline:none;border-color:#38bdf8}
.grid3{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;align-items:end}
.btn{border:none;border-radius:10px;padding:9px 14px;font-weight:800;font-size:.85rem;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.btn:disabled{opacity:.5;cursor:not-allowed}
.btn-primary{background:#2563eb;color:#fff}
.btn-green{background:#059669;color:#fff}
.btn-amber{background:#d97706;color:#fff}
.btn-red{background:#dc2626;color:#fff}
.btn-ghost{background:#1e293b;color:#e2e8f0;border:1px solid #334155}
.sm{padding:5px 10px;font-size:.78rem;border-radius:8px}
table{width:100%;border-collapse:collapse;font-size:.86rem}
th,td{padding:10px 8px;border-bottom:1px solid #1e2f54;text-align:right;vertical-align:middle}
th{color:#94a3b8;font-weight:700;font-size:.78rem;white-space:nowrap}
code{background:#091020;border:1px solid #1e2f54;padding:2px 7px;border-radius:6px;font-size:.82rem;color:#7dd3fc}
.badge{display:inline-block;padding:3px 9px;border-radius:99px;font-size:.76rem;font-weight:800;background:#1e3a8a;color:#bfdbfe}
.badge-g{background:#064e3b;color:#a7f3d0}
.badge-r{background:#7f1d1d;color:#fecaca}
.msg{padding:12px 15px;border-radius:12px;font-weight:700;font-size:.88rem}
.msg-ok{background:#064e3b;border:1px solid #059669;color:#a7f3d0}
.msg-err{background:#7f1d1d;border:1px solid #dc2626;color:#fecaca}
.danger-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
.danger-box{background:#091020;border:1.5px solid #334155;border-radius:14px;padding:15px;display:grid;gap:10px}
.danger-box.hard{border-color:#7f1d1d}
.hidden{display:none!important}
.modal-bg{position:fixed;inset:0;background:rgba(0,0,0,.72);display:grid;place-items:center;z-index:999;padding:16px}
.modal{background:#111c36;border:1px solid #334155;border-radius:18px;padding:20px;width:min(100%,520px);display:grid;gap:12px;max-height:90vh;overflow:auto}
</style>
</head>
<body>
<div class="wrap">
 <header class="head">
  <div class="brand">
   <img src="/admin/logo.png" alt="Logo" onerror="this.style.display='none'">
   <div>
    <h1>⚡ لوحة تحكم المطور السرية (Super Power)</h1>
    <p class="muted">تحكم كامل في كل البيانات — الموظفين، المناديب، المطاعم، الطلبات، المناطق، النطاق الجغرافي، والنسخ الاحتياطي</p>
   </div>
  </div>
  <div style="display:flex;gap:8px;align-items:center">
   <span id="storeBadge" class="badge hidden"></span>
   <button id="refreshBtn" class="btn btn-ghost hidden" onclick="loadAll()">تحديث الكل</button>
   <button id="logoutBtn" class="btn btn-ghost hidden" onclick="logout()">خروج</button>
  </div>
 </header>

 <div id="alertBox" class="msg hidden"></div>

 <section id="loginCard" class="card" style="max-width:460px;margin:30px auto;width:100%">
  <h2>🔐 دخول المطور (Developer Console)</h2>
  <p class="muted">هذه الصفحة سرية وخاصة بالمطورين فقط ولها صلاحيات كاملة على النظام وقاعدة البيانات.</p>
  <form onsubmit="login(event)" style="display:grid;gap:12px">
   <label>كلمة مرور المطور (Password)
    <input id="tokenInput" type="password" dir="ltr" required autocomplete="off">
   </label>
   <button class="btn btn-primary" type="submit">دخول لوحة المطور</button>
  </form>
 </section>

 <div id="appBody" class="hidden" style="display:grid;gap:16px">
  <div class="tabs">
   <button class="tab active" onclick="showTab('overview',this)">📊 نظرة عامة والباك أب</button>
   <button class="tab" onclick="showTab('staff',this)">👥 الموظفين (<span id="cntStaff">0</span>)</button>
   <button class="tab" onclick="showTab('riders',this)">🏍️ المناديب (<span id="cntRiders">0</span>)</button>
   <button class="tab" onclick="showTab('restaurants',this)">🍽️ المطاعم (<span id="cntRests">0</span>)</button>
   <button class="tab" onclick="showTab('orders',this)">📦 الطلبات (<span id="cntOrders">0</span>)</button>
   <button class="tab" onclick="showTab('zones',this)">🗺️ المناطق والعملاء</button>
   <button class="tab" onclick="showTab('finance',this)">💰 القيود المالية</button>
  </div>

  <!-- TAB 1: OVERVIEW, GEOFENCE, BACKUP & RESET -->
  <div id="tab-overview" class="tab-pane" style="display:grid;gap:16px">
   <section class="card">
    <h2>📊 إحصائيات قاعدة البيانات المباشرة</h2>
    <div id="statsGrid" class="stats"></div>
   </section>

   <section class="card">
    <h2>📍 التحكم في النطاق الجغرافي (Geofence)</h2>
    <p class="muted">حدد المسافة المسموحة للمندوب علشان يقدر يضغط «تم التسليم» عند العميل أو «تم الاستلام» عند المطعم.</p>
    <div class="grid3">
     <label>نطاق التسليم عند العميل (متر)
      <input id="geoDelMeters" type="number" min="20" max="5000" value="250">
     </label>
     <label style="display:flex;align-items:center;gap:8px;padding-bottom:10px">
      <input id="geoDelOn" type="checkbox"> تفعيل إلزام القرب من العميل
     </label>
     <label>نطاق الاستلام عند المطعم (متر)
      <input id="geoPickMeters" type="number" min="20" max="5000" value="250">
     </label>
     <label style="display:flex;align-items:center;gap:8px;padding-bottom:10px">
      <input id="geoPickOn" type="checkbox"> تفعيل إلزام القرب من المطعم
     </label>
     <button class="btn btn-primary" onclick="saveOpsSettings()">💾 حفظ إعدادات النطاق</button>
    </div>
   </section>

   <section class="card">
    <h2>🗄️ النسخ الاحتياطي والاستعادة (Backup & Restore) وتصفير البيانات</h2>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
     <button class="btn btn-green" onclick="downloadBackup()">⬇️ تنزيل نسخة احتياطية كاملة (JSON)</button>
     <label class="btn btn-primary" style="display:inline-flex;cursor:pointer;width:auto">
      ⬆️ استعادة نسخة احتياطية (Restore JSON)
      <input type="file" accept=".json,application/json" style="display:none" onchange="restoreBackup(this)">
     </label>
    </div>
    <div class="danger-grid">
     <div class="danger-box">
      <strong style="color:#fbbf24">🧹 تصفير الطلبات والحسابات اليومية فقط</strong>
      <p class="muted">يمسح: الطلبات، الشيفتات، القيود المالية، سجل التتبع. يحتفظ بالمناطق والمطاعم والمناديب والعملاء والموظفين.</p>
      <button class="btn btn-amber" onclick="resetDb('operations')">تصفير الطلبات والحسابات</button>
     </div>
     <div class="danger-box hard">
      <strong style="color:#f87171">⚠️ تصفير قاعدة البيانات بالكامل (Factory Reset)</strong>
      <p class="muted">يمسح كل البيانات (المناطق، المطاعم، المناديب، العملاء، الطلبات، الحسابات). يحتفظ بحسابات الموظفين فقط.</p>
      <button class="btn btn-red" onclick="resetDb('full')">تصفير كامل لقاعدة البيانات</button>
     </div>
    </div>
   </section>
  </div>

  <!-- TAB 2: ADMIN STAFF -->
  <div id="tab-staff" class="tab-pane hidden">
   <section class="card">
    <h2>👥 إدارة مستخدمي لوحة الإدارة (/admin/)</h2>
    <form id="staffForm" onsubmit="saveStaff(event)" class="grid3">
     <label>معرّف الموظف (Staff ID)
      <input id="staffId" dir="ltr" required pattern="[A-Za-z0-9._-]{2,100}">
     </label>
     <label>كلمة المرور (Password)
      <input id="staffPass" dir="ltr" required minlength="4">
     </label>
     <label>الصلاحية (Role)
      <select id="staffRole">
       <option value="owner">owner — مدير عام (كل الصلاحيات)</option>
       <option value="system-admin">system-admin — مدير النظام</option>
       <option value="operations-manager">operations-manager — مدير عمليات</option>
       <option value="dispatcher">dispatcher — تشغيل وتوزيع</option>
       <option value="finance-manager">finance-manager — مدير مالي</option>
       <option value="accountant">accountant — محاسب</option>
       <option value="receipt-reviewer">receipt-reviewer — مراجعة الإيصالات</option>
      </select>
     </label>
     <button class="btn btn-primary" type="submit">➕ إضافة / تحديث الموظف</button>
    </form>
    <div style="overflow-x:auto"><table><thead><tr><th>Staff ID</th><th>الصلاحية</th><th>كلمة المرور</th><th>جلسات نشطة</th><th>تحكم</th></tr></thead><tbody id="staffTable"></tbody></table></div>
   </section>
  </div>

  <!-- TAB 3: RIDERS -->
  <div id="tab-riders" class="tab-pane hidden">
   <section class="card">
    <h2>🏍️ تحكم كامل في المناديب (تعديل / باسورد / حذف إجباري)</h2>
    <div style="overflow-x:auto"><table><thead><tr><th>المندوب</th><th>المستخدم</th><th>كلمة المرور</th><th>الهاتف</th><th>حد العهدة</th><th>الأرباح</th><th>العهدة</th><th>كم</th><th>الحالة</th><th>تحكم</th></tr></thead><tbody id="ridersTable"></tbody></table></div>
   </section>
  </div>

  <!-- TAB 4: RESTAURANTS -->
  <div id="tab-restaurants" class="tab-pane hidden">
   <section class="card">
    <h2>🍽️ تحكم كامل في المطاعم (تعديل / باسورد / نسب التوصيل / تسعير الكيلو / تجديد الكود / حذف)</h2>
    <div style="overflow-x:auto"><table><thead><tr><th>المطعم</th><th>المستخدم</th><th>كلمة المرور</th><th>كود الدخول</th><th>الهاتف</th><th>النسبة (شركة/مندوب)</th><th>تسعير الكيلو</th><th>تحكم</th></tr></thead><tbody id="restsTable"></tbody></table></div>
   </section>
  </div>

  <!-- TAB 5: ORDERS -->
  <div id="tab-orders" class="tab-pane hidden">
   <section class="card">
    <h2>📦 تحكم كامل في الطلبات (تعيين مندوب / تأكيد كود / تسليم يسمّع مالياً فوراً / حذف)</h2>
    <p class="muted">أي تغيير لحالة الطلب من هنا (مثل delivered) بيسمّع فوراً في أرباح وعهدة المندوب وحسابات المطعم والشركة كأن المندوب نفذه من التطبيق بالظبط.</p>
    <div style="overflow-x:auto"><table><thead><tr><th>الطلب</th><th>المطعم</th><th>العميل</th><th>المندوب</th><th>المسافة (مخطط/فعلي)</th><th>التوصيل</th><th>الحالة (حقيقية)</th><th>تحكم</th></tr></thead><tbody id="ordersTable"></tbody></table></div>
   </section>
  </div>

  <!-- TAB 6: ZONES & CUSTOMERS -->
  <div id="tab-zones" class="tab-pane hidden" style="display:grid;gap:16px">
   <section class="card">
    <h2>🗺️ المناطق (Zones)</h2>
    <div style="overflow-x:auto"><table><thead><tr><th>ID</th><th>الاسم</th><th>النقاط</th><th>الحالة</th><th>حذف إجباري</th></tr></thead><tbody id="zonesTable"></tbody></table></div>
   </section>
   <section class="card">
    <h2>🧾 قاعدة بيانات العملاء</h2>
    <div style="overflow-x:auto"><table><thead><tr><th>الاسم</th><th>الهاتف</th><th>العنوان</th><th>الطلبات</th><th>حذف</th></tr></thead><tbody id="customersTable"></tbody></table></div>
   </section>
  </div>

  <!-- TAB 7: FINANCE JOURNAL -->
  <div id="tab-finance" class="tab-pane hidden">
   <section class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
     <h2>💰 سجل القيود المالية المباشر (آخر 80 حركة)</h2>
     <button class="btn btn-red sm" onclick="clearFinance()">🧹 تصفير كل القيود المالية والأرباح والعهدة</button>
    </div>
    <div style="overflow-x:auto"><table><thead><tr><th>الوقت</th><th>النوع</th><th>المرجع</th><th>المندوب</th><th>المطعم</th><th>التفاصيل</th><th>حذف</th></tr></thead><tbody id="journalTable"></tbody></table></div>
   </section>
  </div>
 </div>
</div>

<div id="editModalBg" class="modal-bg hidden" onclick="if(event.target===this)closeModal()">
 <div class="modal">
  <h2 id="modalTitle">تعديل</h2>
  <form id="modalForm" style="display:grid;gap:10px"></form>
 </div>
</div>

<script>
const roleLabels={owner:'مدير عام (owner)','system-admin':'مدير النظام','operations-manager':'مدير عمليات',dispatcher:'توزيع','finance-manager':'مدير مالي',accountant:'محاسب','receipt-reviewer':'مراجعة إيصالات'};
let token=sessionStorage.getItem('alalamia.dev.token')||'';
let cache=null;

function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function showMsg(text,ok){const el=document.getElementById('alertBox');el.textContent=text;el.className='msg '+(ok?'msg-ok':'msg-err');}
function hideMsg(){document.getElementById('alertBox').className='msg hidden';}
function showTab(name,btn){
 document.querySelectorAll('.tab-pane').forEach(p=>p.classList.add('hidden'));
 document.querySelectorAll('.tab').forEach(b=>b.classList.remove('active'));
 document.getElementById('tab-'+name).classList.remove('hidden');
 if(btn)btn.classList.add('active');
}
function closeModal(){document.getElementById('editModalBg').classList.add('hidden');}

async function req(path,opts={}){
 const res=await fetch('/api/dev-console/'+path,{...opts,headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,...(opts.headers||{})}});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'Request failed ('+res.status+')');
 return data;
}

async function login(e){
 e.preventDefault();hideMsg();
 token=document.getElementById('tokenInput').value.trim();
 try{await loadAll();sessionStorage.setItem('alalamia.dev.token',token);}
 catch(err){token='';showMsg('كلمة مرور المطور غير صحيحة: '+err.message,false);}
}
function logout(){
 sessionStorage.removeItem('alalamia.dev.token');token='';
 document.getElementById('loginCard').classList.remove('hidden');
 document.getElementById('appBody').classList.add('hidden');
 ['logoutBtn','refreshBtn','storeBadge'].forEach(id=>document.getElementById(id).classList.add('hidden'));
 hideMsg();
}

async function loadAll(){
 const d=await req('full-data');
 cache=d;
 document.getElementById('loginCard').classList.add('hidden');
 document.getElementById('appBody').classList.remove('hidden');
 ['logoutBtn','refreshBtn','storeBadge'].forEach(id=>document.getElementById(id).classList.remove('hidden'));
 document.getElementById('storeBadge').textContent='DB: '+d.store.toUpperCase();

 document.getElementById('cntStaff').textContent=d.staffAccounts.length;
 document.getElementById('cntRiders').textContent=d.riders.length;
 document.getElementById('cntRests').textContent=d.restaurants.length;
 document.getElementById('cntOrders').textContent=d.orders.length;

 const s=d.stats;
 document.getElementById('statsGrid').innerHTML=[
  ['الطلبات',s.orders],['طلبات نشطة',s.activeOrders],['المناديب',s.riders],['المطاعم',s.restaurants],
  ['المناطق',s.zones],['العملاء',s.customers],['الشيفتات',s.shifts],['القيود المالية',s.journal]
 ].map(([l,v])=>'<div class="stat"><strong>'+v+'</strong><span>'+l+'</span></div>').join('');

 document.getElementById('geoDelMeters').value=d.opsSettings?.deliveryGeofenceMeters??250;
 document.getElementById('geoDelOn').checked=Boolean(d.opsSettings?.enforceDeliveryGeofence);
 document.getElementById('geoPickMeters').value=d.opsSettings?.pickupGeofenceMeters??250;
 document.getElementById('geoPickOn').checked=Boolean(d.opsSettings?.enforcePickupGeofence);

 // Staff table
 document.getElementById('staffTable').innerHTML=d.staffAccounts.length?d.staffAccounts.map(a=>'<tr>'+
  '<td dir="ltr"><strong>'+esc(a.id)+'</strong></td>'+
  '<td><span class="badge">'+(roleLabels[a.role]||a.role)+'</span></td>'+
  '<td>'+(a.hasPassword?'✓ مفعّلة':'—')+'</td><td>'+a.activeSessions+'</td>'+
  '<td><button class="btn btn-red sm" onclick="deleteStaff(\\''+esc(a.id)+'\\')">حذف</button></td></tr>').join('')
  :'<tr><td colspan="5" class="muted" style="text-align:center">لا يوجد موظفون</td></tr>';

 // Riders table
 document.getElementById('ridersTable').innerHTML=d.riders.length?d.riders.map(r=>'<tr>'+
  '<td><strong>'+esc(r.name)+'</strong><br><span class="muted">'+esc(r.id)+'</span></td>'+
  '<td dir="ltr"><code>'+esc(r.username||r.id)+'</code></td>'+
  '<td dir="ltr"><code>'+esc(r.visiblePassword||'123456')+'</code></td>'+
  '<td dir="ltr">'+esc(r.phone||'—')+'</td>'+
  '<td>'+r.debtLimit+' ج</td>'+
  '<td style="color:#4ade80;font-weight:800">'+r.earnings+' ج</td>'+
  '<td style="color:#fbbf24;font-weight:800">'+r.cashDue+' ج</td>'+
  '<td dir="ltr">'+r.totalKm+' km</td>'+
  '<td><span class="badge '+(r.onShift?'badge-g':'badge-r')+'">'+(r.onShift?'أونلاين':'أوفلاين')+'</span></td>'+
  '<td style="display:flex;gap:4px;flex-wrap:wrap">'+
   '<button class="btn btn-primary sm" onclick="editRider(\\''+esc(r.id)+'\\')">تعديل</button>'+
   (r.cashDue>0?'<button class="btn btn-green sm" onclick="settleRider(\\''+esc(r.id)+'\\','+r.cashDue+')">تصفير عهدة</button>':'')+
   '<button class="btn btn-amber sm" onclick="adjustRider(\\''+esc(r.id)+'\\',\\''+esc(r.name)+'\\')">± مالياً</button>'+
   '<button class="btn btn-ghost sm" onclick="toggleShift(\\''+esc(r.id)+'\\','+(!r.onShift)+')">'+(r.onShift?'إنهاء شيفت':'بدء شيفت')+'</button>'+
   '<button class="btn btn-red sm" onclick="delItem(\\'riders\\',\\''+esc(r.id)+'\\',\\''+esc(r.name)+'\\')">حذف</button>'+
  '</td></tr>').join('')
  :'<tr><td colspan="10" class="muted" style="text-align:center">لا يوجد مناديب</td></tr>';

 // Restaurants table
 document.getElementById('restsTable').innerHTML=d.restaurants.length?d.restaurants.map(r=>'<tr>'+
  '<td><strong>'+esc(r.name)+'</strong><br><span class="muted">'+esc(r.id)+'</span></td>'+
  '<td dir="ltr"><code>'+esc(r.username||'—')+'</code></td>'+
  '<td dir="ltr"><code>'+esc(r.visiblePassword||'—')+'</code></td>'+
  '<td dir="ltr"><code>'+esc(r.accessCode.slice(0,12))+'…</code></td>'+
  '<td dir="ltr">'+esc(r.phone||'—')+'</td>'+
  '<td><span class="badge">'+(r.companySharePercent??30)+'% / '+(r.riderSharePercent??70)+'%</span></td>'+
  '<td class="muted">'+(r.baseIncludedKm??0)+'كم · +'+(r.extraKmFee??0)+'ج / برا '+(r.outOfZoneKmFee??0)+'ج</td>'+
  '<td style="display:flex;gap:4px;flex-wrap:wrap"><button class="btn btn-primary sm" onclick="editRest(\\''+esc(r.id)+'\\')">تعديل</button><button class="btn btn-ghost sm" onclick="rotateCode(\\''+esc(r.id)+'\\')">تجديد كود</button><button class="btn btn-red sm" onclick="delItem(\\'restaurants\\',\\''+esc(r.id)+'\\',\\''+esc(r.name)+'\\')">حذف</button></td></tr>').join('')
  :'<tr><td colspan="8" class="muted" style="text-align:center">لا يوجد مطاعم</td></tr>';

 // Orders table
 const restName=id=>(d.restaurants.find(x=>x.id===id)?.name||id);
 document.getElementById('ordersTable').innerHTML=d.orders.length?d.orders.map(o=>'<tr>'+
  '<td dir="ltr"><code>'+esc(o.id.slice(0,14))+'</code><br><span class="muted">كود: '+esc(o.pickupCode||'—')+(o.pickupVerifiedAt?' ✓':'')+'</span></td>'+
  '<td>'+esc(restName(o.restaurantId))+'</td>'+
  '<td>'+esc(o.details?.customerName||'—')+'</td>'+
  '<td><select style="width:auto;padding:4px 7px;font-size:.78rem" onchange="assignOrderRider(\\''+esc(o.id)+'\\',this.value)"><option value="">— بدون —</option>'+
   d.riders.map(r=>'<option value="'+esc(r.id)+'" '+(o.riderId===r.id?'selected':'')+'>'+esc(r.name)+'</option>').join('')+
  '</select></td>'+
  '<td dir="ltr"><strong>'+(o.distanceKm!==undefined?o.distanceKm+' km':'—')+'</strong> / '+(o.actualDistanceKm??0)+' km'+(o.outOfZoneDelivery?'<br><span class="badge badge-r">برا الزون</span>':'')+'</td>'+
  '<td>'+(o.finance?((o.finance.rule.feeMinor/100).toFixed(0)+' ج'):'—')+'</td>'+
  '<td><select style="width:auto;padding:5px 8px;font-size:.8rem" onchange="setOrderStatus(\\''+esc(o.id)+'\\',this.value)">'+
   ['queued','assigned','picked_up','delivered','cancelled','failed'].map(st=>'<option value="'+st+'" '+(o.status===st?'selected':'')+'>'+st+'</option>').join('')+
  '</select></td>'+
  '<td style="display:flex;gap:4px;flex-wrap:wrap">'+
   (!o.pickupVerifiedAt&&o.status==='assigned'?'<button class="btn btn-green sm" onclick="verifyOrderPickup(\\''+esc(o.id)+'\\')">تأكيد كود</button>':'')+
   '<button class="btn btn-red sm" onclick="delItem(\\'orders\\',\\''+esc(o.id)+'\\',\\''+esc(o.id)+'\\')">حذف</button>'+
  '</td></tr>').join('')
  :'<tr><td colspan="8" class="muted" style="text-align:center">لا توجد طلبات</td></tr>';

 // Finance journal table
 document.getElementById('journalTable').innerHTML=(d.journal&&d.journal.length)?d.journal.map(j=>'<tr>'+
  '<td class="muted">'+new Date(j.at).toLocaleString('ar-EG')+'</td>'+
  '<td><span class="badge">'+esc(j.kind)+'</span></td>'+
  '<td dir="ltr"><code>'+esc((j.reference||'').slice(0,16))+'</code></td>'+
  '<td>'+esc(j.riderId||'—')+'</td>'+
  '<td>'+esc(j.restaurantId?restName(j.restaurantId):'—')+'</td>'+
  '<td dir="ltr" class="muted">'+j.lines.map(l=>l.account+': '+(l.minor/100)).join(' | ')+'</td>'+
  '<td><button class="btn btn-red sm" onclick="delItem(\\'journal\\',\\''+esc(j.id)+'\\',\\''+esc(j.reference||j.id)+'\\')">حذف</button></td></tr>').join('')
  :'<tr><td colspan="7" class="muted" style="text-align:center">لا توجد قيود مالية بعد</td></tr>';

 // Zones & Customers
 document.getElementById('zonesTable').innerHTML=d.zones.length?d.zones.map(z=>'<tr>'+
  '<td dir="ltr"><code>'+esc(z.id)+'</code></td><td><strong>'+esc(z.name)+'</strong></td><td>'+z.polygon.length+'</td>'+
  '<td><span class="badge '+(z.active?'badge-g':'badge-r')+'">'+(z.active?'نشطة':'موقوفة')+'</span></td>'+
  '<td><button class="btn btn-red sm" onclick="delItem(\\'zones\\',\\''+esc(z.id)+'\\',\\''+esc(z.name)+'\\')">حذف إجباري</button></td></tr>').join('')
  :'<tr><td colspan="5" class="muted" style="text-align:center">لا توجد مناطق</td></tr>';

 document.getElementById('customersTable').innerHTML=d.customers.length?d.customers.map(c=>'<tr>'+
  '<td><strong>'+esc(c.name)+'</strong></td><td dir="ltr"><code>'+esc(c.phone)+'</code></td><td>'+esc(c.address)+'</td><td>'+c.orderCount+'</td>'+
  '<td><button class="btn btn-red sm" onclick="delItem(\\'customers\\',\\''+esc(c.id)+'\\',\\''+esc(c.name)+'\\')">حذف</button></td></tr>').join('')
  :'<tr><td colspan="5" class="muted" style="text-align:center">لا يوجد عملاء</td></tr>';
}

async function saveOpsSettings(){
 hideMsg();
 try{
  await req('ops-settings',{method:'POST',body:JSON.stringify({
   deliveryGeofenceMeters:Number(document.getElementById('geoDelMeters').value),
   enforceDeliveryGeofence:document.getElementById('geoDelOn').checked,
   pickupGeofenceMeters:Number(document.getElementById('geoPickMeters').value),
   enforcePickupGeofence:document.getElementById('geoPickOn').checked
  })});
  showMsg('تم حفظ إعدادات النطاق الجغرافي بنجاح ✓',true);
  await loadAll();
 }catch(err){showMsg(err.message,false);}
}

async function saveStaff(e){
 e.preventDefault();hideMsg();
 try{
  const staffId=document.getElementById('staffId').value.trim();
  await req('staff',{method:'POST',body:JSON.stringify({staffId,password:document.getElementById('staffPass').value,role:document.getElementById('staffRole').value})});
  document.getElementById('staffForm').reset();
  showMsg('تم حفظ الموظف «'+staffId+'» بنجاح ✓',true);
  await loadAll();
 }catch(err){showMsg(err.message,false);}
}
async function deleteStaff(id){
 if(!confirm('حذف الموظف «'+id+'»؟'))return;
 try{await req('staff/'+encodeURIComponent(id),{method:'DELETE'});showMsg('تم الحذف ✓',true);await loadAll();}catch(err){showMsg(err.message,false);}
}
async function delItem(kind,id,label){
 if(!confirm('تحذير: حذف إجباري لـ «'+label+'» من قاعدة البيانات؟'))return;
 try{await req(kind+'/'+encodeURIComponent(id),{method:'DELETE'});showMsg('تم الحذف الإجباري لـ «'+label+'» ✓',true);await loadAll();}catch(err){showMsg(err.message,false);}
}
async function setOrderStatus(id,status){
 try{await req('orders/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify({status})});showMsg('تم تحديث حالة الطلب إلى '+status+' وتسميعها في الحسابات ✓',true);await loadAll();}catch(err){showMsg(err.message,false);await loadAll();}
}
async function assignOrderRider(id,riderId){
 if(!riderId)return;
 try{await req('orders/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify({riderId})});showMsg('تم تعيين المندوب للطلب ✓',true);await loadAll();}catch(err){showMsg(err.message,false);}
}
async function verifyOrderPickup(id){
 try{await req('orders/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify({pickupVerified:true})});showMsg('تم تأكيد كود الاستلام للطلب ✓',true);await loadAll();}catch(err){showMsg(err.message,false);}
}
async function settleRider(id,due){
 if(!confirm('تأكيد تصفير عهدة المندوب بالكامل ('+due+' ج)؟'))return;
 try{await req('riders/'+encodeURIComponent(id)+'/settle',{method:'POST',body:'{}'});showMsg('تم تصفير العهدة وتسجيلها مالياً ✓',true);await loadAll();}catch(err){showMsg(err.message,false);}
}
async function adjustRider(id,name){
 const kind=confirm('اضغط OK لإضافة مكافأة (Bonus) لـ '+name+'، أو Cancel لتسجيل خصم (Deduction)')?'rider-bonus':'rider-deduction';
 const amt=prompt((kind==='rider-bonus'?'مبلغ المكافأة':'مبلغ الخصم')+' بالجنيه:');
 if(!amt||isNaN(Number(amt))||Number(amt)<=0)return;
 const reason=prompt('السبب:')||'تعديل من لوحة المطور';
 try{await req('riders/'+encodeURIComponent(id)+'/adjust',{method:'POST',body:JSON.stringify({kind,amount:Number(amt),reason})});showMsg('تم تسجيل التعديل المالي بنجاح ✓',true);await loadAll();}catch(err){showMsg(err.message,false);}
}
async function toggleShift(id,start){
 try{await req('riders/'+encodeURIComponent(id)+'/shift',{method:'POST',body:JSON.stringify({action:start?'start':'end'})});showMsg(start?'تم بدء شيفت المندوب ✓':'تم إنهاء شيفت المندوب ✓',true);await loadAll();}catch(err){showMsg(err.message,false);}
}
async function rotateCode(id){
 if(!confirm('تجديد رمز الدخول للمطعم؟ (الرمز القديم سيتوقف)'))return;
 try{const r=await req('restaurants/'+encodeURIComponent(id)+'/rotate-code',{method:'POST',body:'{}'});showMsg('تم تجديد الكود: '+r.code,true);await loadAll();}catch(err){showMsg(err.message,false);}
}
async function clearFinance(){
 if(!confirm('تأكيد تصفير كل القيود المالية والأرباح والعهدة والمستحقات بالكامل؟'))return;
 try{await req('clear-finance',{method:'POST',body:'{}'});showMsg('تم تصفير كل القيود المالية والأرباح والعهدة بنجاح ✓',true);await loadAll();}catch(err){showMsg(err.message,false);}
}

function editRider(id){
 const r=cache.riders.find(x=>x.id===id);if(!r)return;
 document.getElementById('modalTitle').textContent='تعديل المندوب: '+r.name;
 const f=document.getElementById('modalForm');
 f.innerHTML='<label>الاسم<input id="er_name" value="'+esc(r.name)+'" required></label>'+
  '<label>اسم المستخدم<input id="er_user" dir="ltr" value="'+esc(r.username||'')+'"></label>'+
  '<label>كلمة المرور (ظاهرة)<input id="er_pass" dir="ltr" value="'+esc(r.visiblePassword||'')+'" placeholder="اتركه فارغاً للإبقاء"></label>'+
  '<label>الهاتف<input id="er_phone" dir="ltr" value="'+esc(r.phone||'')+'"></label>'+
  '<label>حد العهدة (ج)<input id="er_limit" type="number" value="'+r.debtLimit+'" required></label>'+
  '<label style="display:flex;align-items:center;gap:8px"><input id="er_active" type="checkbox" '+(r.active?'checked':'')+'> الحساب نشط</label>'+
  '<div style="display:flex;gap:8px;margin-top:6px"><button class="btn btn-primary" type="submit">حفظ التعديلات</button><button class="btn btn-ghost" type="button" onclick="closeModal()">إلغاء</button></div>';
 f.onsubmit=async e=>{
  e.preventDefault();
  try{
   await req('riders/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify({
    name:document.getElementById('er_name').value,
    username:document.getElementById('er_user').value,
    password:document.getElementById('er_pass').value,
    phone:document.getElementById('er_phone').value,
    debtLimit:Number(document.getElementById('er_limit').value),
    active:document.getElementById('er_active').checked
   })});
   closeModal();showMsg('تم تحديث بيانات المندوب ✓',true);await loadAll();
  }catch(err){showMsg(err.message,false);}
 };
 document.getElementById('editModalBg').classList.remove('hidden');
}

function editRest(id){
 const r=cache.restaurants.find(x=>x.id===id);if(!r)return;
 document.getElementById('modalTitle').textContent='تعديل المطعم: '+r.name;
 const f=document.getElementById('modalForm');
 f.innerHTML='<label>الاسم<input id="es_name" value="'+esc(r.name)+'" required></label>'+
  '<label>اسم المستخدم لبوابة المطعم<input id="es_user" dir="ltr" value="'+esc(r.username||'')+'"></label>'+
  '<label>كلمة المرور (ظاهرة)<input id="es_pass" dir="ltr" value="'+esc(r.visiblePassword||'')+'" placeholder="اتركه فارغاً للإبقاء"></label>'+
  '<label>الهاتف<input id="es_phone" dir="ltr" value="'+esc(r.phone||'')+'"></label>'+
  '<label>نسبة الشركة من التوصيل (%)<input id="es_co" type="number" min="0" max="100" value="'+(r.companySharePercent??30)+'"></label>'+
  '<label>نسبة المندوب من التوصيل (%)<input id="es_ri" type="number" min="0" max="100" value="'+(r.riderSharePercent??70)+'"></label>'+
  '<label>الكيلومترات الأساسية المشمولة<input id="es_bkm" type="number" min="0" step="0.5" value="'+(r.baseIncludedKm??3)+'"></label>'+
  '<label>سعر كل كيلو زيادة داخل الزون (ج)<input id="es_ekm" type="number" min="0" step="0.5" value="'+(r.extraKmFee??0)+'"></label>'+
  '<label>سعر كل كيلو خارج الزون (ج)<input id="es_okm" type="number" min="0" step="0.5" value="'+(r.outOfZoneKmFee??0)+'"></label>'+
  '<label>دقائق إضافية لوقت التوصيل (Buffer)<input id="es_mins" type="number" min="0" step="1" value="'+(r.extraDeliveryMinutes??5)+'"></label>'+
  '<div style="display:flex;gap:8px;margin-top:6px"><button class="btn btn-primary" type="submit">حفظ التعديلات</button><button class="btn btn-ghost" type="button" onclick="closeModal()">إلغاء</button></div>';
 f.onsubmit=async e=>{
  e.preventDefault();
  try{
   await req('restaurants/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify({
    name:document.getElementById('es_name').value,
    username:document.getElementById('es_user').value,
    password:document.getElementById('es_pass').value,
    phone:document.getElementById('es_phone').value,
    companySharePercent:Number(document.getElementById('es_co').value),
    riderSharePercent:Number(document.getElementById('es_ri').value),
    baseIncludedKm:Number(document.getElementById('es_bkm').value),
    extraKmFee:Number(document.getElementById('es_ekm').value),
    outOfZoneKmFee:Number(document.getElementById('es_okm').value),
    extraDeliveryMinutes:Number(document.getElementById('es_mins').value)
   })});
   closeModal();showMsg('تم تحديث بيانات المطعم ونسب التوصيل ✓',true);await loadAll();
  }catch(err){showMsg(err.message,false);}
 };
 document.getElementById('editModalBg').classList.remove('hidden');
}

async function resetDb(mode){
 hideMsg();
 if(mode==='operations'){
  if(!confirm('تأكيد تصفير الطلبات والحسابات اليومية فقط؟'))return;
 }else{
  if(prompt('اكتب RESET لتأكيد التصفير الكامل:')!=='RESET'){showMsg('تم الإلغاء.',false);return;}
 }
 try{await req('reset',{method:'POST',body:JSON.stringify({mode})});showMsg('تم التصفير بنجاح ✓',true);await loadAll();}catch(err){showMsg(err.message,false);}
}

async function downloadBackup(){
 hideMsg();
 try{
  const res=await fetch('/api/dev-console/backup',{headers:{'Authorization':'Bearer '+token}});
  if(!res.ok)throw new Error('تعذر تنزيل النسخة الاحتياطية');
  const blob=await res.blob();
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download='alalamia-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();
  URL.revokeObjectURL(url);
  showMsg('تم تنزيل النسخة الاحتياطية الكاملة بنجاح ✓',true);
 }catch(err){showMsg(err.message,false);}
}

async function restoreBackup(input){
 const file=input.files?.[0];
 input.value='';
 if(!file)return;
 if(!confirm('تحذير: استعادة النسخة الاحتياطية ستستبدل البيانات الحالية بالكامل ببيانات الملف «'+file.name+'». متابعة؟'))return;
 hideMsg();
 try{
  const text=await file.text();
  const backup=JSON.parse(text);
  await req('restore',{method:'POST',body:JSON.stringify({backup})});
  showMsg('تمت استعادة قاعدة البيانات من النسخة الاحتياطية بنجاح ✓',true);
  await loadAll();
 }catch(err){showMsg('فشل استعادة النسخة الاحتياطية: '+err.message,false);}
}

if(token){loadAll().catch(()=>logout());}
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
