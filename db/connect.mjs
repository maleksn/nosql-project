import { MongoClient } from 'mongodb'
import { createClient } from 'redis'
import { operation } from './operation.mjs'
// List the three MongoDB servers. A majority must accept each write.
export const mongo = new MongoClient(
  'mongodb://mongo:27017,mongo2:27017,mongo3:27017/heritage?replicaSet=heritageRS&w=majority',
  { serverSelectionTimeoutMS: 18000 },
)
// Use the heritage database for all MongoDB collections.
export const db = mongo.db('heritage')
// Connect to Redis in Docker. Do not queue new commands while it is offline.
export const redis = createClient({
  url: 'redis://redis:6379',
  disableOfflineQueue: true,
})
redis.on('error', (e) => console.error(e.message))
// 1. Make a note about one command.
// 2. Save it in the shared log and the log for this database.
export function record(base, command) {
  const line = JSON.stringify({
    base,
    command,
    // Mark this command as Read or Write.
    operation: operation(base, command),
    time: new Date().toISOString(),
    instance: process.env.INSTANCE,
  })
  // MULTI groups these commands. EXEC runs them together.
  redis
    .multi()
    // LPUSH puts the new command first.
    .lPush('monitor:log', line)
    // Keep positions 0 to 79. Remove older entries from this list.
    .lTrim('monitor:log', 0, 79)
    // Add the same command to the list for this database only.
    .lPush('monitor:recent:' + base, line)
    // Keep the newest 20 commands for this database.
    .lTrim('monitor:recent:' + base, 0, 19)
    .exec()
    .catch(console.error)
}
// 1. Read recent commands from Redis.
// 2. Turn the saved text back into objects.
// 3. Return a shared list and a list for each database.
export async function history() {
  const bases = ['MongoDB', 'Neo4j', 'InfluxDB', 'Redis']
  // LRANGE reads up to 80 commands without removing them.
  const read = redis.multi().lRange('monitor:log', 0, 79)
  // Ask for up to 20 entries from each database list.
  for (const base of bases) read.lRange('monitor:recent:' + base, 0, 19)
  // Run all five reads together. The shared list comes first.
  const [shared, ...recent] = await read.exec()
  const log = shared.map((s) => {
    const entry = JSON.parse(s)
    // Older entries may need a Read or Write label.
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
// 1. Send an HTTP request and wait up to six seconds.
// 2. Stop on errors. Return JSON or null for an empty reply.
async function request(url, opts = {}) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(6000) })
  if (!r.ok) throw Error(await r.text())
  return r.status === 204 ? null : r.json()
}
// 1. Send a Cypher query and its values to Neo4j.
// 2. Check for errors, log the query if needed and return the rows.
export async function graph(statement, parameters = {}, trace = true) {
  // This address runs the query and saves any changes.
  const data = await request('http://graph:7474/db/neo4j/tx/commit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // Keep values separate from Cypher text.
    body: JSON.stringify({ statements: [{ statement, parameters }] }),
  })
  if (data.errors.length) throw Error(data.errors[0].message)
  if (trace) record('Neo4j', statement + ' ' + JSON.stringify(parameters))
  return data.results[0].data.map((x) => x.row)
}
// 1. Send an InfluxQL query to the heritage database.
// 2. Check for errors and log the query if needed.
// 3. Make one object per row with tags and column names.
export async function influx(q, trace = true) {
  // Send the database name and query together.
  const data = await request('http://influx:8086/query', {
    method: 'POST',
    body: new URLSearchParams({ db: 'heritage', q }),
  })
  const r = data.results[0]
  if (r.error) throw Error(r.error)
  if (trace) record('InfluxDB', q)
  // Return an empty list if there are no results.
  return (r.series || []).flatMap((s) =>
    s.values.map((row) => ({
      ...s.tags,
      ...Object.fromEntries(s.columns.map((k, i) => [k, row[i]])),
    })),
  )
}
// 1. Write one line of time data to InfluxDB.
// 2. Show the line on the monitor after the write succeeds.
export async function point(line, trace = true) {
  // The time at the end of the line is in milliseconds.
  await request('http://influx:8086/write?db=heritage&precision=ms', {
    method: 'POST',
    body: line,
  })
  if (trace) record('InfluxDB', line)
}
// 1. Run a Redis command with its values.
// 2. Log the command and return the Redis reply.
export async function cache(...args) {
  // The caller gives the command first, for example GET followed by a key.
  const result = await redis.sendCommand(args)
  record('Redis', args.join(' '))
  return result
}
// 1. Start Redis and check all four databases together.
// 2. Wait 1.5 seconds after a failed check. Stop after 75 tries.
export async function ready() {
  redis.connect().catch(console.error)
  for (let n = 0; n < 75; n++) {
    try {
      await Promise.all([
        // Ask MongoDB to reply to a ping.
        db.command({ ping: 1 }),
        // Ask Redis to reply to a ping.
        redis.ping(),
        // Ask Neo4j to return a number without reading nodes.
        graph('RETURN 1', {}, false),
        // Ask InfluxDB for database names. Keep these checks out of the log.
        influx('SHOW DATABASES', false),
      ])
      return
    } catch (e) {
      if (n === 74) throw e
      await new Promise((r) => setTimeout(r, 1500))
    }
  }
}
// 1. Close MongoDB.
// 2. Close Redis if it is open.
export async function close() {
  await mongo.close()
  if (redis.isOpen) await redis.quit()
}
