import assert from 'node:assert/strict'
import { operation } from '../db/operation.mjs'
assert.equal(operation('Neo4j', 'MATCH (v) RETURN v {"id":"SET"}'), 'Read')
assert.equal(
  operation('Neo4j', 'MATCH (v),(s) MERGE (v)-[:VISITED]->(s)'),
  'Write',
)
assert.equal(operation('Redis', 'FT.SEARCH places ...'), 'Read')
assert.equal(operation('Redis', 'ZADD popular GT 3 S1'), 'Write')
assert.equal(operation('InfluxDB', 'visits,site=S1 count=1i'), 'Write')
assert.equal(operation('MongoDB', 'db.reviews.find({})'), 'Read')
const url = process.env.BASE_URL || 'http://127.0.0.1:3080'
const nodes = new Set()
async function get(path) {
  const res = await fetch(url + path, { signal: AbortSignal.timeout(20000) })
  assert.ok(res.ok, path + ' ' + res.status)
  nodes.add(res.headers.get('x-instance'))
  return res.json()
}
const schema = await get('/api/scheme')
assert.equal(schema.databases.length, 4)
assert.equal(schema.nodes.filter((n) => n.state === 'PRIMARY').length, 1)
assert.equal(schema.nodes.filter((n) => n.state === 'SECONDARY').length, 2)
for (const d of schema.databases) assert.ok(d.items.length, d.name)
const home = await get('/api/home')
assert.deepEqual(Object.keys(home.user).sort(), [
  '_id',
  'interests',
  'languages',
  'name',
])
const visitors = schema.databases
  .flatMap((d) => d.items)
  .find((item) => item.name === 'visitors')
assert.ok(
  visitors && !/email|password|digest|salt/.test(JSON.stringify(visitors)),
)
assert.equal(home.sites.length, 20)
for (const city of new Set(home.sites.map((s) => s.city))) {
  const ids = await get('/api/sites-by-city?city=' + encodeURIComponent(city))
  assert.deepEqual(
    ids.sort(),
    home.sites
      .filter((s) => s.city === city)
      .map((s) => s._id)
      .sort(),
  )
}
assert.deepEqual(await get('/api/sites-by-city?city=Unknown'), [])
assert.ok((await get('/api/site?id=S1')).guides.length)
assert.equal(
  (await get('/api/search?q=' + encodeURIComponent('بدي أمشي بين الجبال')))[0]
    .id,
  'S4',
)
assert.equal((await get('/api/search?q=old%20churches'))[0].id, 'S5')
assert.ok((await get('/api/analytics?year=2025')).total >= 54)
assert.ok(Array.isArray(await get('/api/recommendations')))
const credits = await get('/credits.json')
for (const s of home.sites) {
  assert.ok(credits[s._id]?.source)
  assert.ok(s.highlight && s.tour && s.house && s.guide)
  const image = await fetch(url + s.photo)
  assert.equal(image.headers.get('content-type'), 'image/jpeg')
  assert.ok((await image.arrayBuffer()).byteLength > 10000)
}
assert.ok((await get('/api/site?id=S20')).guides.length)
const monitor = await get('/api/monitor')
for (const base of ['MongoDB', 'Redis', 'InfluxDB', 'Neo4j']) {
  const recent = monitor.byBase[base]
  assert.ok(recent.length > 1 && recent.length <= 20, base)
  assert.ok(
    recent.every(
      (entry) =>
        entry.base === base && ['Read', 'Write'].includes(entry.operation),
    ),
  )
}
assert.ok(
  monitor.log.length &&
    monitor.log.every((l) => ['Read', 'Write'].includes(l.operation)),
)
assert.ok(
  monitor.state.MongoDB.visitors.every((v) => !v.digest && !v.salt && !v.email),
)
assert.ok(!/session:[0-9a-f]{8}-/.test(JSON.stringify(monitor)))
for (const data of Object.values(monitor.state)) assert.ok(!data.error)
for (let i = 0; i < 6; i++) await get('/health')
assert.deepEqual([...nodes].sort(), ['app-1', 'app-2'])
console.log(
  'PASS: both workers, three replica members, four stores, schemas, search, profiles, reports and monitor.',
)
