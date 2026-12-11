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

 if(p==='/'||p==='/app'||p==='/download'){
  const hasApk=existsSync(resolve(rootDir,'public','alalamia-courier.apk'))
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'})
  res.end(landingHtml(hasApk))
  return true
 }

 return false
}
