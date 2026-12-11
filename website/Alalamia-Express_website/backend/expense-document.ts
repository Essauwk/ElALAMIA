import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

export function parseExpenseDocument(value:unknown){
 if(typeof value!=='string')throw Error('Invalid expense document')
 const match=/^data:(application\/pdf|image\/png|image\/jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
 if(!match)throw Error('Upload a PDF, PNG or JPEG document')
 const bytes=Buffer.from(match[2],'base64')
 if(!bytes.length||bytes.length>2_097_152||bytes.toString('base64')!==match[2])throw Error('Expense document exceeds 2 MiB or is invalid')
 const type=match[1]==='application/pdf'?'pdf':match[1]==='image/png'?'png':'jpg'
 const signature=type==='pdf'?'255044462d':type==='png'?'89504e470d0a1a0a':'ffd8ff'
 if(!bytes.subarray(0,8).toString('hex').startsWith(signature))throw Error('Expense document does not match its declared type')
 const name=createHash('sha256').update(bytes).digest('hex')+'.'+type
 return {name,bytes}
}
export function storeExpenseDocument(root:string,{name,bytes}:ReturnType<typeof parseExpenseDocument>){
 const directory=join(root,'private-expenses')
 mkdirSync(directory,{recursive:true})
 try{writeFileSync(join(directory,name),bytes,{flag:'wx',mode:0o600})}
 catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error}
 return name
}
export function readExpenseDocument(root:string,name:string){
 if(!/^[a-f0-9]{64}\.(pdf|png|jpg)$/.test(name))throw Error('Expense document unavailable')
 return readFileSync(join(root,'private-expenses',name))
}
