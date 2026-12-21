import { graphConstraints } from './neo4j.mjs'
import { db, graph, influx, point, cache, record } from './connect.mjs'
const sites = [
  [
    'S1',
    'قصر هشام',
    'أريحا',
    'تأمّل فسيفساء القصر وتعرّف على تفاصيل العمارة الأموية.',
    'ليان',
    'بيت النخيل',
  ],
  [
    'S2',
    'تل السلطان',
    'أريحا',
    'امشِ بين طبقات المدينة القديمة واكتشف حكاياتها.',
    'عمر',
    'دار العين',
  ],
  [
    'S3',
    'البلدة القديمة',
    'الخليل',
    'جولة بين أسواق الحرفيين ومشاغل الزجاج التقليدي.',
    'نور',
    'دار الكرمة',
  ],
]
// 1. Create missing collections, indexes and database rules.
// 2. Check if the first data set already exists.
// 3. Add sample profiles, sites, bookings and reviews once.
export async function init() {
  // Get the names of collections already in MongoDB.
  const existing = (await db.listCollections().toArray()).map((x) => x.name)
  for (const c of [
    'visitors',
    'sites',
    'guides',
    'guesthouses',
    'cities',
    'tours',
    'bookings',
    'reviews',
    'migrations',
    'official_statistics',
  ]) {
    if (!existing.includes(c)) {
      // Create only the collection that is missing.
      await db.createCollection(c)
      // Send a copy of the command to the monitor.
      record('MongoDB', 'db.createCollection("' + c + '")')
    }
  }
  // This index finds one visitor's bookings in newest-first order.
  await db.collection('bookings').createIndex({ visitor: 1, created: -1 })
  // The unique index stops two reviews from using the same booking ID.
  await db.collection('reviews').createIndex({ booking: 1 }, { unique: true })
  // Create the InfluxDB database for time data.
  await influx('CREATE DATABASE heritage')
  // Give each Neo4j node type a unique ID rule.
  await graphConstraints()
  // Stop if MongoDB already has the v1 marker.
  if (await db.collection('migrations').findOne({ _id: 'v1' })) return
  // 1. Look for a document by ID.
  // 2. Insert the sample only if it is missing. Log the command.
  async function seed(c, _id, doc) {
    // upsert allows an insert. $setOnInsert leaves existing documents alone.
    await db
      .collection(c)
      .updateOne({ _id }, { $setOnInsert: doc }, { upsert: true })
    record(
      'MongoDB',
      'db.' +
        c +
        '.updateOne(' +
        JSON.stringify({ _id }) +
        ', ' +
        JSON.stringify({ $setOnInsert: doc }) +
        ', {upsert:true})',
    )
  }
  for (const [id, name] of [
    ['V1', 'مالك'],
    ['V2', 'سارة'],
    ['V3', 'أحمد'],
  ]) {
    // Add a visitor with a language and an interest.
    await seed('visitors', id, { name, languages: ['ar'], interests: ['تراث'] })
    // Create or reuse the visitor, the interest and the link between them.
    await graph(
      'MERGE (v:Visitor {id:$id}) MERGE (i:Interest {id:"تراث"}) MERGE (v)-[:INTERESTED_IN]->(i)',
      { id },
    )
  }
  for (const [id, name, city, description, guide, house] of sites) {
    const g = 'G' + id[1],
      h = 'H' + id[1],
      tour = 'T' + id[1]
    // Add the city once using its name as its ID.
    await seed('cities', city, { name: city })
    // Save the site name, city and description.
    await seed('sites', id, { name, city, description })
    // Add a guide with languages and services.
    await seed('guides', g, {
      name: guide,
      languages: ['ar', 'en'],
      services: ['جولة مشي'],
      description: 'مرشد في ' + city,
      photos: [{ file: g + '.jpg', alt: guide }],
    })
    // Add a house with its price and services.
    await seed('guesthouses', h, {
      name: house,
      city,
      price: 140,
      description: 'إقامة عائلية في ' + city,
      services: ['إفطار'],
      photos: [{ file: h + '.jpg', alt: house }],
    })
    // Save the price and the IDs of the site and guide on the tour.
    await seed('tours', tour, {
      site: id,
      guide: g,
      price: 30 + 10 * Number(id[1]),
    })
    // Create or reuse the site, city, guide and guesthouse nodes.
    await graph(
      // LOCATED_IN points to the city. COVERS points from the guide to the site.
      `MERGE (s:Site {id:$id}) SET s.name=$name
   MERGE (c:City {id:$city}) MERGE (g:Guide {id:$g}) MERGE (h:Guesthouse {id:$h})
   MERGE (s)-[:LOCATED_IN]->(c) MERGE (h)-[:LOCATED_IN]->(c) MERGE (g)-[:COVERS]->(s)`,
      { id, name, city, g, h },
    )
  }
  // Add a NEAR link between the first two sites in Jericho.
  await graph(
    'MATCH (a:Site {id:"S1"}),(b:Site {id:"S2"}) MERGE (a)-[:NEAR]->(b)',
  )
  // Make 18 sample tours across three sites. These are test visits.
  for (let i = 0; i < 18; i++) {
    const site = sites[i % 3][0],
      visitor = i % 2 ? 'V2' : 'V3',
      id = 'sample' + i
    const time = Date.UTC(2025, i % 8, 2 + i, 10),
      days = 1 + (i % 6),
      rating = 4 + (i % 2)
    // Save one completed tour and the time it was booked.
    await seed('bookings', id, {
      visitor,
      site,
      kind: 'tour',
      created: time - days * 86400000,
      completed: time,
      status: 'completed',
      pending: [],
    })
    // Add one review for this tour.
    await seed('reviews', id, {
      booking: id,
      site,
      visitor,
      rating,
      comment:
        i % 2 ? 'شرح المرشد كان واضح وممتع.' : 'جولة جميلة، بتستاهل الزيارة.',
    })
    // Link the visitor to the site. The link carries the booking ID.
    await graph(
      'MATCH (v:Visitor {id:$visitor}),(s:Site {id:$site}) MERGE (v)-[:VISITED {id:$id}]->(s)',
      { visitor, site, id },
    )
    // Write a visit with its time and the number of days since booking.
    await point(
      'visits,site=' +
        site +
        ',ref=' +
        id +
        ' count=1i,leadDays=' +
        days +
        ' ' +
        time,
    )
    // Write a rating with the site, guide and booking ID.
    await point(
      'ratings,site=' +
        site +
        ',guide=G' +
        site[1] +
        ',ref=' +
        id +
        ' score=' +
        rating +
        'i ' +
        time,
    )
  }
  // Start the Redis scores at six completed tours for each of the three sites.
  await cache('ZADD', 'popular', '6', 'S1', '6', 'S2', '6', 'S3')
  // Save the v1 marker only after all the initial data is ready.
  await db
    .collection('migrations')
    .insertOne({ _id: 'v1', applied: new Date() })
}
