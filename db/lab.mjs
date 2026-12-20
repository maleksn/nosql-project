import { db, graph, influx, point, cache, ready, close } from './connect.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const id = 'lab' + randomUUID().slice(0, 8)
const show = (command, value) => console.log(command, JSON.stringify(value))
try {
  await ready()
  const visitors = db.collection('visitors')
  console.log('MongoDB')
  await visitors.insertOne({ _id: id, name: 'Rami' })
  show('insertOne + findOne', await visitors.findOne({ _id: id }))
  await visitors.updateOne({ _id: id }, { $set: { name: 'Sami' } })
  const v = await visitors.findOne({ _id: id })
  assert.equal(v.name, 'Sami')
  show('updateOne', v)
  assert.equal((await visitors.deleteOne({ _id: id })).deletedCount, 1)
  show('deleteOne', await visitors.findOne({ _id: id }))
  show(
    'Completed tours by rating',
    await db
      .collection('reviews')
      .aggregate([
        {
          $lookup: {
            from: 'bookings',
            localField: 'booking',
            foreignField: '_id',
            as: 'b',
          },
        },
        { $unwind: '$b' },
        { $match: { 'b.status': 'completed', 'b.kind': 'tour' } },
        {
          $group: {
            _id: '$site',
            avg: { $avg: '$rating' },
            reviews: { $sum: 1 },
          },
        },
        { $sort: { avg: -1 } },
      ])
      .toArray(),
  )

  console.log('Neo4j')
  const match = 'MATCH (v:Visitor {id:$id})-[r:VISITED]->(s:Site) '
  show(
    'CREATE',
    await graph(
      'MATCH (s:Site {id:"S1"}) CREATE (v:Visitor {id:$id})-[r:VISITED {days:1}]->(s) RETURN v.id,s.id',
      { id },
    ),
  )
  show('MATCH', await graph(match + 'RETURN v.id,r.days,s.id', { id }))
  const changed = await graph(match + 'SET r.days=2 RETURN r.days', { id })
  assert.equal(changed[0][0], 2)
  show('SET', changed)
  await graph(match + 'DELETE r,v', { id })
  assert.equal((await graph(match + 'RETURN v.id', { id })).length, 0)
  show('DELETE', id)
  show(
    'Recommendations',
    await graph(`MATCH (v:Visitor {id:'V1'})-[:INTERESTED_IN]->(:Interest)<-[:INTERESTED_IN]-(other:Visitor)-[:VISITED]->(s:Site)
 WHERE v<>other AND NOT (v)-[:VISITED]->(s)
 RETURN s.name,count(DISTINCT other) AS peers ORDER BY peers DESC`),
  )

  console.log('InfluxDB')
  const now = Date.now(),
    q = "SELECT * FROM practice WHERE ref='" + id + "'"
  for (const n of [1, 2]) {
    await point('practice,ref=' + id + ' score=' + n + 'i ' + now)
    const rows = await influx(q)
    show('INSERT + SELECT', rows)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].score, n)
  }
  await influx("DELETE FROM practice WHERE ref='" + id + "'")
  assert.equal((await influx(q)).length, 0)
  show('DELETE', id)
  show(
    'Daily visits by site',
    await influx(
      'SELECT SUM(count) AS total, MEAN(leadDays) AS avgDays FROM visits GROUP BY site,time(1d) fill(none) ORDER BY time DESC LIMIT 3',
    ),
  )

  console.log('Redis')
  await cache('SET', id, 'requested', 'EX', '60')
  show('GET', await cache('GET', id))
  await cache('SET', id, 'confirmed', 'XX', 'EX', '60')
  const status = await cache('GET', id)
  assert.equal(status, 'confirmed')
  show('SET XX', status)
  assert.equal(await cache('DEL', id), 1)
  show('DEL', await cache('GET', id))
  await cache('ZADD', id, '1', 'S1', '2', 'S2')
  show(
    'Weighted popularity and demo interest',
    await cache(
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
  await cache('DEL', id)
  console.log('CRUD checks passed')
} finally {
  await close()
}
