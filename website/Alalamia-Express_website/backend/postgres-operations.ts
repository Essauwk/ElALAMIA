import {readFileSync} from 'node:fs'
import {Client} from 'pg'

type Row={revision:string;body:unknown}
const migration=new URL('./migrations/001_operations.sql',import.meta.url)

export async function openPostgresOperations<T>(connectionString:string,initialize:(legacy?:string)=>T){
 const address=new URL(connectionString)
 if(address.protocol!=='postgres:'&&address.protocol!=='postgresql:')throw Error('Database URL must use PostgreSQL')
 const plain=process.env.ALALAMIA_POSTGRES_LOCAL_PLAINTEXT==='1'
 if(plain&&!['localhost','127.0.0.1','[::1]'].includes(address.hostname))throw Error('Plain PostgreSQL is restricted to loopback')
 for(const name of [...address.searchParams.keys()])if(name.startsWith('ssl')||name==='uselibpqcompat')address.searchParams.delete(name)
 const isRailwayInternal=address.hostname.endsWith('.railway.internal')
 const isRailwayProxy=address.hostname.endsWith('.rlwy.net')||address.hostname.endsWith('.railway.app')
 const caPath=process.env.ALALAMIA_POSTGRES_CA
 const ssl=plain||isRailwayInternal?false:{rejectUnauthorized:!(isRailwayProxy||process.env.ALALAMIA_POSTGRES_REJECT_UNAUTHORIZED==='0'),...(caPath?{ca:readFileSync(caPath,'utf8')}:{})}
 const client=new Client({connectionString:address.toString(),
  ssl,
  connectionTimeoutMillis:5000,statement_timeout:5000,query_timeout:6000,application_name:'alalamia-express'})
 let connected=true
 client.on('error',()=>{connected=false})
 try{
  await client.connect()
  const lock=await client.query<{acquired:boolean}>('SELECT pg_try_advisory_lock(82416,1) AS acquired')
  if(!lock.rows[0]?.acquired)throw Error('Another operations backend holds the PostgreSQL writer lock')
  await client.query(readFileSync(migration,'utf8'))
  const {rows}=await client.query<Row>('SELECT revision,body FROM alalamia_operations WHERE id=1')
  const row=rows[0]
  const initial=initialize(row?JSON.stringify(row.body):undefined)
  let revision=BigInt(row?.revision??0)
  if(!row)await client.query('INSERT INTO alalamia_operations (id,revision,body) VALUES (1,0,$1::jsonb)',[JSON.stringify(initial)])
  return {initial,healthy:()=>connected,close:()=>client.end(),async save(next:T){
   if(!connected)throw Error('PostgreSQL operations connection unavailable')
   try{
    const result=await client.query('UPDATE alalamia_operations SET revision=revision+1,body=$1::jsonb WHERE id=1 AND revision=$2',[JSON.stringify(next),String(revision)])
    if(result.rowCount!==1)throw Error('Operations revision changed')
    revision++
   }catch{
    connected=false
    throw Error('PostgreSQL posting could not be confirmed. Restart the backend.')
   }
  }}
 }catch(error){
  await client.end().catch(()=>{})
  throw error
 }
}
