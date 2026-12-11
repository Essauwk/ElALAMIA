export const accounts={
 company_cash:'asset',rider_cash:'asset',restaurant_receivable:'asset',
 restaurant_payable:'liability',rider_payable:'liability',
 delivery_revenue:'revenue',commission_revenue:'revenue',rider_compensation:'expense',operating_expense:'expense'
} as const
export type Account=keyof typeof accounts
export type JournalLine={account:Account;minor:number}
export type Journal={id:string;at:number;reference:string;kind:string;lines:JournalLine[];riderId?:string;restaurantId?:string}
export type Pricing={id:string;effectiveAt:number;feeMinor:number;riderMinor:number;synthetic:boolean;restaurantId?:string;zoneId?:string;allowCashRefund?:boolean;straightLineRateMinor?:number;commissionBasisPoints?:number;cancellationMinor?:number;returnMinor?:number}
export type OrderFinance={rule:Pricing;codMinor:number;collectedAt?:number;distanceFeeMinor?:number;commissionMinor?:number}
export type FinancialRequest={id:string;kind:'remittance'|'rider-payment'|'restaurant-payment'|'restaurant-receipt'|'customer-refund'|'expense'|'rider-bonus'|'rider-deduction';minor:number;reference:string;reason:string;partyId?:string;document?:string;created:number;status:'pending'|'approved'|'rejected'|'posted'|'reversed';updated:number}
export type FinanceAudit={id:string;action:string;reference:string;at:number;reason?:string}
export type HistoricalReview={orderId:string;reference:string;reason:string;disposition:'external-ledger-confirmed'|'no-posting-required';reviewedAt:number}
export type FinanceState={journal:Journal[];rules:Pricing[];requests:FinancialRequest[];closedThrough:number;audit?:FinanceAudit[];historicalReviews?:HistoricalReview[]}
export const emptyFinance=():FinanceState=>({journal:[],rules:[],requests:[],closedThrough:0})

export function accountBalance(journal:Journal[],account:Account){
 return journal.reduce((total,entry)=>entry.lines.reduce((sum,line)=>sum+(line.account===account?line.minor:0),total),0)
}
export function riderMoney(journal:Journal[],id:string,legacyMinor:number,limitMinor:number){
 const entries=journal.filter(entry=>entry.riderId===id)
 const cashMinor=accountBalance(entries,'rider_cash')
 const earningsMinor=0-accountBalance(entries,'rider_payable')
 const liabilityMinor=cashMinor+Math.max(0,-legacyMinor)
 return {cashMinor,earningsMinor,liabilityMinor,remainingMinor:Math.max(0,limitMinor-liabilityMinor),legacyMinor}
}
export function financialReport(journal:Journal[],from=0,to=Number.MAX_SAFE_INTEGER){
 const period=journal.filter(entry=>entry.at>=from&&entry.at<to)
 const cumulative=journal.filter(entry=>entry.at<to)
 const trialBalance=(Object.keys(accounts) as Account[]).map(account=>({account,type:accounts[account],minor:accountBalance(cumulative,account)}))
 const revenueMinor=0-accountBalance(period,'delivery_revenue')-accountBalance(period,'commission_revenue')
 const riderExpenseMinor=accountBalance(period,'rider_compensation')
 const expenseMinor=accountBalance(period,'operating_expense')
 const assetsMinor=trialBalance.filter(row=>row.type==='asset').reduce((sum,row)=>sum+row.minor,0)
 const liabilitiesMinor=0-trialBalance.filter(row=>row.type==='liability').reduce((sum,row)=>sum+row.minor,0)
 const equityMinor=0-trialBalance.filter(row=>row.type==='revenue'||row.type==='expense').reduce((sum,row)=>sum+row.minor,0)
 const cashChange=(entries:Journal[])=>entries.flatMap(entry=>entry.lines.filter(line=>line.account==='company_cash').map(line=>line.minor))
 const movement=cashChange(period)
 const receivables=accountBalance(cumulative,'restaurant_receivable')
 const restaurantPayables=0-accountBalance(cumulative,'restaurant_payable')
 const riderPayables=0-accountBalance(cumulative,'rider_payable')
 return {currency:'EGP',trialBalance,imbalanceMinor:trialBalance.reduce((sum,row)=>sum+row.minor,0),revenueMinor,riderExpenseMinor,expenseMinor,grossMinor:revenueMinor-riderExpenseMinor,netMinor:revenueMinor-riderExpenseMinor-expenseMinor,
  balanceSheet:{assetsMinor,liabilitiesMinor,equityMinor,differenceMinor:assetsMinor-liabilitiesMinor-equityMinor},
  outstanding:{receivables,restaurantPayables,riderPayables},
  cashFlow:{openingMinor:accountBalance(cumulative.filter(entry=>entry.at<from),'company_cash'),closingMinor:accountBalance(cumulative,'company_cash'),
   inflowsMinor:movement.filter(amount=>amount>0).reduce((sum,amount)=>sum+amount,0),outflowsMinor:0-movement.filter(amount=>amount<0).reduce((sum,amount)=>sum+amount,0)},
  cashMovementMinor:accountBalance(period,'company_cash'),journal:period}
}
