export type StaffSession={role:string;financeRead:boolean;financeApprove:boolean;review:boolean}
export const staffRoles=['owner','system-admin','operations-manager','dispatcher','finance-manager','accountant','receipt-reviewer'] as const
export type StaffRole=typeof staffRoles[number]
export const staffCan=(role:string|undefined,action:'accounts'|'operations'|'dispatch')=>
 role==='owner'||role==='system-admin'||(role==='operations-manager'&&action!=='accounts')||(role==='dispatcher'&&action==='dispatch')
