import { graph } from './connect.mjs'
export async function graphConstraints() {
  for (const label of [
    'Visitor',
    'Site',
    'Guide',
    'Guesthouse',
    'City',
    'Interest',
  ])
    await graph(
      'CREATE CONSTRAINT IF NOT EXISTS FOR (n:' +
        label +
        ') REQUIRE n.id IS UNIQUE',
    )
}
export async function profileGraph(id, tags) {
  await graph(
    `MERGE (v:Visitor {id:$id})
 WITH v OPTIONAL MATCH (v)-[old:INTERESTED_IN]->() DELETE old
 WITH DISTINCT v UNWIND $tags AS tag MERGE (i:Interest {id:tag})
 MERGE (v)-[:INTERESTED_IN]->(i)`,
    { id, tags },
  )
}
export async function recommendations(id) {
  return graph(
    `MATCH (v:Visitor {id:$id})-[:INTERESTED_IN]->(i:Interest)<-[:INTERESTED_IN]-(peer:Visitor)-[:VISITED]->(s:Site)
 WHERE v<>peer AND NOT (v)-[:VISITED]->(s)
 OPTIONAL MATCH (v)-[:INTERESTED_IN]->(theme:Interest)<-[:HAS_THEME]-(s)
 RETURN s.id,count(DISTINCT peer) AS people,count(DISTINCT theme) AS relevance
 ORDER BY relevance DESC,people DESC,s.id`,
    { id },
  )
}
export async function sitesInCity(city) {
  const rows = await graph(
    'MATCH (c:City {id:$city})<-[:LOCATED_IN]-(s:Site) RETURN DISTINCT s.id',
    { city },
  )
  return rows.flat()
}
export async function siteGraph(site) {
  const nearby = await graph(
    'MATCH (:Site {id:$site})-[:NEAR]-(s:Site) RETURN s.id',
    { site },
  )
  const coverage = await graph(
    'MATCH (g:Guide)-[:COVERS]->(:Site {id:$site}) RETURN g.id',
    { site },
  )
  return { nearby, coverage }
}
export async function visit(b) {
  await graph(
    'MATCH (v:Visitor {id:$visitor}),(s:Site {id:$site}) MERGE (v)-[:VISITED {id:$id}]->(s) RETURN s.id',
    { visitor: b.visitor, site: b.site, id: b._id },
  ).then((rows) => {
    if (!rows.length) throw Error('Missing graph node')
  })
}
