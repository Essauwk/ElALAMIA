import test from 'node:test'
import assert from 'node:assert/strict'
import {migrateGeography} from './geography.ts'
import {seed} from './dispatch.ts'
import {parseCoordinatePair} from '../shared/coordinate-paste.ts'

test('geographic migration removes grid fields, preserves operations and keeps legacy demo data synthetic',()=>{
 const baseline=seed()
 const stored={
  ...baseline,
  codes:{'REST-01':'saved-code'},
  restaurants:[
   {id:'REST-01',name:'Demo',zone:'Z-01',x:48,y:48,position:{lat:30.0456,lng:31.2341}},
   {id:'R-2',name:'Saved shop',zone:'Z-01',x:50,y:50,position:{lat:30.165,lng:31.31},formattedAddress:'Saved address'}
  ],
  zones:[{id:'Z-01',name:'Cairo',minX:0,maxX:100,minY:0,maxY:100}],
  riders:[{id:'R-101',name:'Demo rider',zone:'Z-01',x:30,y:30,active:true,available:true,debtLimit:500}],
  entries:[{id:'E-1',amount:12,kind:'wallet' as const,note:'Saved balance',at:1}],
  orders:[{id:'order-1',restaurantId:'REST-01',receiptId:'receipt-1',status:'queued' as const,created:1,events:[]}]
 }
 const migrated=migrateGeography(stored)
 assert.equal(migrated.restaurants[0].positionSource,'synthetic')
 assert.match(migrated.restaurants[0].formattedAddress,/Synthetic Cairo/)
 assert.equal(migrated.restaurants[1].positionSource,'selected')
 assert.equal(migrated.restaurants[1].formattedAddress,'Saved address')
 assert.deepEqual(migrated.restaurants[1].position,stored.restaurants[1].position)
 assert.equal(migrated.zones[0].positionSource,'synthetic')
 assert.equal(migrated.zones[0].polygon.length,4)
 assert.equal(migrated.riders[0].location?.source,'simulation')
 assert.equal(migrated.riders[0].location?.timestamp,0)
 assert.equal('x' in migrated.restaurants[0]||'y' in migrated.riders[0]||'minX' in migrated.zones[0],false)
 assert.deepEqual([migrated.codes,migrated.entries,migrated.orders],[stored.codes,stored.entries,stored.orders])
 assert.deepEqual(migrateGeography(migrated),migrated)
})
test('accepts pasted geographic coordinate pairs and rejects malformed or out-of-range input',()=>{
 assert.deepEqual(parseCoordinatePair(' 30.0444, 31.2357 '),{lat:30.0444,lng:31.2357})
 assert.deepEqual(parseCoordinatePair('-30.0444، +31.2357'),{lat:-30.0444,lng:31.2357})
 assert.deepEqual(parseCoordinatePair('٣٠٫٠٤٤٤، ۳۱٫۲۳۵۷'),{lat:30.0444,lng:31.2357})
 assert.deepEqual(parseCoordinatePair('0,0'),{lat:0,lng:0})
 for(const invalid of ['90.001, 31','30,181','30,31,32','undefined, 31','30','0x10,31','30e0, 31'])assert.equal(parseCoordinatePair(invalid),undefined)
})
