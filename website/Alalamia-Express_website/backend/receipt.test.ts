import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {receiptService} from '../receipt-service/service.ts'
import {dataUrl,receiptFixture} from '../receipt-service/fixtures.ts'
import {localOcr,decodeReceipt} from '../receipt-service/ocr.ts'
import {fieldValues,normalizePhone,parseReceipt} from '../receipt-service/parser.ts'

test('normalizes Egyptian mobile numbers and excludes restaurant or ambiguous numbers',()=>{
 for(const text of ['٠١١٠٠٠٠٠٠٢٣','+20 (11) 0000-0023','00201100000023'])assert.equal(normalizePhone(text),'+201100000023')
 assert.equal(normalizePhone('0223456789'),null)
 const parsed=parseReceipt('Restaurant phone: 01100000023\nPhone: 01010000001',95)
 assert.equal(parsed.fields.phone.value,null)
 assert.equal(parseReceipt('Customer Phone: 01100000023\nCustomer Phone: 01010000001',95).fields.phone.value,null)
 assert.equal(parseReceipt('Customer Phone: 01100000023',29).fields.phone.value,null)
 assert.equal(parseReceipt('هاتف العميل: ٠١١٠٠٠٠٠٠٢٣',95).fields.phone.value,'+201100000023')
 assert.equal(parseReceipt('Customer Phone 01100000023',95).fields.phone.value,'+201100000023')
 assert.equal(parseReceipt('هاتف العميل: ٠١١٠٠٠٠٠٠٢٣',95).fields.phone.raw,'٠١١٠٠٠٠٠٠٢٣')
 assert.equal(parseReceipt('Date: 30-11-2026',95).fields.date.value,'2026-11-30')
})

test('real local Tesseract reads generated English, Arabic and bilingual receipt images',{timeout:120000},async()=>{
 const root=mkdtempSync(join(tmpdir(),'alalamia-ocr-'))
 const engine=localOcr(root)
 try{
  for(const [language,format] of [['en','png'],['ar','jpeg'],['both','webp']] as const){
   const {bytes}=await decodeReceipt(dataUrl(await receiptFixture(language,format),format))
   const progress:number[]=[]
   const result=await engine.extract(bytes,n=>progress.push(n))
   const values=fieldValues(parseReceipt(result.text,result.confidence,result.lineConfidence).fields)
   console.log(JSON.stringify({fixture:language,confidence:result.confidence,durationMs:result.durationMs,fields:values,text:result.text}))
   assert.ok(progress.length>=3)
   assert.equal(values.phone,'+201100000023')
   assert.equal(values.total,'125.50')
   assert.equal(values.restaurant,language==='ar'?'مطعم تجريبي':'Alalamia Demo Kitchen')
   assert.ok(values.name)
   assert.ok(values.address)
  }
  const blank=await engine.extract(await receiptFixture('blank'),()=>{})
  assert.equal(blank.text,'')
 }finally{await engine.close?.();rmSync(root,{recursive:true,force:true})}
})

test('isolates receipts, tracks reviews and orders, deduplicates tenant phones and expires personal data',async()=>{
 const root=mkdtempSync(join(tmpdir(),'alalamia-receipts-'))
 const service=receiptService(root,{ocr:{async extract(){return {text:'Customer Name: Synthetic Fixture\nCustomer Phone: 01100000023',confidence:95,durationMs:1}}}})
 try{
  await assert.rejects(service.upload('a','data:image/png;base64,YQ=='))
  const fixture=dataUrl(await receiptFixture())
  const [a,duplicate]=await Promise.all([service.upload('a',fixture),service.upload('a',fixture)])
  assert.equal(a.id,duplicate.id)
  const b=await service.upload('b',fixture)
  assert.notEqual(b.id,a.id)
  const second=await service.upload('a',dataUrl(await receiptFixture('ar')))
  await service.idle()
  assert.throws(()=>service.detail('b',a.id,'restaurant'),/unavailable/)
  await assert.rejects(service.image('b','../../x','restaurant'))
  assert.throws(()=>service.authorize('a',a.id),/approval/)
  assert.equal(service.review('a',a.id,'correct',{name:'Sample',phone:'01100000023',address:'Sample Street, Maadi'},'restaurant').status,'review')
  assert.equal(service.review('a',a.id,'approve',undefined,'reviewer').status,'approved')
  service.link('a',a.id,'ORD-SAMPLE')
  service.link('a',a.id,'ORD-SAMPLE')
  assert.throws(()=>service.review('a',a.id,'reject',undefined,'reviewer'))
  assert.equal(service.detail('a',a.id,'reviewer').history.length,2)
  assert.ok((await service.image('a',a.id,'reviewer')).length)
  service.review('a',second.id,'approve',{name:'Sample',phone:'+201100000023',address:'Other Street, Maadi'},'restaurant')
  service.review('b',b.id,'approve',{name:'Sample',phone:'+201100000023',address:'Different tenant address'},'restaurant')
  const profile=service.lookup('a','+201100000023')
  assert.equal(profile?.addresses.length,2)
  assert.notEqual(profile?.id,service.lookup('b','+201100000023')?.id)
  assert.equal(service.analytics().customers,2)
  assert.equal(service.history(0,Date.now()+1,'a','a').every(row=>!('text'in row)&&!('phone'in row)),true)
  service.delete('a',second.id,'reviewer')
  assert.equal(service.lookup('a','+201100000023')?.addresses.length,1)
  service.purge(Date.now()+8*86_400_000)
  assert.equal(service.analytics().receipts,0)
  assert.equal(service.lookup('a','+201100000023'),null)
 }finally{await service.close();rmSync(root,{recursive:true,force:true})}
})
