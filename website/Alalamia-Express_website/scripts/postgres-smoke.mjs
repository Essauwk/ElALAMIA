import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import {createServer} from 'node:net'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {openPostgresOperations} from '../backend/postgres-operations.ts'
import {openOperations} from '../backend/operations-store.ts'

const requireFixture=createRequire(resolve('.runtime/pg-test-deps/package.json'))
const {default:EmbeddedPostgres}=await import(pathToFileURL(requireFixture.resolve('embedded-postgres')).href)
const reservation=createServer()
await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve))
const {port}=reservation.address()
await new Promise(resolve=>reservation.close(resolve))
const password=randomBytes(24).toString('hex')
const pg=new EmbeddedPostgres({databaseDir:resolve(mkdtempSync('.runtime/pg-operations-'),'cluster'),user:'postgres',password,port,
 authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],persistent:true,onLog:()=>{}})
await pg.initialise()
await pg.start()
let store
try{
 await pg.createDatabase('alalamia_test')
 process.env.ALALAMIA_POSTGRES_LOCAL_PLAINTEXT='1'
 const url='postgresql://postgres:'+password+'@127.0.0.1:'+port+'/alalamia_test'
 const initialize=legacy=>legacy?JSON.parse(legacy):{orders:[],journal:[]}
 store=await openPostgresOperations(url,initialize)
 await assert.rejects(()=>openPostgresOperations(url,initialize),/writer lock/)
 const committed={orders:[{id:'synthetic',status:'delivered'}],journal:[{id:'synthetic:delivery',lines:[2500,-2500]}]}
 await store.save(committed)
 await store.close();store=undefined
 store=await openPostgresOperations(url,initialize)
 assert.deepEqual(store.initial,committed)
 await store.close();store=undefined
 console.log('PostgreSQL migration, writer lock, atomic aggregate and restart verified.')
 await pg.createDatabase('alalamia_finance_test')
 const finance=spawn(process.execPath,['scripts/finance-smoke.mjs'],{stdio:'inherit',env:{...process.env,ALALAMIA_TEST_DATABASE_URL:url.replace(/\/alalamia_test$/,'/alalamia_finance_test')}})
 const [code]=await once(finance,'exit')
 assert.equal(code,0,'PostgreSQL-backed finance smoke failed')
 await pg.createDatabase('alalamia_import_test')
 const root=resolve(mkdtempSync('.runtime/pg-import-'))
 const fixture={...committed,riders:[],codes:{'REST-fixture':'synthetic'}}
 const sqlite=await openOperations(root,()=>fixture)
 sqlite.close()
 const backup=root+'-backup'
 const run=async(args,env=process.env,stdio='inherit')=>{
  const child=spawn(process.execPath,args,{stdio,env})
  return (await once(child,'exit'))[0]
 }
 assert.equal(await run(['scripts/runtime-backup.mjs','backup',root,backup]),0)
 const importUrl=url.replace(/\/alalamia_test$/,'/alalamia_import_test')
 const environment={...process.env,ALALAMIA_DATABASE_URL:importUrl}
 assert.equal(await run(['scripts/postgres-import.mjs',backup],environment),0)
 assert.equal(await run(['scripts/postgres-import.mjs',backup],environment,'ignore'),1)
 store=await openPostgresOperations(importUrl,initialize)
 assert.deepEqual(store.initial,fixture)
 console.log('Verified SQLite backup imported into PostgreSQL. A second import preserved the existing target.')
}finally{
 if(store)await store.close()
 await pg.stop()
}
