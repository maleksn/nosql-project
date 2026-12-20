import { db, mongo, record } from './connect.mjs'
import { validSite } from './discovery.mjs'
import { randomUUID } from 'node:crypto'
const bookings = db.collection('bookings'),
  reviews = db.collection('reviews')
// 1. Check the visitor's request.
// 2. Create a booking, add a review or change a booking's status.
// 3. Save work for other databases in the same MongoDB document.
export async function saveAction(
  { action, id, kind, site, date, comment, rating },
  visitor,
) {
  const created = Date.now()
  if (action === 'book') {
    // Check service, site and date. Use the local day in Palestine.
    if (
      !['tour', 'stay', 'bundle'].includes(kind) ||
      typeof site !== 'string' ||
      !validSite(site) ||
      typeof date !== 'string' ||
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date ||
      date < new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Hebron' })
    )
      throw Error('Invalid booking')
    // A bundle has one shared ID but two bookings.
    const bundleId = kind === 'bundle' ? randomUUID() : null
    const kinds = bundleId ? ['tour', 'stay'] : [kind]
    const docs = await Promise.all(
      // Build one document for each service.
      kinds.map(async (part) => {
        // Find the tour or house by site. Take the price from MongoDB.
        const service = await db
          .collection(part === 'tour' ? 'tours' : 'guesthouses')
          .findOne({ site })
        if (!service) throw Error('No service at site')
        return {
          _id: randomUUID(),
          ...(bundleId ? { bundleId } : {}),
          visitor,
          site,
          service: service._id,
          price: service.price,
          kind: part,
          date,
          created,
          status: 'requested',
          // Ask the backend to send a booking event to InfluxDB.
          pending: ['event'],
        }
      }),
    )
    if (bundleId) {
      // Both service requests must commit before any downstream event is sent.
      // Use one session for both writes.
      await mongo.withSession((session) =>
        session.withTransaction(
          async () => {
            // Insert both bookings together. If one fails, neither is saved.
            await bookings.insertMany(docs, { session })
          },
          // Wait for a majority of MongoDB members to accept the write.
          { writeConcern: { w: 'majority' } },
        ),
      )
      record('MongoDB', 'db.bookings.insertMany(' + JSON.stringify(docs) + ')')
    } else {
      // A single tour or stay needs one new document.
      await bookings.insertOne(docs[0])
      record(
        'MongoDB',
        'db.bookings.insertOne(' + JSON.stringify(docs[0]) + ')',
      )
    }
  } else {
    if (typeof id !== 'string') throw Error('Invalid ID')
    // Match the booking ID and visitor ID to check who owns it.
    const b = await bookings.findOne({ _id: id, visitor })
    if (!b) throw Error('Unknown booking')
    if (action === 'review') {
      // Only completed bookings can get a score from 1 to 5 and a short comment.
      if (
        b.status !== 'completed' ||
        ![1, 2, 3, 4, 5].includes(rating) ||
        typeof comment !== 'string' ||
        !comment.trim() ||
        comment.length > 240
      )
        throw Error('Invalid review')
      const doc = {
        // Reuse the booking ID. MongoDB rejects a second review with this ID.
        _id: id,
        booking: id,
        visitor,
        kind: b.kind,
        site: b.site,
        created,
        rating,
        comment,
        pending: ['rating'],
      }
      // Save the review and its rating job in one write.
      await reviews.insertOne(doc)
      record('MongoDB', 'db.reviews.insertOne(' + JSON.stringify(doc) + ')')
    } else {
      // Only these changes are allowed for each status.
      const allowed = {
        requested: ['confirmed', 'cancelled'],
        confirmed: ['completed', 'cancelled'],
      }
      if (!allowed[b.status]?.includes(action))
        throw Error('Invalid transition')
      // Check the old status again in case another request changed it.
      const filter = { _id: id, visitor, status: b.status },
        update = { $set: { status: action } }
      if (action === 'completed') {
        update.$set.completed = created
        // Only a finished tour counts as a site visit.
        if (b.kind === 'tour')
          // Add each job once for Neo4j, InfluxDB and Redis.
          update.$addToSet = {
            pending: { $each: ['visit', 'stats', 'popularity'] },
          }
      }
      // Change the status and jobs together. Stop if the old status no longer matches.
      if (!(await bookings.updateOne(filter, update)).modifiedCount)
        throw Error('Booking changed')
      record(
        'MongoDB',
        'db.bookings.updateOne(' +
          JSON.stringify(filter) +
          ',' +
          JSON.stringify(update) +
          ')',
      )
    }
  }
}
