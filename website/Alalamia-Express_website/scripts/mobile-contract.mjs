import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'

const directory='docs/mobile-integration'
mkdirSync(directory,{recursive:true})
const legacy=JSON.parse(readFileSync('api-contract/openapi.json','utf8'))
const string={type:'string'}
const integer={type:'integer'}
const ok={description:'Success'}
const schema=(properties,required=Object.keys(properties))=>({type:'object',properties,required})
const content=value=>({'application/json':{schema:value}})
const ref=name=>({$ref:'#/components/schemas/'+name})
const paths={}
const token=[{riderToken:[]}]
const error=description=>({description,content:content(ref('Error'))})
const pathParam=name=>({name,in:'path',required:true,schema:string})
const retryKey={name:'Idempotency-Key',in:'header',required:false,schema:{type:'string',pattern:'^[A-Za-z0-9._-]{1,100}$'},description:'Reuse only for the same mutation and body within 24 hours.'}
for(const [path,value] of Object.entries(legacy.paths)){
 if(!path.startsWith('/rider/'))continue
 const copy=globalThis.structuredClone(value)
 for(const method of ['get','post','put']){
  if(!copy[method])continue
  const operation=copy[method]
  operation.security=token
  operation.responses[401]=error('Session expired, missing, or revoked')
  if(method!=='get')operation.responses[503]=error('Operations write busy or database unavailable')
  if(method==='post'&&/\/rider\/(offers\/|orders\/|shifts$)/.test(path))operation.parameters=[...(operation.parameters??[]),retryKey]
 }
 paths['/v1'+path]=copy
}
const session=schema({accessToken:string,refreshToken:string,expiresAt:integer,refreshExpiresAt:integer,riderId:string})
const write=(summary,request,response,security=token)=>({summary,security,requestBody:{required:true,content:content(request)},responses:{
 200:response?{...ok,content:content(response)}:ok,400:error('Invalid request'),401:error('Authentication required or expired'),409:error('State conflict'),429:error('Rate or retry limit reached'),503:error('Operations write busy or database unavailable')
}})
const login={riderId:string,deviceId:string,password:string}
paths['/v1/rider/auth/enroll']={post:write('Consume a one-time enrollment or recovery code',schema({...login,enrollmentCode:string}),session,[])}
paths['/v1/rider/auth/login']={post:write('Sign in or replace a session on this installation',schema(login),session,[])}
paths['/v1/rider/auth/refresh']={post:write('Rotate both tokens',schema({refreshToken:string}),session,[])}
paths['/v1/rider/auth/logout']={post:write('Revoke this installation session',schema({}))}
paths['/v1/rider/device']={put:write('Register the current installation and provider token',schema({platform:{enum:['android','ios']},pushToken:{type:['string','null']}},['platform']),schema({deviceId:string,platform:string,pushRegistered:{type:'boolean'}}))}
paths['/v1/rider/sync']={get:{summary:'Recover canonical rider state and server clock',security:token,responses:{200:{...ok,content:content({allOf:[ref('RiderTracking'),schema({serverTime:integer})]})},401:error('Session expired')}}}
paths['/v1/rider/settlements']={get:{summary:'List this rider’s approved or pending settlement and earnings adjustments',security:token,responses:{200:{...ok,content:content({type:'array',items:schema({id:string,kind:string,minor:integer,status:string,updated:integer,reference:string})})},401:error('Session expired')}}}
paths['/v1/rider/orders/{orderId}/route']={parameters:[pathParam('orderId')],get:{summary:'Estimate pickup, delivery or return route for the active assigned rider',security:token,responses:{200:{...ok,content:content(schema({source:{enum:['straight-line','google-routes']},meters:integer,durationMs:integer,estimatedAt:integer,destination:schema({lat:{type:'number'},lng:{type:'number'}})}))},401:error('Session expired'),404:error('Order or coordinates unavailable'),409:error('Order changed or fix unavailable')}}}
for(const action of ['fail','start-return','confirm-return']){
 paths['/v1/rider/orders/{orderId}/'+action]={parameters:[pathParam('orderId'),retryKey],post:write(action==='confirm-return'?'Confirm handback near the restaurant':'Report failure and begin return to restaurant',action==='confirm-return'?schema({}):schema({reason:string}),ref('RiderTracking'))}
}
paths['/admin/rider-enrollment/{riderId}']={parameters:[pathParam('riderId')],post:{summary:'Issue or recover a rider credential and revoke existing device sessions',security:[{staffBearer:[]}],responses:{201:{description:'One-time enrollment code',content:content(schema({enrollmentCode:string,expiresAt:integer}))},403:error('Account administration required'),404:error('Active rider unavailable')}}}
paths['/internal/mobile-offers']={get:{summary:'Protected push worker candidate feed',security:[{pushWorkerBearer:[]}],responses:{200:{...ok,content:content({type:'array',items:schema({id:string,platform:string,pushToken:string,offerId:string,expiresAt:integer})})},401:error('Push worker authorization required')}}}
paths['/internal/mobile-offers/ack']={post:write('Acknowledge provider acceptance of an unexpired offer push',schema({jobId:string}),undefined,[{pushWorkerBearer:[]}])}
const components=legacy.components
components.securitySchemes.pushWorkerBearer={type:'http',scheme:'bearer'}
components.schemas.RiderDelivery.properties.returnTrip=schema({requestedAt:integer,reason:string,receivedAt:integer},['requestedAt','reason'])
components.schemas.RiderTracking.properties.finances=ref('RiderFinancialBalances')
components.schemas.RiderTracking.properties.journal={type:'array',items:ref('FinancialJournal')}
components.schemas.RiderTracking.required.push('finances','journal')
components.schemas.DeliveryContact.oneOf[0].properties.coordinates={type:['string','null'],description:'Confirmed latitude and longitude as a comma-separated pair when retained.'}
const save=(name,data)=>writeFileSync(directory+'/'+name,JSON.stringify(data,null,2)+'\n')
save('openapi.json',{openapi:'3.1.0',info:{title:'Alalamia Express Rider Mobile API',version:'1.0.0'},servers:[{url:'http://127.0.0.1:4170/api'}],paths,components})

