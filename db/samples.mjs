import { db, graph, point } from './connect.mjs'
import { officialSurvey } from './survey.mjs'

const version = 'v7-synthetic-2025'
const day = 86400000

// Use the same sequence on every machine so a retry produces the same data.
function generator() {
  let seed = 202501
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Add missing documents in groups. Never replace an existing booking or review.
async function insertSamples(collection, records) {
  for (let i = 0; i < records.length; i += 500) {
    // Match each ID and write only if MongoDB needs a new document.
    await db.collection(collection).bulkWrite(records.slice(i, i + 500).map(({ _id, ...data }) => ({
      updateOne: { filter: { _id }, update: { $setOnInsert: data }, upsert: true },
    })))
  }
}

// Use the guide survey as weights for sample scores. Skip "I do not know".
// These stars are a model choice. PCBS did not publish star ratings.
function guideScore(service, random) {
  const weights = [service.veryGood, service.good, service.fair, service.poor, service.veryPoor]
  let draw = random() * weights.reduce((a, b) => a + b, 0)
  for (const [i, weight] of weights.entries()) {
    draw -= weight
    if (draw < 0) return 5 - i
  }
  return 3
}

// Make a short test comment about the service, based on the score.
function comment(kind, rating, pick) {
  const options = kind === 'tour'
    ? [['الشرح سريع وبحاجة لتفاصيل أكثر.', 'تمنيت وقت أطول للأسئلة.'],
       ['شرح واضح وجولة مرتبة.', 'المرشد متعاون، والوقت كان مناسب.'],
       ['المرشد جاوب على كل أسئلتنا.', 'استمتعنا بقصص المكان وتفاصيله.']]
    : [['الغرفة مقبولة لكن كانت بحاجة لعناية.', 'تمنيت هدوء أكثر بالليل.'],
       ['غرفة مريحة واستقبال لطيف.', 'الإقامة جيدة والمكان نظيف.'],
       ['ضيافة ممتازة وغرفة هادئة.', 'ارتحت كثير بالمبيت وبنصح فيه.']]
  return pick(options[Math.max(0, rating - 3)])
}

// 1. Keep the first 3 visitors, 54 tours and 54 reviews.
// 2. Add test records to reach 500 visitors, 5000 bookings and 3000 reviews.
// 3. Copy visits to Neo4j and time data to InfluxDB before marking this step done.
export async function expandSamples(tags) {
  // Skip the large import after a successful run.
  if (await db.collection('migrations').findOne({ _id: version })) return
  const random = generator()
  // Choose one item from a list using the same random sequence each time.
  const pick = (list) => list[Math.floor(random() * list.length)]
  const survey = await officialSurvey()
  const guides = survey.services.find((s) => s.id === 'guides')
  // Read actual service IDs and prices from the local catalog.
  const services = new Map()
  for (const name of ['tours', 'guesthouses']) {
    for (const s of await db.collection(name).find().toArray()) services.set(s._id, s)
  }
  const visitors = [], bookings = [], reviews = [], visits = [], points = []
  // The first 18 sample tours already have visit points but need booking events.
  for (const b of await db.collection('bookings').find({ _id: /^sample[0-9]+$/ }).toArray())
    points.push(`bookings,site=${b.site},ref=${b._id},kind=tour count=1i ${b.created}`)
  for (let i = 4; i <= 500; i++) {
    visitors.push({
      _id: 'V' + i, name: 'زائر تجريبي ' + i, synthetic: true,
      languages: [pick(['ar', 'ar', 'en', 'fr'])],
      interests: [...new Set([pick(tags), pick(tags)])],
    })
  }
  // Spread 1000 stays across the new bookings. April and July are busy by design.
  for (let i = 0; i < 4946; i++) {
    const stay = Math.floor((i + 1) * 1000 / 4946) > Math.floor(i * 1000 / 4946)
    const kind = stay ? 'stay' : 'tour'
    const n = 1 + Math.floor(random() ** 1.35 * 20)
    const service = services.get((stay ? 'H' : 'T') + n)
    const site = service.site, visitor = visitors[i % visitors.length]._id
    const id = 'sim25-' + String(i).padStart(4, '0')
    const month = pick([0,1,2,3,3,3,4,5,6,6,7,8,9,10,11])
    const days = new Date(Date.UTC(2025, month + 1, 0)).getUTCDate()
    const completed = Date.UTC(2025, month, 1 + Math.floor(random() * days), 8 + i % 9, i % 60)
    const lead = 1 + Math.floor(random() * 21)
    const created = completed - lead * day
    bookings.push({
      _id: id, visitor, site, kind, service: service._id, price: service.price,
      date: new Date(completed).toISOString().slice(0, 10), created, completed,
      status: 'completed', synthetic: true, pending: [],
    })
    // Record a booking at request time. Only completed tours count as visits.
    points.push(`bookings,site=${site},ref=${id},kind=${kind} count=1i ${created}`)
    if (!stay) {
      visits.push({ id, visitor, site })
      points.push(`visits,site=${site},ref=${id} count=1i,leadDays=${lead}.0 ${completed}`)
    }
    if (i < 2946) {
      // Stays use test scores only. A hotel survey is not a guesthouse review.
      const rating = stay ? pick([3,4,4,5]) : guideScore(guides, random)
      reviews.push({
        _id: id, booking: id, site, visitor, kind, rating, created: completed,
        comment: comment(kind, rating, pick), synthetic: true, pending: [],
      })
      const provider = stay ? 'house=H' + n : 'guide=G' + n
      points.push(`ratings,site=${site},ref=${id},${provider} score=${rating}i ${completed}`)
    }
  }
  await insertSamples('visitors', visitors)
  await insertSamples('bookings', bookings)
  await insertSamples('reviews', reviews)
  // Add visitor nodes and their interests in one query.
  await graph(`UNWIND $rows AS row MERGE (v:Visitor {id:row._id})
    WITH v,row UNWIND row.interests AS tag MERGE (i:Interest {id:tag})
    MERGE (v)-[:INTERESTED_IN]->(i)`, { rows: visitors }, false)
  // Use the booking ID to keep one visit per tour on a retry.
  for (let i = 0; i < visits.length; i += 250) {
    const rows = visits.slice(i, i + 250)
    const [[count]] = await graph(`UNWIND $rows AS row
      MATCH (v:Visitor {id:row.visitor}), (s:Site {id:row.site})
      MERGE (v)-[:VISITED {id:row.id}]->(s) RETURN count(*)`, { rows }, false)
    if (count !== rows.length) throw Error('Missing visit links')
  }
  // Send multiple lines per write. Keep large setup batches out of the command log.
  for (let i = 0; i < points.length; i += 500)
    await point(points.slice(i, i + 500).join('\n'), false)
  // Save the marker last. A failed import can run again with the same IDs.
  await db.collection('migrations').insertOne({ _id: version, applied: new Date() })
}
