export class ApiError extends Error{
 readonly status:number
 constructor(status:number,message:string){super(message);this.status=status}
}
export async function api<T>(path:string,options:RequestInit={}):Promise<T>{
 const staffToken=path.startsWith('admin/')&&typeof sessionStorage!=='undefined'?sessionStorage.getItem('alalamia.staff'):null
 const res=await fetch('/api/'+path,{...options,headers:{'Content-Type':'application/json',...(staffToken?{Authorization:'Bearer '+staffToken}:{}),...options.headers}})
 const data=await res.json()
 if(!res.ok)throw new ApiError(res.status,data.error??'Request failed')
 return data as T
}
export const json=(value:unknown,method='POST'):RequestInit=>({method,body:JSON.stringify(value)})
export const money=(n:number,locale='en-EG')=>new Intl.NumberFormat(locale,{style:'currency',currency:'EGP'}).format(n)
