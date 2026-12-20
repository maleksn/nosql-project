import { graph } from './connect.mjs'
// 1. Go through the six node types.
// 2. Make IDs unique within each type.
export async function graphConstraints() {
  for (const label of [
    'Visitor',
    'Site',
    'Guide',
    'Guesthouse',
    'City',
    'Interest',
  ])
    // IF NOT EXISTS lets us run the rule again at startup.
    await graph(
      'CREATE CONSTRAINT IF NOT EXISTS FOR (n:' +
        label +
        ') REQUIRE n.id IS UNIQUE',
    )
}
// 1. Find or create the visitor.
// 2. Remove old interest links and add the current ones.
export async function profileGraph(id, tags) {
  // MERGE reuses a matching node or link. DELETE removes only the old links.
  await graph(
    // UNWIND reads one tag at a time. Visitors can share an Interest node.
    `MERGE (v:Visitor {id:$id})
 WITH v OPTIONAL MATCH (v)-[old:INTERESTED_IN]->() DELETE old
 WITH DISTINCT v UNWIND $tags AS tag MERGE (i:Interest {id:tag})
 MERGE (v)-[:INTERESTED_IN]->(i)`,
    { id, tags },
  )
}
// 1. Find other visitors who share an interest with this visitor.
// 2. Keep sites they visited that this visitor has not visited.
// 3. Rank by shared themes, then by the number of other visitors.
export async function recommendations(id) {
  // This only reads the graph. Opening a page does not add an interest.
  return graph(
    // DISTINCT counts each person or theme once. The site ID breaks ties.
    `MATCH (v:Visitor {id:$id})-[:INTERESTED_IN]->(i:Interest)<-[:INTERESTED_IN]-(peer:Visitor)-[:VISITED]->(s:Site)
 WHERE v<>peer AND NOT (v)-[:VISITED]->(s)
 OPTIONAL MATCH (v)-[:INTERESTED_IN]->(theme:Interest)<-[:HAS_THEME]-(s)
 RETURN s.id,count(DISTINCT peer) AS people,count(DISTINCT theme) AS relevance
 ORDER BY relevance DESC,people DESC,s.id`,
    { id },
  )
}
// 1. Find the city and follow LOCATED_IN links back to sites.
// 2. Return each site ID only once.
export async function sitesInCity(city) {
  // The arrow points from site to city. This query does not use NEAR.
  const rows = await graph(
    'MATCH (c:City {id:$city})<-[:LOCATED_IN]-(s:Site) RETURN DISTINCT s.id',
    { city },
  )
  return rows.flat()
}
// 1. Find nearby sites and guides for the selected site.
// 2. Return two lists of IDs for the site page.
export async function siteGraph(site) {
  // Read existing NEAR links in either direction.
  const nearby = await graph(
    'MATCH (:Site {id:$site})-[:NEAR]-(s:Site) RETURN s.id',
    { site },
  )
  // Follow COVERS from a guide to this site to get the guide ID.
  const coverage = await graph(
    'MATCH (g:Guide)-[:COVERS]->(:Site {id:$site}) RETURN g.id',
    { site },
  )
  return { nearby, coverage }
}
// 1. Find the visitor and site for a completed tour.
// 2. Save one VISITED link for this booking.
// 3. Report an error if a node is missing so the backend can try again.
export async function visit(b) {
  // The booking ID lets a retry reuse the link and a new tour add another link.
  await graph(
    'MATCH (v:Visitor {id:$visitor}),(s:Site {id:$site}) MERGE (v)-[:VISITED {id:$id}]->(s) RETURN s.id',
    { visitor: b.visitor, site: b.site, id: b._id },
  ).then((rows) => {
    if (!rows.length) throw Error('Missing graph node')
  })
}
