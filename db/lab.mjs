import { db, graph, influx, point, cache, ready, close } from './connect.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
// Use a new ID so these tests do not change a real visitor.
const id = 'lab' + randomUUID().slice(0, 8)
// Print the command name and its result on one line.
const show = (command, value) => console.log(command, JSON.stringify(value))
try {
  // Wait until the four databases can answer.
  await ready()
  const visitors = db.collection('visitors')
  console.log('MongoDB')
  // Create a visitor for this test.
  await visitors.insertOne({ _id: id, name: 'Rami' })
  // Read the visitor by ID.
  show('insertOne + findOne', await visitors.findOne({ _id: id }))
  // Change only the name with $set.
  await visitors.updateOne({ _id: id }, { $set: { name: 'Sami' } })
  // Read the document again to check the change.
  const v = await visitors.findOne({ _id: id })
  assert.equal(v.name, 'Sami')
  show('updateOne', v)
  // Delete only the test visitor and check that one document was removed.
  assert.equal((await visitors.deleteOne({ _id: id })).deletedCount, 1)
  // Check that this ID now returns no document.
  show('deleteOne', await visitors.findOne({ _id: id }))
  show(
    'Completed tours by rating',
    // Calculate the average review score and number of reviews per site.
    await db
      .collection('reviews')
      .aggregate([
        {
          // Join each review to its booking by ID.
          $lookup: {
            from: 'bookings',
            localField: 'booking',
            foreignField: '_id',
            as: 'b',
          },
        },
        // Turn the list of matching bookings into rows.
        { $unwind: '$b' },
        // Keep only finished tours. Leave out stays.
        { $match: { 'b.status': 'completed', 'b.kind': 'tour' } },
        {
          // Group by site. Add one for each review and find the mean score.
          $group: {
            _id: '$site',
            avg: { $avg: '$rating' },
            reviews: { $sum: 1 },
          },
        },
        // Show the highest average first.
        { $sort: { avg: -1 } },
      ])
      .toArray(),
  )

  console.log('Neo4j')
  // Reuse this pattern to find the test visitor and the visit link.
  const match = 'MATCH (v:Visitor {id:$id})-[r:VISITED]->(s:Site) '
  show(
    'CREATE',
    // Create a test visitor with a one-day visit to site S1.
    await graph(
      'MATCH (s:Site {id:"S1"}) CREATE (v:Visitor {id:$id})-[r:VISITED {days:1}]->(s) RETURN v.id,s.id',
      { id },
    ),
  )
  // Read the visitor ID, visit length and site ID.
  show('MATCH', await graph(match + 'RETURN v.id,r.days,s.id', { id }))
  // Change the number of days on the link to two.
  const changed = await graph(match + 'SET r.days=2 RETURN r.days', { id })
  assert.equal(changed[0][0], 2)
  show('SET', changed)
  // Delete the test link and visitor. Keep the site.
  await graph(match + 'DELETE r,v', { id })
  // Check that the test visit is gone.
  assert.equal((await graph(match + 'RETURN v.id', { id })).length, 0)
  show('DELETE', id)
  show(
    'Recommendations',
    // Find sites visited by people with a shared interest. Skip sites V1 has visited.
    // Count each other visitor once and put the largest count first.
    await graph(`MATCH (v:Visitor {id:'V1'})-[:INTERESTED_IN]->(:Interest)<-[:INTERESTED_IN]-(other:Visitor)-[:VISITED]->(s:Site)
 WHERE v<>other AND NOT (v)-[:VISITED]->(s)
 RETURN s.name,count(DISTINCT other) AS peers ORDER BY peers DESC`),
  )

  console.log('InfluxDB')
  const now = Date.now(),
    // Read only practice points with this test ID.
    q = "SELECT * FROM practice WHERE ref='" + id + "'"
  for (const n of [1, 2]) {
    // Use the same tag and time twice. The second write changes the score.
    await point('practice,ref=' + id + ' score=' + n + 'i ' + now)
    // Read the point and check that there is only one row.
    const rows = await influx(q)
    show('INSERT + SELECT', rows)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].score, n)
  }
  // Delete only this test point.
  await influx("DELETE FROM practice WHERE ref='" + id + "'")
  // Run the same read again to check that no rows remain.
  assert.equal((await influx(q)).length, 0)
  show('DELETE', id)
  show(
    'Daily visits by site',
    // Group visits by site and day. Get the total visits and average wait.
    await influx(
      'SELECT SUM(count) AS total, MEAN(leadDays) AS avgDays FROM visits GROUP BY site,time(1d) fill(none) ORDER BY time DESC LIMIT 3',
    ),
  )

  console.log('Redis')
  // Make a test string that expires after 60 seconds.
  await cache('SET', id, 'requested', 'EX', '60')
  // Read the current value.
  show('GET', await cache('GET', id))
  // XX changes the value only if this key still exists.
  await cache('SET', id, 'confirmed', 'XX', 'EX', '60')
  // Check that the key now says confirmed.
  const status = await cache('GET', id)
  assert.equal(status, 'confirmed')
  show('SET XX', status)
  // Delete the test key and check the number of keys removed.
  assert.equal(await cache('DEL', id), 1)
  // GET should now return null.
  show('DEL', await cache('GET', id))
  // Make a test sorted set with two site scores.
  await cache('ZADD', id, '1', 'S1', '2', 'S2')
  show(
    'Weighted popularity and demo interest',
    // ZUNION adds twice the visit score to the test interest score.
    await cache(
      // WITHSCORES returns each site and its score without saving a new set.
      'ZUNION',
      '2',
      'popular',
      id,
      'WEIGHTS',
      '2',
      '1',
      'AGGREGATE',
      'SUM',
      'WITHSCORES',
    ),
  )
  // Delete the test set. Keep the real popular set.
  await cache('DEL', id)
  console.log('CRUD checks passed')
} finally {
  await close()
}
