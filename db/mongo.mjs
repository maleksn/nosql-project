import { db, mongo, record } from './connect.mjs'
import { validSite } from './discovery.mjs'
import { randomUUID } from 'node:crypto'
const bookings = db.collection('bookings'),
  reviews = db.collection('reviews')
export async function saveAction(
  { action, id, kind, site, date, comment, rating },
  visitor,
) {
  const created = Date.now()
  if (action === 'book') {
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
    const bundleId = kind === 'bundle' ? randomUUID() : null
    const kinds = bundleId ? ['tour', 'stay'] : [kind]
    const docs = await Promise.all(
      kinds.map(async (part) => {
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
          pending: ['event'],
        }
      }),
    )
    if (bundleId) {
      // Both service requests must commit before any downstream event is sent.
      await mongo.withSession((session) =>
        session.withTransaction(
          async () => {
            await bookings.insertMany(docs, { session })
          },
          { writeConcern: { w: 'majority' } },
        ),
      )
      record('MongoDB', 'db.bookings.insertMany(' + JSON.stringify(docs) + ')')
    } else {
      await bookings.insertOne(docs[0])
      record(
        'MongoDB',
        'db.bookings.insertOne(' + JSON.stringify(docs[0]) + ')',
      )
    }
  } else {
    if (typeof id !== 'string') throw Error('Invalid ID')
    const b = await bookings.findOne({ _id: id, visitor })
    if (!b) throw Error('Unknown booking')
    if (action === 'review') {
      if (
        b.status !== 'completed' ||
        ![1, 2, 3, 4, 5].includes(rating) ||
        typeof comment !== 'string' ||
        !comment.trim() ||
        comment.length > 240
      )
        throw Error('Invalid review')
      const doc = {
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
      await reviews.insertOne(doc)
      record('MongoDB', 'db.reviews.insertOne(' + JSON.stringify(doc) + ')')
    } else {
      const allowed = {
        requested: ['confirmed', 'cancelled'],
        confirmed: ['completed', 'cancelled'],
      }
      if (!allowed[b.status]?.includes(action))
        throw Error('Invalid transition')
      const filter = { _id: id, visitor, status: b.status },
        update = { $set: { status: action } }
      if (action === 'completed') {
        update.$set.completed = created
        if (b.kind === 'tour')
          update.$addToSet = {
            pending: { $each: ['visit', 'stats', 'popularity'] },
          }
      }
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
