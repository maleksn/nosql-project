import { officialSurvey } from './db/survey.mjs'
import { sitesInCity, recommendations } from './db/neo4j.mjs'
import { analytics, visitsBetween } from './db/influx.mjs'
import { semantic, rankedSites } from './db/redis.mjs'
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import {
  ready,
  db,
  graph,
  influx,
  redis,
  cache,
  history,
} from './db/connect.mjs'
import { init } from './db/init.mjs'
import { sites, account, detail, act, sync } from './db/actions.mjs'
import { upgrade, interests, validSite } from './db/discovery.mjs'
import { current, profile, update, flushProfiles } from './db/users.mjs'
import { scheme, cluster } from './db/schema.mjs'
const instance = process.env.INSTANCE
// Wait for all four databases before the server takes requests.
await ready()
// Only the first app sets up collections and sample data.
if (instance !== 'app-2') {
  await init()
  await upgrade()
}
// Try unfinished jobs at startup.
await sync()
// Every 15 seconds, retry booking, review and profile jobs.
setInterval(
  () => Promise.all([sync(), flushProfiles()]).catch(console.error),
  15000,
)
// 1. Ask all four databases for their current data.
// 2. Keep the other results if one database fails.
// 3. Add recent commands and server roles for the monitor.
async function inspect() {
  const state = {}
  await Promise.all(
    Object.entries({
      // Read the main MongoDB collections together.
      MongoDB: async () =>
        Object.fromEntries(
          await Promise.all(
            [
              'bookings',
              'reviews',
              'sites',
              'visitors',
              'tours',
              'guides',
              'cities',
              'guesthouses',
              'official_statistics',
            ].map(async (c) => [
              c,
              // Get all documents in this collection. Hide old login fields and show new records first.
              await db
                .collection(c)
                .find({}, { projection: { salt: 0, digest: 0, email: 0 } })
                .sort({ created: -1, _id: 1 })
                .toArray(),
            ]),
          ),
        ),
      // Build a list of graph links for the monitor.
      Neo4j: async () => ({
        relationships: (
          // Read the labels and IDs on both ends of each link and the link type.
          await graph(
            'MATCH (a)-[r]->(b) RETURN labels(a)[0],a.id,type(r),labels(b)[0],b.id,r.id ORDER BY r.id,a.id,b.id',
            {},
            false,
          )
        ).map(([a, x, rel, b, y, id]) => ({
          from: a + ' ' + x,
          rel,
          to: b + ' ' + y,
          id,
        })),
      }),
      // Read the three time data sets from InfluxDB.
      InfluxDB: async () =>
        Object.fromEntries(
          await Promise.all(
            ['visits', 'bookings', 'ratings'].map(async (name) => [
              name,
              // Get the newest 100 points in each set. Do not log the monitor's own read.
              await influx(
                'SELECT * FROM ' + name + ' ORDER BY time DESC LIMIT 100',
                false,
              ),
            ]),
          ),
        ),
      // List the Redis keys, types, values and time left.
      Redis: async () => {
        const keys = []
        // SCAN reads keys in small groups.
        for await (const k of redis.scanIterator()) keys.push(k)
        const items = []
        for (const key of keys.sort()) {
          // Skip the monitor's own lists.
          if (key.startsWith('monitor:')) continue
          // TYPE tells us how to read the key. A key can expire during this check.
          const type = await redis.type(key)
          if (type === 'none') continue
          const value =
            type === 'zset'
              // Read every sorted set member with its score, highest first.
              ? await redis.zRangeWithScores(key, 0, -1, { REV: true })
              : type === 'string'
                // GET reads a string such as a saved tour.
                ? await redis.get(key)
                : type
          items.push({
            key:
              // Hide the real session key when sending data to the page.
              key.startsWith('session:') && key !== 'session:demo'
                ? 'session:user:' + value
                : key,
            type,
            value: type === 'hash' ? '384-dimensional vector' : value,
            // TTL returns seconds left. A value of -1 means no time limit.
            ttl: await redis.ttl(key),
          })
        }
        return { keys: items }
      },
    // Run each database check and mark only the one that fails.
    }).map(async ([name, fn]) => {
      try {
        state[name] = await fn()
      } catch {
        state[name] = { error: true }
      }
    }),
  )
  // A missing log or replica report must not hide the other database checks.
  const [commands, nodes] = await Promise.all([
    state.Redis.error ? null : history().catch(() => null),
    state.MongoDB.error ? [] : cluster().catch(() => []),
  ])
  return { state, ...commands, nodes, instance }
}
const files = {
  '/credits.json': 'credits.json',
  '/scheme': 'scheme.html',
  '/scheme.js': 'scheme.js',
  '/views.js': 'views.js',
  '/extra.css': 'extra.css',
  '/': 'index.html',
  '/monitor': 'monitor.html',
  '/style.css': 'style.css',
  '/app.js': 'app.js',
  '/monitor.js': 'monitor.js',
}
// 1. Read the address and check the request.
// 2. Send a page or call the right database functions.
// 3. Return the result or an error to the browser.
http
  .createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    // Tell the browser which app handled this request.
    res.setHeader('X-Instance', instance || 'app')
    const url = new URL(req.url, 'http://localhost')
    const path = url.pathname
    try {
      if (path === '/vazirmatn.woff2') {
        res.setHeader('Content-Type', 'font/woff2')
        return res.end(await readFile('public/vazirmatn.woff2'))
      }
      if (/^\/photos\/(S[1-9]\d?|cover)\.jpg$/.test(path)) {
        const id = path.slice(8, -4)
        if (id !== 'cover' && !validSite(id)) {
          res.writeHead(404)
          return res.end()
        }
        res.setHeader('Content-Type', 'image/jpeg')
        res.setHeader('Cache-Control', 'public, max-age=86400')
        return res.end(await readFile('public' + path))
      }
      if (Object.hasOwn(files, path)) {
        const name = files[path]
        res.setHeader(
          'Content-Type',
          {
            html: 'text/html',
            js: 'text/javascript',
            css: 'text/css',
            json: 'application/json',
          }[name.split('.').pop()] + '; charset=utf-8',
        )
        return res.end(await readFile('public/' + name))
      }
      res.setHeader('Content-Type', 'application/json')
      let result
      const q = url.searchParams
      if (path === '/health') result = { ready: true, instance }
      // Read the current data and command lists for the monitor.
      else if (path === '/api/monitor') result = await inspect()
      // Read the structure of the four databases for the schema page.
      else if (path === '/api/scheme') result = await scheme()
      // Use the Redis sorted set for all dates.
      else if (path === '/api/official-statistics') result = await officialSurvey()
      else if (path === '/api/popular') result = await rankedSites()
      else if (path === '/api/visits-by-date') {
        // Use InfluxDB when the visitor chooses a start and end date.
        result = await visitsBetween(q.get('from'), q.get('to'))
        if (!result) {
          res.statusCode = 400
          result = { error: 'Expected an ordered pair of UTC dates (YYYY-MM-DD)' }
        }
      } else if (path === '/api/analytics') {
        const year = q.get('year') || ''
        if (year && !/^20\d\d$/.test(year)) throw Error('Invalid year')
        // Get the InfluxDB report for one year or all years.
        result = await analytics(year)
      } else if (path === '/api/search' && q.get('q')?.trim())
        // Compare the search text with the site vectors in Redis.
        result = await semantic(q.get('q').trim().slice(0, 200))
      else if (
        path === '/api/sites-by-city' &&
        q.get('city')?.trim() &&
        q.get('city').length <= 100
      )
        // Find sites linked to this city in Neo4j.
        result = await sitesInCity(q.get('city').trim())
      else if (path === '/api/site' && validSite(q.get('id')))
        // Combine data from all four stores for one site page.
        result = await detail(q.get('id'))
      else {
        // Read the visitor ID from the Redis session.
        const session = await current(req)
        const visitor = session.id
        // Load the visitor's bookings and review flags from MongoDB.
        if (path === '/api/mine') result = await account(visitor)
        else if (path === '/api/recommendations')
          // Follow shared interests and visits in Neo4j.
          result = await recommendations(visitor)
        else if (path === '/api/home') {
          if (visitor === 'V1')
            // Keep the sample visitor key for 30 minutes.
            await cache('SET', 'session:demo', 'V1', 'EX', '1800')
          result = {
            // Load sites and tours from MongoDB and Redis.
            sites: await sites(),
            // Get bookings for this visitor only.
            bookings: await account(visitor),
            // Read the profile fields for the home page.
            user: await profile(visitor),
            interests,
          }
        } else if (
          ['/api/action', '/api/profile', '/api/provider'].includes(path) &&
          req.method === 'POST' &&
          req.headers['content-type'] === 'application/json'
        ) {
          let body = ''
          for await (const chunk of req) {
            body += chunk
            if (body.length > 4096) throw Error('Payload too large')
          }
          const data = JSON.parse(body)
          // Create or edit a profile, or end the session.
          if (path === '/api/profile') result = await update(data, session, res)
          else if (path === '/api/provider') {
            if (
              !['confirmed', 'completed'].includes(data.action) ||
              typeof data.id !== 'string'
            )
              throw Error('Invalid action')
            // Find the booking owner before the provider changes its status.
            const b = await db.collection('bookings').findOne({ _id: data.id })
            if (!b) throw Error('Unknown booking')
            // Save the provider's change and try the jobs for other databases.
            await act(data, b.visitor)
            result = { ok: true }
          } else {
            if (
              !['book', 'review', 'cancelled'].includes(data.action) ||
              data.visitor !== visitor
            )
              throw Error('Refresh session')
            // Save a visitor action and try its jobs right away.
            await act(data, visitor)
            // Send the latest bookings back to the page.
            result = await account(visitor)
          }
        } else {
          res.statusCode = 404
          result = { error: 'Not found' }
        }
      }
      res.end(JSON.stringify(result))
    } catch (e) {
      console.error(e.message)
      res.statusCode = 409
      res.end(JSON.stringify({ error: 'Refresh and try again' }))
    }
  })
  .listen(3080, '0.0.0.0', () => console.log('Ready on port 3080'))
