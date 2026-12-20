import { visit, siteGraph } from './neo4j.mjs'
import { event, rating, stats, siteVisits } from './influx.mjs'
import { popularity } from './redis.mjs'
import { db, cache, record } from './connect.mjs'
import { saveAction } from './mongo.mjs'
const bookings = db.collection('bookings'),
  reviews = db.collection('reviews')

export const mine = (visitor) =>
  bookings.find({ visitor }).sort({ created: -1 }).toArray()
export async function sites() {
  const list = await db.collection('sites').find().sort({ _id: 1 }).toArray()
  list.sort((a, b) => Number(a._id.slice(1)) - Number(b._id.slice(1)))
  await Promise.all(
    list.map(async (s) => {
      const cached = await cache('GET', 'tour:' + s._id)
      s.tour = cached
        ? JSON.parse(cached)
        : await db.collection('tours').findOne({ site: s._id })
      if (!cached)
        await cache('SET', 'tour:' + s._id, JSON.stringify(s.tour), 'EX', '300')
      s.guide = await db.collection('guides').findOne({ _id: s.tour.guide })
      s.house = await db.collection('guesthouses').findOne({ site: s._id })
    }),
  )
  return list
}
export async function detail(site) {
  let info = await cache('GET', 'site:' + site)
  if (!info) {
    info = JSON.stringify(await db.collection('sites').findOne({ _id: site }))
    record('MongoDB', 'db.sites.findOne({_id:"' + site + '"})')
    await cache('SET', 'site:' + site, info, 'EX', '600')
  }
  const { nearby, coverage } = await siteGraph(site)
  const stats = await siteVisits(site)
  const top = await reviews
    .find({ site })
    .sort({ rating: -1, created: -1, _id: -1 })
    .limit(3)
    .toArray()
  record(
    'MongoDB',
    'db.reviews.find({site:"' +
      site +
      '"}).sort({rating:-1,created:-1,_id:-1}).limit(3)',
  )
  return {
    guides: await db
      .collection('guides')
      .find({ _id: { $in: coverage.flat() } })
      .toArray(),
    info: JSON.parse(info),
    nearby: nearby.flat(),
    visits: stats[0]?.visits || 0,
    top,
  }
}
const operations = { visit, stats, event, rating, popularity }
let syncing
export function sync() {
  if (syncing) return syncing.then(() => sync())
  syncing = (async () => {
    for (const c of [bookings, reviews]) {
      for (const b of await c
        .find({ 'pending.0': { $exists: true } })
        .toArray()) {
        for (const job of b.pending) {
          try {
            await operations[job](b)
            const done = await c.updateOne(
              { _id: b._id },
              { $pull: { pending: job } },
            )
            if (done.modifiedCount)
              record(
                'MongoDB',
                'db.' +
                  c.collectionName +
                  '.updateOne({_id:"' +
                  b._id +
                  '"},{$pull:{pending:"' +
                  job +
                  '"}})',
              )
          } catch (e) {
            console.error(job, e.message)
          }
        }
      }
    }
  })().finally(() => {
    syncing = null
  })
  return syncing
}
export async function act(data, visitor) {
  await saveAction(data, visitor)
  await sync()
}
export async function account(visitor) {
  const rated = await reviews.distinct('booking', { visitor })
  return (await mine(visitor)).map((b) => ({
    ...b,
    rated: rated.includes(b._id),
  }))
}
