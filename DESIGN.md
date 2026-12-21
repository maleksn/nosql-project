# Data design and trade-offs

## Components

```mermaid
flowchart TD
  U[Visitor browser] --> N[NGINX on localhost 3080]
  M[Monitor and schema pages] --> N
  N --> A[Node app-1]
  N --> B[Node app-2]
  A --> D[Shared data access code in each process]
  B --> D
  D --> P[(MongoDB primary)]
  P --> S[(Secondary)]
  P --> T[(Secondary)]
  D --> G[(Neo4j)]
  D --> I[(InfluxDB)]
  D --> R[(Redis)]
  D --> E[Local multilingual encoder]
```

The shared data access code runs inside each worker. The encoder returns vectors. The worker stores and queries them in Redis. NGINX balances requests across the workers and resolves service names inside Docker. Sessions and command history live in Redis so a browser does not need to stick to a particular worker.

## Storage decisions

| Workload and access pattern | Choice | Alternative and trade-off |
| --- | --- | --- |
| Retrieve a profile, edit interests, list a visitor's recent bookings | MongoDB embeds languages and photo metadata, references shared records and updates each booking atomically | Cassandra could serve a visitor timeline efficiently, but alternate lookups would require additional tables or indexes. |
| Explore neighbors, guide coverage and other visitors with shared interests | Neo4j stores directed edges and filters previously visited sites in Cypher | MongoDB aggregation can traverse references, but the multi-hop paths are more direct to express in Cypher. |
| Compare completed visits, ratings and booking lead times over time windows | InfluxDB stores tagged points with UTC timestamps and groups by day | Redis counters would make a fixed leaderboard fast but require more structures for arbitrary historical ranges. |
| Read session data, cache popular pages, rank sites and search descriptions | Redis 8 supplies TTL, strings, sorted sets and an exact cosine vector index over hashes | A separate vector service such as Qdrant would isolate vector load but add a fifth store and more synchronization work. |

## A read and a write

The site page tries the Redis site key first. On a miss it reads MongoDB and caches the result for 600 seconds. Tour listings expire after 300 seconds. Neo4j returns nearby sites and guides, MongoDB returns top reviews and InfluxDB returns completed visits. A hit saves only the site lookup. Changes made manually to source data may remain invisible until the cached key expires. Rebuild the description vectors on app-1 startup after editing descriptions.

```mermaid
sequenceDiagram
  participant UI as Provider
  participant A as Node worker
  participant M as MongoDB
  participant G as Neo4j
  participant I as InfluxDB
  participant R as Redis
  UI->>A: Confirm attendance
  A->>M: Match confirmed booking and set completed with pending jobs
  M-->>A: Majority acknowledgement
  A->>G: MERGE VISITED by booking ID
  A->>I: Write visit and lead time at completion time
  A->>R: Set popularity score and expire affected listing
  A->>M: Remove each successful job from pending
  A-->>UI: Return saved booking result
```

MongoDB is authoritative for booking state. The application accepts requested → confirmed → completed and cancellation from requested or confirmed. A conditional write protects against two simultaneous transitions. One site per tour lets the booking ID identify its visit. Confirming a stay never creates a visit. Reviews require a completed booking.

A failed downstream write leaves a task in the booking or review. Both workers retry pending tasks at startup and about every 15 seconds. A Neo4j uniqueness constraint protects the visit ID. The same InfluxDB measurement, tag set and timestamp identify a retry. Redis ZADD GT uses an absolute count for monotonically increasing completed tours. Manual deletions would require a recount. A failed profile projection is also retried. This is eventual consistency across stores. There is no global transaction. A client that retries the original create request can generate another booking.

## Query paths and indexes

- MongoDB uses the compound index on visitor ascending and created descending for the booking history. A unique booking index limits reviews to one per booking. Visitor lookups use the built-in unique _id index because display names can repeat. Each index costs memory and adds write work.
- Neo4j uniqueness constraints support label and ID lookups. Shared interests, thematic matches and unseen destinations drive recommendations on the site detail page. NEAR in the seed represents curated same-city neighbors, not geodesic distance.
- InfluxDB groups visits by site and UTC day. MongoDB stores PCBS survey percentages in official_statistics. Official figures are displayed separately. The sample generator uses guide satisfaction as weights for simulated scores, never as visit counts. The application combines daily counts into months, seasons, weekdays and dates. The global lead-time mean weights daily means by count. Guide and site ratings use tour reviews. A distinct ref tag makes retries simple but increases series cardinality. At scale, bound retention and downsample older windows.
- Redis stores normalized 384-dimensional FLOAT32 embeddings. FLAT compares every candidate by cosine distance, which is practical for twenty descriptions. HNSW would trade extra memory and approximate results for speed on a larger catalog. A similarity score is not a probability. The encoder averages token vectors with padding masked out.

## Availability and scaling

MongoDB uses three voting data-bearing members and majority writes. Under a partition a minority cannot acknowledge majority writes. The application favors consistent booking updates and may pause during election. Majority acknowledgement alone does not provide serializable cross-database transactions. During normal operation the extra acknowledgements add latency. These are the partition and normal-operation trade-offs in CAP and PACELC.

NGINX distributes requests between two Node workers. Each can read shared state. The single gateway, Redis, Neo4j, InfluxDB and encoder remain failure points. Redis also handles sessions, so its loss affects more than cache speed. All containers share a single host and failure domain. A deployment across hosts would separate voting members, replicate the other stores and protect the gateway. Possible next steps include sharding booking history by visitor, partitioning time-series retention by time and caching precomputed recommendations for high-degree graph nodes. The database monitor scans small datasets and should use pagination or change streams at larger scale.
