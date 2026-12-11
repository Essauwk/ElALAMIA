const day=86_400_000
const cairoDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'})

export function cairoDayBoundary(date:string,nextDay=false){
 const utc=Date.parse(date)+(nextDay?day:0)
 const requested=new Date(utc).toISOString().slice(0,10)
 let lower=utc-day,upper=utc+day
 while(lower<upper){
  const middle=Math.floor((lower+upper)/2)
  if(cairoDate.format(middle)<requested)lower=middle+1
  else upper=middle
 }
 return lower
}
