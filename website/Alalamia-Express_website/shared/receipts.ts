export type ReceiptFields={name:string|null;phone:string|null;address:string|null;restaurant:string|null;reference:string|null;date:string|null;total:string|null;cod:string|null;food?:string|null;deliveryFee?:string|null;payment?:string|null;coordinates?:string|null}
export type FieldKey=keyof ReceiptFields
export const receiptFields=['name','phone','address','restaurant','reference','date','total','cod','food','deliveryFee','payment','coordinates'] as const
export type ExtractedFields=Record<FieldKey,{raw:string|null;value:string|null;confidence:number|null}>
export type ReceiptStatus='queued'|'processing'|'review'|'failed'|'approved'|'rejected'
export type ReceiptSummary={id:string;status:ReceiptStatus;progress:number;created:number;tenant:string;outcome:'success'|'failed'|null;confidence:number|null;durationMs:number|null;linked:boolean}
export type ReceiptDetail=ReceiptSummary & {text:string;fields:ExtractedFields;warnings:string[];corrected:ReceiptFields|null;history:{action:string;actor:string;at:number;before:ReceiptFields|null;after:ReceiptFields|null}[];imageAvailable:boolean}
export type CustomerAnalytics={customers:number;newCustomers:number;returningCustomers:number;receipts:number;review:number;ready:number;successful:number;failed:number;reviewedFields:number;unchangedFields:number;frequency:{orders:number;customers:number}[];areas:{area:string;orders:number}[];restaurants:{id:string;receipts:number;approved:number;customers:number}[]}
