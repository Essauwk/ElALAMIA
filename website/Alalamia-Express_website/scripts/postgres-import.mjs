import {createHash} from 'node:crypto'
import {readFileSync,existsSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {openPostgresOperations} from '../backend/postgres-operations.ts'

const backupDirectory=process.argv[2],databaseUrl=process.env.ALALAMIA_DATABASE_URL
if(!backupDirectory||!databaseUrl)throw Error('Set ALALAMIA_DATABASE_URL and provide a completed stopped-runtime backup directory')
const manifest=JSON.parse(readFileSync(join(backupDirectory,'backup-manifest.json'),'utf8'))
if(manifest.version!==1||!Array.isArray(manifest.files))throw Error('Invalid runtime backup manifest')
for(const name of ['operations.sqlite','operations.sqlite-wal']){
 const file=join(backupDirectory,name),record=manifest.files.find(item=>item.path===name)
 if(name.endsWith('-wal')&&!record&&(!existsSync(file)||!statSync(file).size))continue
 if(!record||createHash('sha256').update(readFileSync(file)).digest('hex')!==record.digest)throw Error('Operations backup checksum mismatch')
}
const db=new DatabaseSync(join(backupDirectory,'operations.sqlite'),{readOnly:true})
let state
try{
 if(db.prepare('PRAGMA quick_check').get()?.quick_check!=='ok')throw Error('Operations backup integrity check failed')
 const row=db.prepare('SELECT body FROM operations WHERE id=1').get()
 if(typeof row?.body!=='string')throw Error('Operations backup contains no snapshot')
 state=JSON.parse(row.body)
}finally{db.close()}
if(!state||!Array.isArray(state.orders)||!Array.isArray(state.riders)||!state.codes)throw Error('Operations snapshot is invalid')
const target=await openPostgresOperations(databaseUrl,existing=>{
 if(existing)throw Error('Target PostgreSQL operations already exist')
 return state
})
await target.close()
console.log('Verified operations snapshot imported. Restore receipt and expense files separately.')
