import {createHash} from 'node:crypto'
import {copyFileSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs'
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path'
import {DatabaseSync} from 'node:sqlite'

const [operation,sourceArg,targetArg]=process.argv.slice(2)
if(!['backup','restore'].includes(operation)||!sourceArg||!targetArg)throw Error('Usage: node scripts/runtime-backup.mjs backup|restore <source> <new-target>')
const source=realpathSync(sourceArg),target=resolve(targetArg)
if(existsSync(target))throw Error('The target must be a new directory')
const targetParent=realpathSync(dirname(target))
const parentWithinSource=relative(source,targetParent)
if(!parentWithinSource||!isAbsolute(parentWithinSource)&&parentWithinSource!=='..'&&!parentWithinSource.startsWith('..'+sep))throw Error('Keep the backup and restore targets outside the source directory')

const roots=['operations.sqlite','operations.sqlite-wal','operations.json','receipts','private-expenses']
function list(root){
 const items=[]
 function visit(path){
  const stat=lstatSync(join(root,path))
  if(stat.isSymbolicLink())throw Error('Backup sources must not contain symbolic links')
  if(stat.isDirectory()){
   for(const child of readdirSync(join(root,path)).sort())visit(join(path,child))
  }else if(stat.isFile()&&!path.endsWith('-shm')&&!(path.endsWith('-wal')&&stat.size===0)){
   const digest=createHash('sha256').update(readFileSync(join(root,path))).digest('hex')
   items.push({path:path.split(sep).join('/'),digest})
  }
 }
 for(const path of roots)if(existsSync(join(root,path)))visit(path)
 if(!items.some(item=>item.path==='operations.sqlite'||item.path==='operations.json'))throw Error('Operations database or legacy JSON missing')
 return items
}
const snapshot=list(source)
if(operation==='restore'){
 const manifest=JSON.parse(readFileSync(join(source,'backup-manifest.json'),'utf8'))
 if(manifest.version!==1||JSON.stringify(manifest.files)!==JSON.stringify(snapshot))throw Error('Backup manifest verification failed')
}
mkdirSync(target,{mode:0o700})
for(const {path} of snapshot){
 mkdirSync(dirname(join(target,path)),{recursive:true})
 copyFileSync(join(source,path),join(target,path))
}
for(const name of ['operations.sqlite',join('receipts','customers.sqlite')]){
 const path=join(target,name)
 if(!existsSync(path))continue
 const db=new DatabaseSync(path,{readOnly:true})
 try{
  if(db.prepare('PRAGMA quick_check').get()?.quick_check!=='ok')throw Error('SQLite integrity check failed for '+name)
 }finally{db.close()}
}
if(JSON.stringify(list(source))!==JSON.stringify(snapshot)||JSON.stringify(list(target))!==JSON.stringify(snapshot))throw Error('Runtime changed during copy or verification. Stop the backend and use a fresh destination.')
if(operation==='backup')writeFileSync(join(target,'backup-manifest.json'),JSON.stringify({version:1,createdAt:new Date().toISOString(),files:snapshot},null,2)+'\n',{flag:'wx'})
console.log(operation+' verified '+snapshot.length+' files at '+target)
