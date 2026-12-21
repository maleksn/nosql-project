import { db, record } from './connect.mjs'

// PCBS 2025, West Bank households that took domestic trips.
// Each number is a percentage. The report has no individual site reviews.
const source = 'https://www.pcbs.gov.ps/media/wqjf14lo/book2757.pdf'
const survey = {
  _id: 'pcbs-west-bank-2025',
  year: 2025,
  source,
  tables: { duration: 3, destination: 4, availability: 7, satisfaction: 8 },
  duration: { sameDay: 37.7, overnight: 62.3 },
  destinations: [
    ['نابلس', 21.3], ['بيت لحم', 17.8], ['رام الله والبيرة', 16.5],
    ['أريحا والأغوار', 16.1], ['قلقيلية', 15.3], ['الخليل', 9.4],
    ['طوباس والأغوار الشمالية', 1.2], ['القدس', 0.7], ['طولكرم', 0.7],
    ['سلفيت', 0.4], ['جنين', 0.4],
  ],
  services: [
    service('guides', 'الإرشاد السياحي', 4.2, [20.9, 56.7, 2.3, 0, 0, 20.1]),
    service('hotels', 'الفنادق', 3.4, [23.4, 51, 0, 0, 0, 25.6]),
    service('parks', 'المطاعم والمتنزهات', 99.6, [63.4, 19.8, 1.9, 1.6, 0, 13.4]),
    service('cafes', 'المقاهي', 40.5, [21.8, 46.5, 2.5, 0, 0, 29.1]),
    service('pools', 'المسابح', 33.8, [41.7, 50.2, 4.1, 2.7, 0, 1.3]),
    service('shops', 'المحلات التجارية', 88.7, [57.7, 25.5, 6.1, 2, 0, 8.6]),
    service('health', 'المرافق الصحية', 51.3, [22.2, 50.9, 21.4, 1.9, 3.4, 0.2]),
  ],
}

// Give each answer in table 8 a name. Keep unknown answers separate.
function service(id, name, available, [veryGood, good, fair, poor, veryPoor, unknown]) {
  return { id, name, available, veryGood, good, fair, poor, veryPoor, unknown }
}

// Insert the published survey once. Keep it outside the booking and review data.
export async function seedSurvey() {
  const { _id, ...fields } = survey
  await db.collection('official_statistics').updateOne(
    { _id }, { $setOnInsert: fields }, { upsert: true },
  )
}

// Read one survey by its unique ID. Show the read on the monitor.
export async function officialSurvey() {
  const result = await db.collection('official_statistics').findOne({ _id: survey._id })
  record('MongoDB', 'db.official_statistics.findOne({_id:"' + survey._id + '"})')
  if (!result) throw Error('Missing PCBS survey')
  return result
}
