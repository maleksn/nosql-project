import { visit, siteGraph } from './neo4j.mjs'
import { event, rating, stats, siteVisits } from './influx.mjs'
import { popularity } from './redis.mjs'
import { db, cache, record } from './connect.mjs'
import { saveAction } from './mongo.mjs'
// Use the bookings and reviews collections in MongoDB.
const bookings = db.collection('bookings'),
  reviews = db.collection('reviews')

// 1. Find this visitor's bookings.
// 2. Sort by time and return the newest first.
export const mine = (visitor) =>
  bookings.find({ visitor }).sort({ created: -1 }).toArray()
// 1. Read the sites from MongoDB.
// 2. Check Redis for each tour.
// 3. Add the guide and guesthouse to each site card.
export async function sites() {
  // Read all sites. Sort the number after S so S2 comes before S10.
  const list = await db.collection('sites').find().sort({ _id: 1 }).toArray()
  list.sort((a, b) => Number(a._id.slice(1)) - Number(b._id.slice(1)))
  await Promise.all(
    // Load each site's details while the other sites load too.
    list.map(async (s) => {
      // GET returns the saved tour or null if the key is missing.
      const cached = await cache('GET', 'tour:' + s._id)
      s.tour = cached
        ? JSON.parse(cached)
        // On a miss, find the tour by site ID in MongoDB.
        : await db.collection('tours').findOne({ site: s._id })
      if (!cached)
        // SET saves the tour as text. EX 300 removes it after five minutes.
        await cache('SET', 'tour:' + s._id, JSON.stringify(s.tour), 'EX', '300')
      // Get the guide by the ID on the tour.
      s.guide = await db.collection('guides').findOne({ _id: s.tour.guide })
      // Find the guesthouse at this site.
      s.house = await db.collection('guesthouses').findOne({ site: s._id })
    }),
  )
  return list
}
// 1. Get the site from Redis or MongoDB.
// 2. Ask Neo4j for nearby sites and guides. Ask InfluxDB for visits.
// 3. Add the top reviews and guide details from MongoDB to one reply.
export async function detail(site) {
  // Try the Redis key for this site first.
  let info = await cache('GET', 'site:' + site)
  if (!info) {
    // Read the site by ID and turn the document into text.
    info = JSON.stringify(await db.collection('sites').findOne({ _id: site }))
    // Show the read on the monitor. This does not run the query again.
    record('MongoDB', 'db.sites.findOne({_id:"' + site + '"})')
    // Keep the site in Redis for 600 seconds (10 minutes).
    await cache('SET', 'site:' + site, info, 'EX', '600')
  }
  // Follow NEAR and COVERS links in Neo4j.
  // A tour can still be booked when the graph is offline.
  const links = await siteGraph(site).catch(() => null)
  const { nearby, coverage } = links || { nearby: [], coverage: [] }
  // Add up visits for this site in InfluxDB.
  const stats = await siteVisits(site).catch(() => null)
  // Find reviews for this site. Higher ratings come first.
  const top = await reviews
    .find({ site })
    // For equal ratings, use the newest review, then the ID. Keep only three.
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
    // $in finds all guides whose IDs are in the list from Neo4j.
    guides: await db
      .collection('guides')
      .find({ _id: { $in: coverage.flat() } })
      .toArray(),
    info: JSON.parse(info),
    nearby: nearby.flat(),
    visits: stats ? (stats[0]?.visits || 0) : null,
    top,
  }
}
// Each name in pending points to one function here.
const operations = { visit, stats, event, rating, popularity }
let syncing
// 1. Read unfinished jobs from MongoDB.
// 2. Run each job and remove it only after it works.
// 3. Leave failed jobs in the list for the next try.
export function sync() {
  // Wait if this server is already running these jobs.
  if (syncing) return syncing.then(() => sync())
  syncing = (async () => {
    for (const c of [bookings, reviews]) {
      // pending.0 exists only when the list has at least one item.
      for (const b of await c
        .find({ 'pending.0': { $exists: true } })
        .toArray()) {
        for (const job of b.pending) {
          try {
            // Use the job name to call the right database function.
            await operations[job](b)
            // $pull removes this job from this document. Other jobs stay in the list.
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
            // Keep the failed job. The server tries again every 15 seconds.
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
// 1. Save the change in MongoDB first.
// 2. Try to update the other databases now.
export async function act(data, visitor) {
  await saveAction(data, visitor)
  await sync()
}
// 1. Get the IDs of bookings this visitor has reviewed.
// 2. Mark each booking so the page can hide its review form.
export async function account(visitor) {
  // distinct gives each booking ID only once.
  const rated = await reviews.distinct('booking', { visitor })
  return (await mine(visitor)).map((b) => ({
    ...b,
    rated: rated.includes(b._id),
  }))
}
