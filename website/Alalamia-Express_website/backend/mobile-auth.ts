import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'

const derive=promisify(scrypt)
const digest=(token:string)=>createHash('sha256').update(token).digest('hex')
const secret=()=>randomBytes(32).toString('base64url')
const accessLifetime=15*60_000
const refreshLifetime=30*86400_000

type Credential={riderId:string;password?:string;enrollmentHash?:string;enrollmentExpires?:number}
type Session={riderId:string;deviceId:string;accessHash:string;refreshHash:string;expiresAt:number;refreshExpiresAt:number}
export type MobileAuth={
 credentials:Credential[];sessions:Session[]
 devices:{riderId:string;deviceId:string;platform:'android'|'ios';pushToken?:string}[]
}
export const emptyMobileAuth=():MobileAuth=>({credentials:[],sessions:[],devices:[]})
export const tokenHash=digest
export function createEnrollment(auth:MobileAuth,riderId:string,now:number){
 const enrollmentCode=secret(),expiresAt=now+15*60_000
 auth.credentials=auth.credentials.filter(row=>row.riderId!==riderId)
 auth.credentials.push({riderId,enrollmentHash:digest(enrollmentCode),enrollmentExpires:expiresAt})
 auth.sessions=auth.sessions.filter(row=>row.riderId!==riderId)
 auth.devices=auth.devices.filter(row=>row.riderId!==riderId)
 return {enrollmentCode,expiresAt}
}
export async function hashPassword(password:string,minLength=12){
 if(password.length<minLength||password.length>256)throw Error(`Password must contain ${minLength} to 256 characters`)
 const salt=secret()
 const hash=await derive(password,salt,64) as Buffer
 return salt+':'+hash.toString('hex')
}
export async function validPassword(password:string,stored?:string){
 if(password.length>256)return false
 const [salt,hash]=(stored??('unregistered:'+Buffer.alloc(64).toString('hex'))).split(':')
 const actual=await derive(password,salt,64) as Buffer
 return Boolean(stored)&&timingSafeEqual(actual,Buffer.from(hash,'hex'))
}
export function issueSession(auth:MobileAuth,riderId:string,deviceId:string,now:number){
 const accessToken=secret(),refreshToken=secret()
 const expiresAt=now+accessLifetime,refreshExpiresAt=now+refreshLifetime
 auth.sessions=auth.sessions.filter(row=>row.refreshExpiresAt>now&&(row.riderId!==riderId||row.deviceId!==deviceId))
 auth.sessions.push({riderId,deviceId,accessHash:digest(accessToken),refreshHash:digest(refreshToken),expiresAt,refreshExpiresAt})
 return {accessToken,refreshToken,expiresAt,refreshExpiresAt,riderId}
}
export function findSession(auth:MobileAuth|undefined,token:string,now:number,refresh=false){
 if(!token||token.length>128)return undefined
 const hash=digest(token)
 return auth?.sessions.find(row=>refresh?row.refreshHash===hash&&row.refreshExpiresAt>now:row.accessHash===hash&&row.expiresAt>now)
}
