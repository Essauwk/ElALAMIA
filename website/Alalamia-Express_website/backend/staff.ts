import {timingSafeEqual} from 'node:crypto'
import {staffCan,staffRoles as roles,type StaffRole} from '../shared/staff.ts'

export type {StaffRole}
export const isStaffRole=(value:unknown):value is StaffRole=>roles.includes(value as StaffRole)
type StaffArea='snapshot'|'accounts'|'operations'|'dispatch'|'review'|'finance-read'|'finance-request'|'finance-approve'
const areas:Record<StaffRole,readonly StaffArea[]>={
 owner:['snapshot','accounts','operations','dispatch','review','finance-read','finance-request','finance-approve'],
 'system-admin':['snapshot','accounts','operations','dispatch'],
 'operations-manager':['snapshot','operations','dispatch'],
 dispatcher:['snapshot','dispatch'],
 'finance-manager':['snapshot','finance-read','finance-request','finance-approve'],
 accountant:['snapshot','finance-read','finance-request'],
 'receipt-reviewer':['snapshot','review']
}
const tokens=JSON.parse(process.env.ALALAMIA_STAFF_TOKENS??'{}') as Record<string,unknown>
const staff=Object.entries(tokens).map(([token,role])=>{
 if(token.length<16||!/^[A-Za-z0-9._~-]+$/.test(token)||!roles.includes(role as StaffRole))throw Error('Invalid ALALAMIA_STAFF_TOKENS entry')
 return {token:Buffer.from(token),role:role as StaffRole}
})
export function staffRole(credential:string){
 const candidate=Buffer.from(credential)
 return staff.find(({token})=>token.length===candidate.length&&timingSafeEqual(token,candidate))?.role
}
export const permits=(role:StaffRole,area:StaffArea)=>area==='accounts'||area==='operations'||area==='dispatch'?staffCan(role,area):areas[role].includes(area)
