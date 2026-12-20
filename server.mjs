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
await ready()
if (instance !== 'app-2') {
  await init()
  await upgrade()
}
await sync()
setInterval(
  () => Promise.all([sync(), flushProfiles()]).catch(console.error),
  15000,
)
async function inspect() {
  const state = {}
  await Promise.all(
    Object.entries({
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
            ].map(async (c) => [
              c,
              await db
                .collection(c)
                .find({}, { projection: { salt: 0, digest: 0, email: 0 } })
                .sort({ created: -1, _id: 1 })
                .toArray(),
            ]),
          ),
        ),
      Neo4j: async () => ({
        relationships: (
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
      InfluxDB: async () =>
        Object.fromEntries(
          await Promise.all(
            ['visits', 'bookings', 'ratings'].map(async (name) => [
              name,
              await influx(
                'SELECT * FROM ' + name + ' ORDER BY time DESC LIMIT 100',
                false,
              ),
            ]),
          ),
        ),
      Redis: async () => {
        const keys = []
        for await (const k of redis.scanIterator()) keys.push(k)
        const items = []
        for (const key of keys.sort()) {
          if (key.startsWith('monitor:')) continue
          const type = await redis.type(key)
          if (type === 'none') continue
          const value =
            type === 'zset'
              ? await redis.zRangeWithScores(key, 0, -1, { REV: true })
              : type === 'string'
                ? await redis.get(key)
                : type
          items.push({
            key:
              key.startsWith('session:') && key !== 'session:demo'
                ? 'session:user:' + value
                : key,
            type,
            value: type === 'hash' ? '384-dimensional vector' : value,
            ttl: await redis.ttl(key),
          })
        }
        return { keys: items }
      },
    }).map(async ([name, fn]) => {
      try {
        state[name] = await fn()
      } catch {
        state[name] = { error: true }
      }
    }),
  )
  return { state, ...(await history()), nodes: await cluster(), instance }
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
http
  .createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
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
      else if (path === '/api/monitor') result = await inspect()
      else if (path === '/api/scheme') result = await scheme()
      else if (path === '/api/popular') result = await rankedSites()
      else if (path === '/api/visits-by-date') {
        result = await visitsBetween(q.get('from'), q.get('to'))
        if (!result) {
          res.statusCode = 400
          result = { error: 'Expected an ordered pair of UTC dates (YYYY-MM-DD)' }
        }
      } else if (path === '/api/analytics') {
        const year = q.get('year') || ''
        if (year && !/^20\d\d$/.test(year)) throw Error('Invalid year')
        result = await analytics(year)
      } else if (path === '/api/search' && q.get('q')?.trim())
        result = await semantic(q.get('q').trim().slice(0, 200))
      else if (
        path === '/api/sites-by-city' &&
        q.get('city')?.trim() &&
        q.get('city').length <= 100
      )
        result = await sitesInCity(q.get('city').trim())
      else if (path === '/api/site' && validSite(q.get('id')))
        result = await detail(q.get('id'))
      else {
        const session = await current(req)
        const visitor = session.id
        if (path === '/api/mine') result = await account(visitor)
        else if (path === '/api/recommendations')
          result = await recommendations(visitor)
        else if (path === '/api/home') {
          if (visitor === 'V1')
            await cache('SET', 'session:demo', 'V1', 'EX', '1800')
          result = {
            sites: await sites(),
            bookings: await account(visitor),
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
          if (path === '/api/profile') result = await update(data, session, res)
          else if (path === '/api/provider') {
            if (
              !['confirmed', 'completed'].includes(data.action) ||
              typeof data.id !== 'string'
            )
              throw Error('Invalid action')
            const b = await db.collection('bookings').findOne({ _id: data.id })
            if (!b) throw Error('Unknown booking')
            await act(data, b.visitor)
            result = { ok: true }
          } else {
            if (
              !['book', 'review', 'cancelled'].includes(data.action) ||
              data.visitor !== visitor
            )
              throw Error('Refresh session')
            await act(data, visitor)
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
