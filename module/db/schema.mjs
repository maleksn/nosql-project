import { db, graph, influx, redis } from './connect.mjs'
export async function cluster() {
  const status = await db.admin().command({ replSetGetStatus: 1 })
  return status.members.map((m) => ({
    name: m.name,
    state: m.stateStr,
    health: m.health,
  }))
}
export async function scheme() {
  const collections = await db.listCollections().toArray()
  const mongo = await Promise.all(
    collections.map(async ({ name }) => {
      const col = db.collection(name)
      const fields = await col
        .aggregate([
          { $project: { kv: { $objectToArray: '$$ROOT' } } },
          { $unwind: '$kv' },
          {
            $group: { _id: '$kv.k', types: { $addToSet: { $type: '$kv.v' } } },
          },
          { $sort: { _id: 1 } },
        ])
        .toArray()
      return {
        name,
        count: await col.countDocuments(),
        fields: fields.map((f) => f._id + ' · ' + f.types.join('/')),
        notes: (await col.indexes()).map(
          (i) =>
            JSON.stringify(i.key) +
            (i.unique || i.name === '_id_' ? ' UNIQUE' : ''),
        ),
      }
    }),
  )
  const edges = await graph(
    'MATCH (a)-[r]->(b) RETURN labels(a)[0],type(r),labels(b)[0],count(r),collect(DISTINCT keys(r)) ORDER BY type(r)',
    {},
    false,
  )
  const nodes = await graph(
    'MATCH (n) RETURN labels(n)[0],count(n),collect(DISTINCT keys(n)) ORDER BY labels(n)[0]',
    {},
    false,
  )
  const measurements = await influx('SHOW MEASUREMENTS', false)
  const series = await Promise.all(
    measurements
      .filter((m) => /^\w+$/.test(m.name))
      .map(async ({ name }) => {
        const fields = await influx(
          'SHOW FIELD KEYS FROM "' + name + '"',
          false,
        )
        const tags = await influx('SHOW TAG KEYS FROM "' + name + '"', false)
        return {
          name,
          fields: [
            'time · timestamp',
            ...fields.map((f) => f.fieldKey + ' · ' + f.fieldType),
          ],
          notes: tags.map((t) => 'tag · ' + t.tagKey),
        }
      }),
  )
  const keys = [
    ['session:*', 'string', 'Visitor ID', '1800 s'],
    ['site:*', 'string', 'Site JSON', '600 s'],
    ['tour:*', 'string', 'Tour JSON', '300 s'],
    ['popular', 'zset', 'Site ID → completed tours', 'persistent'],
    ['vec:*', 'hash', 'embedding · FLOAT32 × 384', 'places · FLAT · COSINE'],
    ['monitor:log', 'list', 'Latest 80 commands', 'shared across both servers'],
    [
      'monitor:recent:*',
      'list',
      'Latest 20 commands per database',
      'shared across both servers',
    ],
  ]
  const patterns = await Promise.all(
    keys.map(async ([name, type, field, note]) => {
      const matches = new Set()
      for await (const k of redis.scanIterator({ MATCH: name })) matches.add(k)
      return {
        name,
        count: matches.size,
        fields: [
          matches.size ? await redis.type([...matches][0]) : type,
          field,
        ],
        notes: [note],
      }
    }),
  )
  return {
    nodes: await cluster(),
    databases: [
      {
        name: 'MongoDB',
        subtitle: 'Collections · fields · indexes',
        items: mongo,
      },
      {
        name: 'Neo4j',
        subtitle: 'Node labels · directed relationships',
        items: [
          ...nodes.map(([name, count, k]) => ({
            name,
            count,
            fields: [...new Set(k.flat())],
          })),
          ...edges.map(([a, name, b, count, k]) => ({
            name,
            count,
            fields: [a + ' → ' + b, ...new Set(k.flat())],
          })),
        ],
      },
      {
        name: 'InfluxDB',
        subtitle: 'Measurements · fields · tags',
        items: series,
      },
      {
        name: 'Redis',
        subtitle: 'Key patterns · data types · expiration',
        items: patterns,
      },
    ],
  }
}
