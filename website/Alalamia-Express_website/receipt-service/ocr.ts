import {createRequire} from 'node:module'
import {mkdirSync,copyFileSync,existsSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import sharp from 'sharp'
import {createWorker,OEM,PSM,type Worker} from 'tesseract.js'

export type OcrResult={text:string;confidence:number;durationMs:number;lineConfidence?:Record<string,number>}
export interface OcrProvider {
 extract(image:Buffer,progress:(percent:number)=>void):Promise<OcrResult>
 close?():Promise<void>
}
const maxBytes=4*1024*1024
const maxPixels=18_000_000
export const lineKey=(text:string)=>text.replace(/[\u200e\u200f\u202a-\u202e]/g,'').replace(/\s+/g,' ').trim()
function lineScores(tsv:string){
 const rows=new Map<string,{words:string[];total:number}>()
 for(const line of tsv.split(/\r?\n/)){
  const cells=line.split('\t')
  if(cells[0]!=='5'||!cells[11]||Number(cells[10])<0)continue
  const id=cells.slice(1,5).join(':')
  const score=rows.get(id)??{words:[],total:0}
  score.words.push(cells[11]);score.total+=Number(cells[10]);rows.set(id,score)
 }
 return Object.fromEntries([...rows.values()].map(({words,total})=>[lineKey(words.join(' ')),Math.round(total/words.length)]))
}
export async function decodeReceipt(data:string){
 const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data)
 if(!match)throw Error('Choose a PNG, JPEG or WebP image')
 const bytes=Buffer.from(match[2],'base64')
 if(!bytes.length||bytes.length>maxBytes)throw Error('Image exceeds 4 MB')
 const signature=match[1]==='png'?bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):match[1]==='jpeg'?bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex')):bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'
 if(!signature)throw Error('Receipt image signature does not match the format')
 try{
  const image=sharp(bytes,{limitInputPixels:maxPixels,failOn:'warning'})
  const meta=await image.metadata()
  if(meta.format!==match[1]||!meta.width||!meta.height||meta.width<64||meta.height<64||meta.width>6000||meta.height>6000||(meta.pages??1)!==1)throw Error()
  // Decode the full payload before accepting it. Generate a metadata-free preview for authorized serving.
  const preview=await image.autoOrient().resize({width:1800,height:2400,fit:'inside',withoutEnlargement:true}).png().toBuffer()
  return {bytes,preview}
 }catch{throw Error('Unreadable image or unsupported dimensions (64–6000 px, maximum 18 megapixels)')}
}
export function localOcr(directory:string):OcrProvider {
 const require=createRequire(import.meta.url)
 const models=resolve(directory)
 let worker:Promise<Worker>|undefined
 let report:(value:number)=>void=()=>{}
 function prepare(){
  mkdirSync(models,{recursive:true})
  for(const language of ['ara','eng']){
   const model=language+'.traineddata.gz'
   const source=join(dirname(require.resolve('@tesseract.js-data/'+language)),'4.0.0_best_int',model)
   const target=join(models,model)
   if(!existsSync(target))copyFileSync(source,target)
  }
  return createWorker(['ara','eng'],OEM.LSTM_ONLY,{langPath:models,cacheMethod:'none',gzip:true,logger:message=>{
   if(message.status==='recognizing text')report(30+Math.round(68*message.progress))
  },errorHandler:()=>{}})
 }
 return {
  async extract(image,progress){
   const start=performance.now()
   report=progress
   progress(10)
   const cleaned=await sharp(image,{limitInputPixels:maxPixels,failOn:'warning'}).autoOrient().flatten({background:'#fff'}).greyscale().normalise().median(3).resize({width:1500,height:2700,fit:'inside'}).png().toBuffer()
   progress(25)
   try{
    worker??=prepare()
    const engine=await worker
    await engine.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,user_defined_dpi:'300'})
    const {data}=await engine.recognize(cleaned,{rotateAuto:true},{text:true,tsv:true})
    return {text:data.text.trim().slice(0,32000),confidence:Math.round(data.confidence),durationMs:Math.round(performance.now()-start),lineConfidence:lineScores(data.tsv??'')}
   }catch(error){const old=worker;worker=undefined;await old?.then(w=>w.terminate()).catch(()=>{});throw error}
   finally{report=()=>{}}
  },
  async close(){await worker?.then(w=>w.terminate());worker=undefined}
 }
}
