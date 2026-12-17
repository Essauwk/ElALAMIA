import {readFileSync} from 'node:fs'
import {Client} from 'pg'

type Row={revision:string;body:unknown}
const migration=new URL('./migrations/001_operations.sql',import.meta.url)

const liveViewsSql=`
CREATE OR REPLACE VIEW v_riders AS
SELECT
 r->>'id' AS id,
 r->>'name' AS name,
 r->>'username' AS username,
 r->>'visiblePassword' AS password,
 r->>'phone' AS phone,
 r->>'zone' AS zone_id,
 (r->>'active')::boolean AS active,
 (r->>'available')::boolean AS available,
 (r->>'debtLimit')::numeric AS debt_limit,
 r->>'presence' AS presence,
 r->>'zoneState' AS zone_state
FROM alalamia_operations, jsonb_array_elements(COALESCE(body->'riders','[]'::jsonb)) AS r
WHERE alalamia_operations.id = 1;

CREATE OR REPLACE VIEW v_restaurants AS
SELECT
 s->>'id' AS id,
 s->>'name' AS name,
 s->>'username' AS username,
 s->>'visiblePassword' AS password,
 s->>'phone' AS phone,
 s->>'zone' AS zone_id,
 s->>'formattedAddress' AS address,
 COALESCE((s->>'companySharePercent')::numeric, 30) AS company_pct,
 COALESCE((s->>'riderSharePercent')::numeric, 70) AS rider_pct,
 COALESCE((s->>'baseIncludedKm')::numeric, 0) AS base_km,
 COALESCE((s->>'extraKmFee')::numeric, 0) AS extra_km_fee,
 COALESCE((s->>'outOfZoneKmFee')::numeric, 0) AS out_of_zone_km_fee,
 COALESCE((s->>'extraDeliveryMinutes')::numeric, 0) AS extra_delivery_mins
FROM alalamia_operations, jsonb_array_elements(COALESCE(body->'restaurants','[]'::jsonb)) AS s
WHERE alalamia_operations.id = 1;

CREATE OR REPLACE VIEW v_orders AS
SELECT
 o->>'id' AS id,
 o->>'restaurantId' AS restaurant_id,
 o->>'riderId' AS rider_id,
 o->>'status' AS status,
 o->>'pickupCode' AS pickup_code,
 (o->>'distanceKm')::numeric AS planned_km,
 COALESCE((o->>'actualDistanceKm')::numeric, 0) AS actual_km,
 COALESCE((o->>'outOfZoneDelivery')::boolean, false) AS out_of_zone,
 o->'details'->>'customerName' AS customer_name,
 o->'details'->>'customerPhone' AS customer_phone,
 o->'details'->>'customerAddress' AS customer_address,
 (o->'details'->>'orderTotal')::numeric AS order_total_egp,
 ((o->'finance'->'rule'->>'feeMinor')::numeric / 100) AS delivery_fee_egp,
 ((o->'finance'->'rule'->>'riderMinor')::numeric / 100) AS rider_earnings_egp,
 to_timestamp(((o->>'created')::bigint) / 1000.0) AS created_at,
 CASE WHEN o->>'delivered' IS NOT NULL THEN to_timestamp(((o->>'delivered')::bigint) / 1000.0) END AS delivered_at
FROM alalamia_operations, jsonb_array_elements(COALESCE(body->'orders','[]'::jsonb)) AS o
WHERE alalamia_operations.id = 1;

CREATE OR REPLACE VIEW v_customers AS
SELECT
 c->>'id' AS id,
 c->>'restaurantId' AS restaurant_id,
 c->>'name' AS name,
 c->>'phone' AS phone,
 c->>'address' AS address,
 (c->>'orderCount')::int AS order_count,
 to_timestamp(((c->>'lastOrderAt')::bigint) / 1000.0) AS last_order_at
FROM alalamia_operations, jsonb_array_elements(COALESCE(body->'customers','[]'::jsonb)) AS c
WHERE alalamia_operations.id = 1;

CREATE OR REPLACE VIEW v_zones AS
SELECT
 z->>'id' AS id,
 z->>'name' AS name,
 (z->>'active')::boolean AS active,
 jsonb_array_length(COALESCE(z->'polygon','[]'::jsonb)) AS vertices
FROM alalamia_operations, jsonb_array_elements(COALESCE(body->'zones','[]'::jsonb)) AS z
WHERE alalamia_operations.id = 1;

CREATE OR REPLACE VIEW v_finance_journal AS
SELECT
 j->>'id' AS id,
 j->>'kind' AS kind,
 j->>'reference' AS reference,
 j->>'riderId' AS rider_id,
 j->>'restaurantId' AS restaurant_id,
 to_timestamp(((j->>'at')::bigint) / 1000.0) AS posted_at,
 j->'lines' AS lines
FROM alalamia_operations, jsonb_array_elements(COALESCE(body->'finance'->'journal','[]'::jsonb)) AS j
WHERE alalamia_operations.id = 1;
`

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
  connectionTimeoutMillis:8000,statement_timeout:15000,query_timeout:16000,application_name:'alalamia-express'})
 let connected=true
 client.on('error',()=>{connected=false})
 try{
  await client.connect()
  const lock=await client.query<{acquired:boolean}>('SELECT pg_try_advisory_lock(82416,1) AS acquired')
  if(!lock.rows[0]?.acquired)throw Error('Another operations backend holds the PostgreSQL writer lock')
  await client.query(readFileSync(migration,'utf8'))
  await client.query(liveViewsSql)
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
