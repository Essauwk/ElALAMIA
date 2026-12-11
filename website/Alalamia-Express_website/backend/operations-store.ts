import {backup, DatabaseSync} from 'node:sqlite'
import {copyFileSync, existsSync, readFileSync} from 'node:fs'

export async function openOperations<T>(root:string, initialize:(legacy?:string)=>T){
 const legacy=root+'/operations.json'
 const db=new DatabaseSync(root+'/operations.sqlite')
 db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000')
 db.exec('CREATE TABLE IF NOT EXISTS operations (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)))')
 const current=db.prepare('SELECT revision,body FROM operations WHERE id=1').get()
 let revision=Number(current?.revision??0)
 const initial=initialize(current?String(current.body):existsSync(legacy)?readFileSync(legacy,'utf8'):undefined)
 if(!current){
  if(existsSync(legacy)&&!existsSync(legacy+'.pre-sqlite'))copyFileSync(legacy,legacy+'.pre-sqlite')
  const customerPath=root+'/receipts/customers.sqlite'
  if(existsSync(customerPath)&&!existsSync(customerPath+'.pre-operations')){
   const customerDb=new DatabaseSync(customerPath,{readOnly:true})
   try{await backup(customerDb,customerPath+'.pre-operations')}finally{customerDb.close()}
  }
  db.prepare('INSERT INTO operations VALUES (1,0,?)').run(JSON.stringify(initial))
 }
 const update=db.prepare('UPDATE operations SET revision=revision+1, body=? WHERE id=1 AND revision=?')
 return {initial,healthy:()=>true,close:()=>db.close(),save(next:T){
  if(update.run(JSON.stringify(next),revision).changes!==1)throw Error('Operations database changed in another process. Restart using one backend instance.')
  revision++
 }}
}
