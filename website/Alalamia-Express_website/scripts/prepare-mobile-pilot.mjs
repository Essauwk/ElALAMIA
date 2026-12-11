import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {seed} from '../backend/dispatch.ts'
import {emptyMobileAuth,hashPassword} from '../backend/mobile-auth.ts'

mkdirSync('.runtime',{recursive:true})
const directory=resolve(mkdtempSync('.runtime/mobile-pilot-'))
const fixture=seed()
fixture.riders=fixture.riders.filter(rider=>rider.id==='R-101'||rider.id==='R-102')
const mobileAuth=emptyMobileAuth()
const riders=[]
for(const rider of fixture.riders){
 const password=randomUUID()
 mobileAuth.credentials.push({riderId:rider.id,password:await hashPassword(password)})
 riders.push({riderId:rider.id,password})
}
const restaurantCode=randomUUID(),ownerToken=randomUUID(),financeToken=randomUUID()
writeFileSync(join(directory,'operations.json'),JSON.stringify({...fixture,mobileAuth,codes:{'REST-01':restaurantCode}},null,2),{flag:'wx',mode:0o600})
writeFileSync(join(directory,'private-credentials.json'),JSON.stringify({riders,restaurantCode,ownerToken,financeToken},null,2),{flag:'wx',mode:0o600})
console.log(directory)
