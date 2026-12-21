import { seedSurvey } from './survey.mjs'
import { expandSamples } from './samples.mjs'
import { profileGraph } from './neo4j.mjs'
import { indexSites } from './redis.mjs'
import { db, graph, influx, redis, point } from './connect.mjs'

const catalog = [
  [
    'قصر هشام',
    'أريحا',
    'فسيفساء ملوّنة وزخارف هندسية في قصر أموي أثري يجمع الفن الإسلامي والعمارة القديمة.',
    'فنون',
    'ليان',
    'بيت النخيل',
  ],
  [
    'تل السلطان',
    'أريحا',
    'موقع حفريات أثرية يعرض بدايات الاستقرار البشري والقرى الزراعية والأسوار الحجرية القديمة.',
    'آثار',
    'عمر',
    'دار العين',
  ],
  [
    'البلدة القديمة',
    'الخليل',
    'أسواق شعبية وورش الحرف اليدوية وصناعة الزجاج والخزف والتسوق بين الدكاكين التقليدية.',
    'حرف',
    'نور',
    'دار الكرمة',
  ],
  [
    'وادي القلط',
    'أريحا',
    'مسار مشي في الطبيعة بين الجبال والصخور والينابيع. نزهة هادئة في الهواء الطلق لمحبي المغامرة.',
    'طبيعة',
    'سليم',
    'نزل الوادي',
  ],
  [
    'كنيسة المهد',
    'بيت لحم',
    'كنيسة تاريخية للصلاة والحج المسيحي وزيارة الأماكن الدينية والروحية.',
    'عمارة',
    'مريم',
    'دار النجمة',
  ],
  [
    'مدرجات بتير',
    'بيت لحم',
    'بساتين زيتون ومدرجات زراعية خضراء وقنوات ري تراثية للمشي في الريف والتصوير.',
    'طبيعة',
    'نديم',
    'دار الزيتون',
  ],
  [
    'خان الوكالة',
    'نابلس',
    'خان تجاري تاريخي بفناء حجري وأقواس وغرف حول ساحة استراحة القوافل والمسافرين.',
    'عمارة',
    'رامي',
    'دار الياسمين',
  ],
  [
    'سوق البلدة القديمة',
    'نابلس',
    'جولة تذوق في محلات الكنافة والحلويات والمأكولات الشعبية وتجربة الطبخ الفلسطيني.',
    'طعام',
    'ريم',
    'بيت التوت',
  ],
  [
    'قبة الصخرة',
    'القدس',
    'قبة ذهبية تعلو بناءً مثمّنًا في ساحات المسجد الأقصى. تتوزّع على واجهاته زخارف القاشاني والكتابات العربية.',
    'عمارة',
    'هادي',
    'دار القباب',
  ],
  [
    'باب العمود',
    'القدس',
    'بوابة حجرية في السور الشمالي للبلدة القديمة، تنفتح درجاتها الواسعة على أزقة الأسواق ومحال البهارات.',
    'عمارة',
    'هدى',
    'دار الشام',
  ],
  [
    'دير مار سابا',
    'بيت لحم',
    'دير تاريخي على منحدر صخري في وادي قدرون. تتدرّج مبانيه الحجرية فوق الوادي وسط تضاريس برية قاحلة.',
    'عمارة',
    'يوسف',
    'دار البرية',
  ],
  [
    'جبل الفرديس',
    'بيت لحم',
    'تلّ مخروطي يضم آثار قصر وحصن هيروديون. من الأعلى تظهر بقايا الأبراج والساحات وتلال البرية.',
    'آثار',
    'دانا',
    'بيت التل',
  ],
  [
    'سبسطية',
    'نابلس',
    'بلدة أثرية بين بساتين الزيتون تضم شارع الأعمدة وبقايا مسرح روماني. تجمع الجولة بين آثار المدينة وبيوت القرية.',
    'آثار',
    'جود',
    'دار الأعمدة',
  ],
  [
    'جبل جرزيم',
    'نابلس',
    'مطلّ على نابلس وجبل عيبال. يجمع المكان بين المشاهد البانورامية وتاريخ الطائفة السامرية وآثارها.',
    'طبيعة',
    'طارق',
    'بيت الجبل',
  ],
  [
    'دير قرنطل',
    'أريحا',
    'مبانٍ حجرية معلّقة على واجهة الجبل فوق سهل أريحا. تمتد من هنا إطلالة واسعة باتجاه وادي الأردن.',
    'عمارة',
    'مها',
    'دار السهل',
  ],
  [
    'مقام النبي موسى',
    'أريحا',
    'مجمع ديني تاريخي في برية القدس على الطريق إلى أريحا. تميّزه القباب البيضاء والفناء المحاط بالغرف والأروقة.',
    'تراث',
    'باسل',
    'بيت القمر',
  ],
  [
    'المتحف الفلسطيني',
    'بيرزيت',
    'متحف للفن والثقافة الفلسطينية في بيرزيت. تتكامل عمارة المبنى المعاصرة مع الحدائق والمدرّجات المزروعة حوله.',
    'فنون',
    'رنا',
    'بيت اللوز',
  ],
  [
    'الحرم الإبراهيمي',
    'الخليل',
    'مَعلم ديني في قلب الخليل القديمة، تحيط به جدران ضخمة من الحجارة المصقولة وتعلوه المآذن.',
    'تراث',
    'مالك',
    'دار الخليل',
  ],
  [
    'جبل الزيتون',
    'القدس',
    'مرتفعات شرقي القدس تطلّ على أسوار المدينة وقبابها. وجهة لمشاهدة الأفق والتصوير في ضوء المساء.',
    'طبيعة',
    'تمارا',
    'دار الطور',
  ],
  [
    'بئر يعقوب',
    'نابلس',
    'بئر تاريخية داخل كنيسة في شرق نابلس، ينزل الزائر إلى موضعها عبر درج إلى حجرة حجرية أسفل الكنيسة.',
    'تراث',
    'لينا',
    'دار البئر',
  ],
]
// Take one copy of each interest from the site list.
export const interests = [...new Set(['تراث', ...catalog.map((x) => x[3])])]
// 1. Check that the ID starts with S and a positive number.
// 2. Reject numbers outside the site list.
export const validSite = (id) =>
  typeof id === 'string' &&
  /^S[1-9]\d*$/.test(id) &&
  Number(id.slice(1)) <= catalog.length
