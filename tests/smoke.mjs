import assert from 'node:assert/strict'
import { operation } from '../db/operation.mjs'
// Check that command labels match what the commands do.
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
// 1. Send a test request and check its status.
// 2. Remember which app replied and return the JSON data.
async function get(path) {
  const res = await fetch(url + path, { signal: AbortSignal.timeout(20000) })
  assert.ok(res.ok, path + ' ' + res.status)
  nodes.add(res.headers.get('x-instance'))
  return res.json()
}
// Check four databases and the roles of the three MongoDB members.
const schema = await get('/api/scheme')
assert.equal(schema.databases.length, 4)
assert.equal(schema.nodes.filter((n) => n.state === 'PRIMARY').length, 1)
assert.equal(schema.nodes.filter((n) => n.state === 'SECONDARY').length, 2)
for (const d of schema.databases) assert.ok(d.items.length, d.name)
// Check the profile fields returned on the home page.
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
// Compare the Neo4j city filter with the cities on the site cards.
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
// A city with no sites should return an empty list.
assert.deepEqual(await get('/api/sites-by-city?city=Unknown'), [])
// Check that the site has a guide.
assert.ok((await get('/api/site?id=S1')).guides.length)
// Try Arabic and English text against the Redis search index.
assert.equal(
  (await get('/api/search?q=' + encodeURIComponent('بدي أمشي بين الجبال')))[0]
    .id,
  'S4',
)
assert.equal((await get('/api/search?q=old%20churches'))[0].id, 'S5')
// Check the number of sample visits in the 2025 InfluxDB report.
const annual = await get('/api/analytics?year=2025')
assert.ok(annual.total >= 4000)
assert.equal(annual.months.length, 12)
assert.equal(annual.counts.length, 20)
// Check both the score and the number of reviews before the page rounds the stars.
for (const rows of [annual.siteRatings, annual.guideRatings]) {
  assert.ok(rows.length && rows.every((r) => r.avg >= 1 && r.avg <= 5 && Number.isInteger(r.votes) && r.votes > 0))
}
// Check the survey read separately from platform activity.
const survey = await get('/api/official-statistics')
assert.equal(survey.destinations.length, 11)
assert.equal(survey.duration.overnight, 62.3)
assert.equal(survey.services.length, 7)
assert.equal(survey.services.find((s) => s.id === 'guides').good, 56.7)
for (const [name, min] of Object.entries({ visitors: 500, bookings: 5000, reviews: 3000, official_statistics: 1 })) {
  const item = schema.databases[0].items.find((c) => c.name === name)
  assert.ok(item?.count >= min, name)
}
// Check that the Redis ranking includes every site.
const popular = await get('/api/popular')
assert.deepEqual(new Set(popular.map(([id]) => id)), new Set(home.sites.map((s) => s._id)))
// Build the API address for two dates.
const between = (from, to) => '/api/visits-by-date?from=' + from + '&to=' + to
// Read April totals from InfluxDB and check both lists are in order.
const april = await get(between('2025-04-01', '2025-04-30'))
for (const rows of [popular, april]) {
  assert.ok(rows.length)
  assert.ok(rows.every(([, n], i) => Number.isInteger(n) && (!i || n <= rows[i - 1][1])))
}
// Compare the date filter with the monthly report.
assert.equal(april.reduce((sum, [, n]) => sum + n, 0), new Map(annual.months).get('2025-04'))
// Check one day including the end date.
const first = await get(between('2025-04-01', '2025-04-01'))
const rest = await get(between('2025-04-02', '2025-04-30'))
assert.ok(first.length > 0)
for (const [site, count] of april)
  assert.equal(count, (new Map(first).get(site) || 0) + (new Map(rest).get(site) || 0))
// Check a period before the sample visits.
assert.deepEqual(await get(between('2020-01-01', '2020-01-31')), [])
for (const from of ['2025-02-29', '2025-04-02', 'bad']) {
  // Reject impossible dates and a start date after the end date.
  assert.equal((await fetch(url + between(from, '2025-04-01'))).status, 400)
}
// Check the Neo4j suggestion list.
assert.ok(Array.isArray(await get('/api/recommendations')))
// Check the photo credits and image for every site.
const credits = await get('/credits.json')
for (const s of home.sites) {
  assert.ok(credits[s._id]?.source)
  assert.ok(s.highlight && s.tour && s.house && s.guide)
  const image = await fetch(url + s.photo)
  assert.equal(image.headers.get('content-type'), 'image/jpeg')
  assert.ok((await image.arrayBuffer()).byteLength > 10000)
}
// Check that the last site also has guide details.
assert.ok((await get('/api/site?id=S20')).guides.length)
// Check recent commands, labels and hidden session details.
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
// Send several requests to check that both app servers reply.
for (let i = 0; i < 6; i++) await get('/health')
assert.deepEqual([...nodes].sort(), ['app-1', 'app-2'])
console.log(
  'PASS: both workers, three replica members, four stores, schemas, search, profiles, reports and monitor.',
)
