import { MongoClient } from 'mongodb'
import { createClient } from 'redis'
import { operation } from './operation.mjs'
export const mongo = new MongoClient(
  'mongodb://mongo:27017,mongo2:27017,mongo3:27017/heritage?replicaSet=heritageRS&w=majority',
  { serverSelectionTimeoutMS: 18000 },
)
export const db = mongo.db('heritage')
export const redis = createClient({
  url: 'redis://redis:6379',
  disableOfflineQueue: true,
})
redis.on('error', (e) => console.error(e.message))
export function record(base, command) {
  const line = JSON.stringify({
    base,
    command,
    operation: operation(base, command),
    time: new Date().toISOString(),
    instance: process.env.INSTANCE,
  })
  redis
    .multi()
    .lPush('monitor:log', line)
    .lTrim('monitor:log', 0, 79)
    .lPush('monitor:recent:' + base, line)
    .lTrim('monitor:recent:' + base, 0, 19)
    .exec()
    .catch(console.error)
}
export async function history() {
  const bases = ['MongoDB', 'Neo4j', 'InfluxDB', 'Redis']
  const read = redis.multi().lRange('monitor:log', 0, 79)
  for (const base of bases) read.lRange('monitor:recent:' + base, 0, 19)
  const [shared, ...recent] = await read.exec()
  const log = shared.map((s) => {
    const entry = JSON.parse(s)
    entry.operation ??= operation(entry.base, entry.command)
    return entry
  })
  const byBase = {}
  for (const [i, base] of bases.entries()) {
    const rows = recent[i].map((s) => JSON.parse(s))
    // Include commands from before the per-database lists were introduced.
    const old = log.filter((l) => l.base === base).slice(rows.length)
    byBase[base] = rows.concat(old).slice(0, 20)
  }
  return { log, byBase }
}
async function request(url, opts = {}) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(6000) })
  if (!r.ok) throw Error(await r.text())
  return r.status === 204 ? null : r.json()
}
export async function graph(statement, parameters = {}, trace = true) {
  const data = await request('http://graph:7474/db/neo4j/tx/commit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ statements: [{ statement, parameters }] }),
  })
  if (data.errors.length) throw Error(data.errors[0].message)
  if (trace) record('Neo4j', statement + ' ' + JSON.stringify(parameters))
  return data.results[0].data.map((x) => x.row)
}
export async function influx(q, trace = true) {
  const data = await request('http://influx:8086/query', {
    method: 'POST',
    body: new URLSearchParams({ db: 'heritage', q }),
  })
  const r = data.results[0]
  if (r.error) throw Error(r.error)
  if (trace) record('InfluxDB', q)
  return (r.series || []).flatMap((s) =>
    s.values.map((row) => ({
      ...s.tags,
      ...Object.fromEntries(s.columns.map((k, i) => [k, row[i]])),
    })),
  )
}
export async function point(line) {
  await request('http://influx:8086/write?db=heritage&precision=ms', {
    method: 'POST',
    body: line,
  })
  record('InfluxDB', line)
}
export async function cache(...args) {
  const result = await redis.sendCommand(args)
  record('Redis', args.join(' '))
  return result
}
export async function ready() {
  redis.connect().catch(console.error)
  for (let n = 0; n < 75; n++) {
    try {
      await Promise.all([
        db.command({ ping: 1 }),
        redis.ping(),
        graph('RETURN 1', {}, false),
        influx('SHOW DATABASES', false),
      ])
      return
    } catch (e) {
      if (n === 74) throw e
      await new Promise((r) => setTimeout(r, 1500))
    }
  }
}
export async function close() {
  await mongo.close()
  if (redis.isOpen) await redis.quit()
}
