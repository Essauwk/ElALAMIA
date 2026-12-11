import assert from 'node:assert/strict'
import test from 'node:test'
import {cairoDayBoundary} from '../shared/cairo-date.ts'

test('customer date filters include the entire Cairo day even at the DST transition',()=>{
 assert.equal(new Date(cairoDayBoundary('2026-01-15')).toISOString(),'2026-01-14T22:00:00.000Z')
 assert.equal(new Date(cairoDayBoundary('2026-07-15')).toISOString(),'2026-07-14T21:00:00.000Z')
 assert.equal(cairoDayBoundary('2026-04-24',true)-cairoDayBoundary('2026-04-24'),23*3600000)
})
