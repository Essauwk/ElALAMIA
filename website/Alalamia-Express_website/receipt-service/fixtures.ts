import sharp from 'sharp'

// These invented receipts are used only by tests and the isolated smoke command.
const english=[
 'Restaurant: Alalamia Demo Kitchen','Order ID: DEMO-1042','Date: 2026-11-30 14:20',
 'Restaurant Phone: 01010000001','Customer Name: Test Recipient','Customer Phone: 01100000023',
 'Delivery Address: Demo Street, Nasr City','Order Total: 125.50 EGP','Cash On Delivery: 125.50 EGP'
]
const arabic=[
 'المطعم: مطعم تجريبي','رقم الطلب: 1043','التاريخ: 2026-11-30',
 'هاتف المطعم: 01010000001','اسم العميل: أحمد تجريبي','هاتف العميل: 01100000023',
 'عنوان التوصيل: شارع تجريبي مدينة نصر','الإجمالي: 125.50','التحصيل عند الاستلام: 125.50'
]
export async function receiptFixture(language:'en'|'ar'|'both'|'blank'='en',format:'png'|'jpeg'|'webp'='png',pilot?:{number:number;prepaid:boolean}){
 const rows=pilot?[...english.map(line=>line.startsWith('Order ID:')?'Order ID: PILOT-'+pilot.number:line).filter(line=>!pilot.prepaid||!line.startsWith('Cash On Delivery:')),...(pilot.prepaid?['Payment Method: Prepaid']:[])]
  :language==='en'?english:language==='ar'?arabic:language==='both'?[...english.slice(0,4),...arabic.slice(4)]:[]
 const width=1250,height=Math.max(320,rows.length*67+90)
 const content=rows.map((line,index)=>{
  const rtl=/[\u0600-\u06ff]/.test(line)
  return '<text x="'+(rtl?width-60:60)+'" y="'+(80+index*67)+'" direction="'+(rtl?'rtl':'ltr')+'" unicode-bidi="embed" font-family="Arial, Tahoma, sans-serif" font-size="38" fill="#131313">'+line+'</text>'
 }).join('')
 return sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%" fill="white"/>'+content+'</svg>')).toFormat(format).toBuffer()
}
export const dataUrl=(bytes:Buffer,format='png')=>'data:image/'+format+';base64,'+bytes.toString('base64')
