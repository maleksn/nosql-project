import { db, graph, influx, redis } from './connect.mjs'
// 1. Ask MongoDB for the replica set status.
// 2. Return each server's name, role and health.
export async function cluster() {
  // replSetGetStatus tells us which member is primary and which are secondary.
  const status = await db.admin().command({ replSetGetStatus: 1 })
  return status.members.map((m) => ({
    name: m.name,
    state: m.stateStr,
    health: m.health,
  }))
}
// 1. Read the structure of each database.
// 2. Collect fields, indexes, links, tags and key types.
// 3. Send the four views and MongoDB server status to the schema page.
export async function scheme() {
  // List the collections we can inspect.
  const collections = await db.listCollections().toArray()
  const mongo = await Promise.all(
    // Read each collection separately.
    collections.map(async ({ name }) => {
      const col = db.collection(name)
      // Find the field names and all data types seen in this collection.
      const fields = await col
        .aggregate([
          // Turn each document into a list of field names and values.
          { $project: { kv: { $objectToArray: '$$ROOT' } } },
          // Make one row for each field.
          { $unwind: '$kv' },
          {
            // Group by field name. Keep each type once.
            $group: { _id: '$kv.k', types: { $addToSet: { $type: '$kv.v' } } },
          },
          // Sort the field names in order.
          { $sort: { _id: 1 } },
        ])
        .toArray()
      return {
        name,
        // Count documents in this collection.
        count: await col.countDocuments(),
        fields: fields.map((f) => f._id + ' · ' + f.types.join('/')),
        // List the indexed fields and show which indexes require unique values.
        notes: (await col.indexes()).map(
          (i) =>
            JSON.stringify(i.key) +
            (i.unique || i.name === '_id_' ? ' UNIQUE' : ''),
        ),
      }
    }),
  )
  // Group links by start node type, link type and end node type. Count them and list their fields.
  const edges = await graph(
    'MATCH (a)-[r]->(b) RETURN labels(a)[0],type(r),labels(b)[0],count(r),collect(DISTINCT keys(r)) ORDER BY type(r)',
    {},
    false,
  )
  // Count nodes by label and collect the field names found on them.
  const nodes = await graph(
    'MATCH (n) RETURN labels(n)[0],count(n),collect(DISTINCT keys(n)) ORDER BY labels(n)[0]',
    {},
    false,
  )
  // List InfluxDB measurements such as visits and ratings.
  const measurements = await influx('SHOW MEASUREMENTS', false)
  const series = await Promise.all(
    measurements
      .filter((m) => /^\w+$/.test(m.name))
      // Read the fields and tags for one measurement.
      .map(async ({ name }) => {
        // Get field names and types, for example count and integer.
        const fields = await influx(
          'SHOW FIELD KEYS FROM "' + name + '"',
          false,
        )
        // Get the tag names used to group data, for example site.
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
  // List the Redis key patterns we expect, even if some keys are missing.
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
    // Check one key pattern at a time.
    keys.map(async ([name, type, field, note]) => {
      const matches = new Set()
      // SCAN reads matching keys in small groups. Count each key once.
      for await (const k of redis.scanIterator({ MATCH: name })) matches.add(k)
      return {
        name,
        count: matches.size,
        fields: [
          // Ask Redis for the type of one matching key or show the expected type.
          matches.size ? await redis.type([...matches][0]) : type,
          field,
        ],
        notes: [note],
      }
    }),
  )
  return {
    // Include the live MongoDB server roles.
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