const variables={riderId:'R-101',deviceId:'pilot-device-1',password:'',enrollmentCode:'',accessToken:'',refreshToken:'',offerId:'',orderId:'',staffToken:''}
const templates={
 '/admin/rider-enrollment/{riderId}':{},
 '/v1/rider/auth/enroll':{riderId:'{{riderId}}',deviceId:'{{deviceId}}',password:'{{password}}',enrollmentCode:'{{enrollmentCode}}'},
 '/v1/rider/auth/login':{riderId:'{{riderId}}',deviceId:'{{deviceId}}',password:'{{password}}'},
 '/v1/rider/auth/refresh':{refreshToken:'{{refreshToken}}'},
 '/v1/rider/location':{lat:30.0444,lng:31.2357,accuracy:12,heading:0,speed:0,timestamp:'__TIMESTAMP__'},
 '/v1/rider/heartbeat':{gpsEnabled:true},'/v1/rider/presence':{online:false},'/v1/rider/device':{platform:'android',pushToken:null},
 '/v1/rider/orders/{orderId}/fail':{reason:'Synthetic customer declined the order'},'/v1/rider/orders/{orderId}/start-return':{reason:'Synthetic customer declined the order'}
}
const items=[]
for(const [path,route] of Object.entries(paths)){
 if(path.includes('/internal/')||path.endsWith('/live'))continue
 for(const method of ['get','post','put']){
  const action=route[method]
  if(!action)continue
  const deviceToken=path.startsWith('/admin/')?'staffToken':'accessToken'
  const authenticated=Boolean(action.security?.length)
  const body=path.endsWith('/shifts')&&method==='post'?{action:'start'}:templates[path]??{}
  const request={method:method.toUpperCase(),url:'{{baseUrl}}'+path.replace(/\{(\w+)\}/g,'{{$1}}'),
   header:[{key:'Content-Type',value:'application/json'},...(authenticated?[{key:'Authorization',value:'Bearer {{'+deviceToken+'}}'}]:[])],
   ...(method==='get'?{}:{body:{mode:'raw',raw:JSON.stringify(body,null,2).replace('"__TIMESTAMP__"','{{timestamp}}')}})}
  const event=[]
  if(path.endsWith('/location'))event.push({listen:'prerequest',script:{exec:['pm.variables.set("timestamp", Date.now());']}})
  if(path.includes('/auth/')||path.startsWith('/admin/'))event.push({listen:'test',script:{exec:['if (pm.response.code < 300) { const data = pm.response.json(); for (const key of ["accessToken","refreshToken","enrollmentCode"]) if (data[key]) pm.environment.set(key, data[key]); }']}})
  items.push({name:method.toUpperCase()+' '+path,request,event})
 }
}
save('postman-collection.json',{info:{name:'Alalamia Rider Mobile v1',schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},item:items})
save('postman-development-environment.json',{name:'Alalamia isolated development',values:[{key:'baseUrl',value:'http://127.0.0.1:4170/api',enabled:true},...Object.entries(variables).map(([key,value])=>({key,value,enabled:true,type:/token|password|code/i.test(key)?'secret':'default'}))],_postman_variable_scope:'environment'})