// 1. Check which data updates are already done.
// 2. Add missing records, links, visits and reviews.
// 3. Refresh search and visit counts in Redis.
export async function upgrade() {
  // 1. Look for the document by ID.
  // 2. Insert it only if it is missing. Keep existing data.
  const seed = async (c, _id, data) =>
    db
      .collection(c)
      .updateOne({ _id }, { $setOnInsert: data }, { upsert: true })
  // Make each VISITED link ID unique so a retry cannot count the same tour twice.
  await graph(
    'CREATE CONSTRAINT visit_id IF NOT EXISTS FOR ()-[v:VISITED]-() REQUIRE v.id IS UNIQUE',
  )
  // 1. Look up the version in MongoDB.
  // 2. Return true if this update is already saved.
  const applied = async (version) =>
    !!(await db.collection('migrations').findOne({ _id: version }))
  // Check if the old login fields still need to be removed.
  if (!(await applied('v6'))) {
    const visitors = db.collection('visitors')
    // Check for the old email index before trying to remove it.
    if (await visitors.indexExists('email_1'))
      // Remove the email index because profiles no longer use email.
      await visitors.dropIndex('email_1')
    // Remove old login fields from all visitors. Keep their profile data.
    await visitors.updateMany(
      {},
      { $unset: { email: 1, salt: 1, digest: 1, password: 1 } },
    )
    // Save the v6 marker so the next start can skip this step.
    await db
      .collection('migrations')
      .updateOne(
        { _id: 'v6' },
        { $setOnInsert: { applied: new Date() } },
        { upsert: true },
      )
  }
  // Check if we need to load the full site list.
  if (!(await applied('v4'))) {
    for (const [
      i,
      [name, city, description, tag, guide, house],
    ] of catalog.entries()) {
      const n = i + 1,
        id = 'S' + n,
        g = 'G' + n,
        h = 'H' + n
      // Insert the city once, even if it has many sites.
      await seed('cities', city, { name: city })
      // Update the site details or create a site if the ID is new.
      await db.collection('sites').updateOne(
        { _id: id },
        {
          $set: {
            name,
            city,
            description,
            tag,
            photo: '/photos/' + id + '.jpg',
          },
        },
        { upsert: true },
      )
      // Add the guide with languages, services and photo details.
      await seed('guides', g, {
        name: guide,
        description: 'جولات محلية في ' + city,
        languages: ['ar', 'en'],
        services: ['جولة مشي'],
        photos: [{ file: g + '.jpg', alt: guide }],
      })
      // Add a guesthouse with a site ID, price and room details.
      await seed('guesthouses', h, {
        name: house,
        city,
        price: 100 + n * 10,
        site: id,
        rooms: [{ type: 'double', capacity: 2 }],
        description: 'إقامة في ' + city,
        services: ['إفطار'],
        photos: [{ file: h + '.jpg', alt: house }],
      })
      // Link a tour to its site and guide using their IDs.
      await seed('tours', 'T' + n, {
        guide: g,
        site: id,
        price: 30 + 10 * n,
        durationMinutes: 60 + 30 * (n % 3),
      })
      // Reuse or create nodes for the site, city, guide and house.
      await graph(
        // Link the site and house to the city, the guide to the site and the site to its theme.
        `MERGE (s:Site {id:$id}) SET s.name=$name
   MERGE (c:City {id:$city}) MERGE (g:Guide {id:$g}) MERGE (h:Guesthouse {id:$h})
   MERGE (s)-[:LOCATED_IN]->(c) MERGE (h)-[:LOCATED_IN]->(c) MERGE (g)-[:COVERS]->(s)
   MERGE (i:Interest {id:$tag}) MERGE (s)-[:HAS_THEME]->(i)`,
        { id, name, city, g, h, tag },
      )
      // Delete old site text from Redis so the next read gets fresh data.
      await redis.del('site:' + id)
    }
    // Link pairs of sites in the same city with NEAR. This is not a distance check.
    await graph(
      // The ID order prevents self links and keeps only one direction per pair.
      'MATCH (a:Site)-[:LOCATED_IN]->(c:City)<-[:LOCATED_IN]-(b:Site) WHERE a.id<b.id MERGE (a)-[:NEAR]->(b)',
    )
    // Save v4 after the sites and links are ready.
    await db
      .collection('migrations')
      .insertOne({ _id: 'v4', applied: new Date() })
  }
  // Check if sample visits have already been added.
  if (!(await applied('v2'))) {
    for (const [user, tags] of [
      ['V2', ['تراث', 'فنون', 'طبيعة', 'عمارة']],
      ['V3', ['تراث', 'آثار', 'حرف', 'طعام']],
    ]) {
      // Change the interests for two sample visitors in MongoDB.
      await db
        .collection('visitors')
        .updateOne({ _id: user }, { $set: { interests: tags } })
      // Copy their interests to Neo4j as links.
      await profileGraph(user, tags)
    }
    // Make 36 sample tours. Put more visits in April to show a busy month.
    for (let i = 0; i < 36; i++) {
      const id = 'season' + i,
        site = 'S' + (4 + (i % 5)),
        visitor = i % 2 ? 'V3' : 'V2',
        days = (i % 9) + 1
      const time = Date.UTC(2025, i < 20 ? 3 : i % 12, 1 + (i % 25), 9),
        created = time - days * 86400000
      // Save a completed booking with its start and end times.
      await seed('bookings', id, {
        visitor,
        site,
        kind: 'tour',
        created,
        completed: time,
        status: 'completed',
        pending: [],
      })
      // Link this visitor and site with the booking ID.
      await graph(
        'MATCH (v:Visitor {id:$visitor}),(s:Site {id:$site}) MERGE (v)-[:VISITED {id:$id}]->(s)',
        { visitor, site, id },
      )
      // Write one visit at the end time and include the wait in days.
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
      // Write a separate booking event at the time of the request.
      await point(
        'bookings,site=' +
          site +
          ',ref=' +
          id +
          ',kind=tour count=1i ' +
          created,
      )
    }
    // Mark the sample visits as complete in MongoDB.
    await db
      .collection('migrations')
      .insertOne({ _id: 'v2', applied: new Date() })
  }
  // Find old bookings that have no service ID.
  for (const b of await db
    .collection('bookings')
    .find({ service: { $exists: false } })
    .toArray()) {
    // Save the tour ID or house ID for each old booking.
    await db.collection('bookings').updateOne(
      { _id: b._id },
      {
        $set: { service: (b.kind === 'tour' ? 'T' : 'H') + b.site.slice(1) },
      },
    )
  }
  // Check if sample reviews still need to be added.
  if (!(await db.collection('migrations').findOne({ _id: 'v3' }))) {
    // Find only bookings with IDs that start with season.
    for (const b of await db
      .collection('bookings')
      .find({ _id: /^season/ })
      .toArray()) {
      const rating = 3 + (Number(b._id.slice(6)) % 3)
      // Save one sample review for this booking.
      await seed('reviews', b._id, {
        booking: b._id,
        kind: 'tour',
        site: b.site,
        visitor: b.visitor,
        rating,
        created: b.completed,
        comment: [
          'تجربة حلوة، تمنيت وقت أطول.',
          'استمتعنا بالمكان وبشرح المرشد.',
          'أنصح بالجولة مع الأصدقاء.',
        ][rating - 3],
        pending: [],
      })
      // Write the score to InfluxDB with the site, guide and booking IDs.
      await point(
        'ratings,site=' +
          b.site +
          ',guide=G' +
          b.site.slice(1) +
          ',ref=' +
          b._id +
          ' score=' +
          rating +
          'i ' +
          b.completed,
      )
    }
    for (const i of [2, 4, 6]) {
      // Add French to these guides once. $addToSet skips repeated values.
      await db
        .collection('guides')
        .updateOne({ _id: 'G' + i }, { $addToSet: { languages: 'fr' } })
    }
    for (const i of [1, 2, 3, 4, 5, 6, 7, 8]) {
      // Save the room details and site ID for each house.
      await db
        .collection('guesthouses')
        .updateOne(
          { _id: 'H' + i },
          { $set: { rooms: [{ type: 'double', capacity: 2 }], site: 'S' + i } },
        )
      // Update the tour length in minutes.
      await db
        .collection('tours')
        .updateOne(
          { _id: 'T' + i },
          { $set: { durationMinutes: 60 + 30 * (i % 3) } },
        )
      // Remove the old tour from Redis so the new length can appear.
      await redis.del('tour:S' + i)
    }
    // Save v3 after the reviews and service changes are ready.
    await db
      .collection('migrations')
      .insertOne({ _id: 'v3', applied: new Date() })
  }
  // Editorial suggestions are separate from the descriptions used for semantic search.
  // Check if the site tips are already in MongoDB.
  if (!(await applied('v5'))) {
    const highlights = [
      'تتبّع التفاصيل الصغيرة في مشهد شجرة الحياة، وقارن بين رسوم الحيوانات والزخارف الهندسية في أرضيات الفسيفساء.',
      'قارن بين بقايا الجدران الدائرية وطبقات البناء المحيطة بها، ثم تأمّل موقع التل بالنسبة إلى واحة أريحا.',
      'تابع انتقال السوق من الأزقة المسقوفة إلى الساحات المفتوحة، ولاحظ العقود الحجرية فوق أبواب المحال.',
      'راقب تغيّر لون الصخور على جانبي الوادي وابحث عن الخط الأخضر الذي ترسمه المياه وسط المنحدرات.',
      'ابدأ من ساحة المهد وتأمّل المدخل المنخفض، ثم لاحظ صفوف الأعمدة والزخارف في الصحن.',
      'تتبّع مسار الماء من العين إلى البساتين، وشاهد كيف تقسم الجدران الحجرية سفوح الجبل إلى قطع قابلة للزراعة.',
      'قف في الساحة الوسطى وتأمّل توزيع الغرف حول الفناء. تخيّل كيف كانت تصل القوافل ببضائعها إلى الخان.',
      'قارن بين ألوان التوابل وروائحها، وتعرّف على طريقة تحضير الكنافة النابلسية في محال السوق.',
      'تأمّل تناسق الأضلاع الثمانية والزخارف الزرقاء، وقارن شكل القبة من زوايا مختلفة في الساحات.',
      'من أعلى الدرج تظهر الأبراج على جانبي المدخل. تتغيّر المشاهد من اتساع الساحة إلى ممرات البلدة القديمة الضيقة.',
      'من الجهة المقابلة للوادي يمكن ملاحظة كيف تتصل الشرفات والممرات بمستويات الجرف المختلفة.',
      'تتبّع الخط الدائري للقمة وميّز بقايا الغرف والأبراج، ثم انظر إلى امتداد الموقع عند سفح التل.',
      'قارن بين صفوف الأعمدة القديمة وبيوت البلدة الحجرية. يمرّ المسار بين بقايا أثرية وحقول مزروعة.',
      'تعرّف على موقع نابلس بين الجبلين من الأعلى، وحدّد مسار الوادي الذي تمتد فيه أحياء المدينة.',
      'لاحظ كيف تتبع شرفات الدير حافة الجرف وكيف تبدو المزارع في السهل أسفل الجبل.',
      'تتبّع القباب الصغيرة حول الفناء، وقارن لون الحجر الفاتح بألوان التلال المحيطة بالمقام.',
      'لاحظ كيف تحاكي زوايا المبنى خطوط المدرجات. انتقل بين مساحات العرض والحديقة للتعرّف على النباتات المحلية.',
      'تأمّل اختلاف أحجام الكتل الحجرية في السور الخارجي، وقارنها بالبناء في الأزقة المحيطة بالحرم.',
      'ابحث في المشهد عن قبة الصخرة وبوابات السور. يساعد اختلاف الارتفاع على قراءة شكل البلدة القديمة.',
      'تأمّل الرسوم والأيقونات داخل الكنيسة، وقارن بين اتساع القاعة العلوية وحجرة البئر الصغيرة.',
    ]
    if (highlights.length !== catalog.length)
      throw Error('Missing destination highlights')
    for (const [i, highlight] of highlights.entries()) {
      const id = 'S' + (i + 1)
      // Save a short tip for this site without changing its search text.
      await db
        .collection('sites')
        .updateOne({ _id: id }, { $set: { highlight } })
      // Clear the old site copy in Redis.
      await redis.del('site:' + id)
    }
    // Save v5 so the next start can skip the tips.
    await db
      .collection('migrations')
      .insertOne({ _id: 'v5', applied: new Date() })
  }
  // Store the survey separately and load the larger test set before ranking sites.
  await seedSurvey()
  await expandSamples(interests)
  // Build search vectors and count completed tours for each site.
  await indexSites()
}
