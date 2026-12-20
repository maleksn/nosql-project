# Database commands for the Palestine Heritage Tourism Platform

Run Docker commands in PowerShell from the directory containing compose.yaml. Run each database's own commands inside its shell. Exit that shell before switching to another database.

## 1. MongoDB 7

### 1.1 Start the services and connect

```powershell
docker compose up -d --build --wait
docker compose ps
docker compose exec mongo mongosh heritage
```

If the stack is running, skip the build. The last command opens the MongoDB shell inside the mongo container and selects the heritage database. No local MongoDB installation is required.

The mongo service uses the mongo:7.0 image. The mongo-data volume persists /data/db. The app connects over the Compose network to mongodb://mongo:27017. In db/connect.mjs, mongo.db('heritage') selects the database. The first collection creation materializes it. MongoDB uses replica set heritageRS with majority writes. The driver connects to mongo, mongo2 and mongo3. For a shell after an election, use the connection string in section 5. The server calls ready(), init() and sync() in that order.

### 1.2 Inspect the running application without changing data

Run these lines in mongosh. The shell prompt should say heritage.

```javascript
db.getName()
db.getCollectionNames().sort()
for (const c of db.getCollectionNames().sort()) { print(c, db.getCollection(c).countDocuments({})) }
db.visitors.findOne({_id:"V1"})
db.tours.findOne({_id:"T1"})
db.sites.findOne({_id:"S1"})
db.guides.findOne({_id:"G1"})
db.guesthouses.findOne({_id:"H1"})
db.cities.findOne()
db.bookings.findOne({_id:"sample0"})
db.reviews.findOne({booking:"sample0"})
db.migrations.findOne({_id:"v1"})
db.bookings.find({visitor:"V1"}).sort({created:-1}).limit(3).toArray()
db.bookings.getIndexes()
db.reviews.getIndexes()
db.visitors.getIndexes()
db.bookings.find({visitor:"V1"}).sort({created:-1}).explain("executionStats").queryPlanner.winningPlan
```

| Collection | Fields and purpose |
| --- | --- |
| visitors | _id, name, languages and interests. The last two are arrays. |
| cities | _id and name. The current seed uses the city name as the ID. |
| sites | _id, name, city and description. The city value matches a city ID. |
| guides | _id, name, description, languages, services and photos. Each photo embeds file and alt text. |
| guesthouses | _id, name, city, description, price, services and photos. |
| tours | _id, site, guide and price. A tour references a site and a guide by ID. |
| bookings | _id, visitor, site, kind, created, status and pending. New bookings include date. Completed ones include completed. |
| reviews | _id, booking, visitor, site, rating and comment. New reviews also have kind, created and pending. |
| migrations | _id identifies the seed version. applied records when it finished. |

Application timestamps in created and completed are milliseconds since the Unix epoch. The requested date is a calendar string. The application stores arrays and photo metadata inside profiles, and refers to shared records by ID. Bookings include a service ID for a tour or guesthouse. The sample catalog offers one of each per site. Visitor profiles use a display name, interests and a single preferred language stored in the languages array.

### 1.3 Recreate the structure in a separate practice database

The next commands use a separate database handle called lab. The current db still points to heritage. The application monitor reads heritage only. Keep the same mongosh session through the cleanup step.

```javascript
var lab = db.getSiblingDB("heritage_practice")
var names = ["visitors","sites","guides","guesthouses","cities","tours","bookings","reviews","migrations"]
for (const c of names) { if (!lab.getCollectionNames().includes(c)) lab.createCollection(c) }
lab.bookings.createIndex({visitor:1,created:-1})
lab.reviews.createIndex({booking:1},{unique:true})
lab.getCollectionNames().sort()
```

This mirrors the MongoDB part of db/init.mjs. MongoDB creates a unique _id index for each collection. The compound index supports filtering by visitor and reading the newest bookings first. The unique index allows at most one review per booking. The application checks that the booking is completed.

### 1.4 Seed example records

The real initializer checks migrations for v1 after setting up collections and indexes. If v1 exists, it skips seeding. Otherwise it uses updateOne with upsert and $setOnInsert. A missing ID creates a document. An existing ID keeps its values. The application records v1 after the initial seed. The v2 migration adds sites, themes and seasonal visits. The v3 migration adds reviews, French language coverage, rooms and tour duration. Version v4 expands the catalog to 20 sites and links each to a local photograph. Version v5 adds site-specific highlights. Version v6 removes legacy credentials and their index. These English practice values illustrate the same structure.

```javascript
lab.visitors.updateOne({_id:"V1"},{$setOnInsert:{name:"Malek",languages:["ar"],interests:["Heritage"]}},{upsert:true})
lab.cities.updateOne({_id:"Jericho"},{$setOnInsert:{name:"Jericho"}},{upsert:true})
lab.sites.updateOne({_id:"S1"},{$setOnInsert:{name:"Hisham's Palace",city:"Jericho",description:"Historic palace"}},{upsert:true})
lab.guides.updateOne({_id:"G1"},{$setOnInsert:{name:"Layan",description:"Local guide",languages:["ar","en"],services:["Walking tour"],photos:[{file:"G1.jpg",alt:"Layan"}]}},{upsert:true})
lab.guesthouses.updateOne({_id:"H1"},{$setOnInsert:{name:"Palm House",city:"Jericho",price:140,description:"Family stay",services:["Breakfast"],photos:[{file:"H1.jpg",alt:"Palm House"}]}},{upsert:true})
lab.tours.updateOne({_id:"T1"},{$setOnInsert:{site:"S1",guide:"G1",price:40}},{upsert:true})
lab.tours.findOne({_id:"T1"})
```

### 1.5 Practice CRUD with one booking and one review

Run one line at a time. The generated ID isolates this exercise from earlier runs. The practice database has no background worker. The $pull commands simulate the worker acknowledging successful updates. No other database receives these practice writes.

```javascript
var bid = "demo-" + new ObjectId().toHexString()
lab.bookings.insertOne({_id:bid,visitor:"V1",site:"S1",kind:"tour",date:"2026-12-15",created:Date.now(),status:"requested",pending:["event"]})
lab.bookings.findOne({_id:bid})
lab.bookings.updateOne({_id:bid},{$pull:{pending:"event"}})
lab.bookings.updateOne({_id:bid,visitor:"V1",status:"requested"},{$set:{status:"confirmed"}})
lab.bookings.updateOne({_id:bid,visitor:"V1",status:"requested"},{$set:{status:"confirmed"}})
lab.bookings.findOne({_id:bid},{status:1,pending:1})
lab.bookings.updateOne({_id:bid,visitor:"V1",status:"confirmed"},{$set:{status:"completed",completed:Date.now()},$addToSet:{pending:{$each:["visit","stats","popularity"]}}})
lab.bookings.findOne({_id:bid})
lab.reviews.insertOne({_id:bid,booking:bid,visitor:"V1",site:"S1",kind:"tour",created:Date.now(),rating:5,comment:"Excellent tour",pending:["rating"]})
lab.reviews.findOne({booking:bid})
```

The first confirmation matches one document. The second matches zero because the status is already confirmed. The completion update changes the status and queues pending tasks in one document write. The application removes each task with $pull after success. Cancellation changes the status to cancelled and retains the record.

Delete only this exercise's two documents. The example profiles and empty booking and review collections remain available for another run.

```javascript
lab.reviews.deleteOne({booking:bid,_id:bid})
lab.bookings.deleteOne({_id:bid})
lab.bookings.findOne({_id:bid})
```

Each delete should return deletedCount: 1. The final lookup should return null.

### 1.6 Run the project's complex query against heritage

```javascript
db.reviews.aggregate([
  {$lookup:{from:"bookings",localField:"booking",foreignField:"_id",as:"b"}},
  {$unwind:"$b"},
  {$match:{"b.status":"completed","b.kind":"tour"}},
  {$group:{_id:"$site",avg:{$avg:"$rating"},reviews:{$sum:1}}},
  {$sort:{avg:-1}}
]).toArray()
```

The pipeline joins reviews to bookings, expands each match, keeps completed tours, computes the average score and review count for each site, and sorts by average score. It counts reviews, not all visits. See db/lab.mjs for the driver version.

Exit mongosh with `exit`. To read a booking directly from PowerShell, use single quotes around the JavaScript so PowerShell preserves dollar signs.

```powershell
docker compose exec -T mongo mongosh heritage --quiet --eval 'db.bookings.find({visitor:"V1"}).sort({created:-1}).limit(1).toArray()'
```

## 2. Neo4j: nodes and relationships with Cypher

```powershell
docker compose exec graph cypher-shell
```

```cypher
SHOW CONSTRAINTS;
CREATE CONSTRAINT IF NOT EXISTS FOR (v:Visitor) REQUIRE v.id IS UNIQUE;
MATCH (s:Site {id:'S1'}) MERGE (v:Visitor {id:'V-demo'}) MERGE (v)-[r:VISITED {id:'visit-demo'}]->(s) RETURN v.id,r.id,s.name;
MATCH (v:Visitor)-[r:VISITED]->(s:Site) WHERE v.id IN ['V1','V-demo'] RETURN v.id,r.id,s.name;
MATCH (:Visitor {id:'V-demo'})-[r:VISITED]->() SET r.days=2 RETURN r.days;
MATCH (v:Visitor {id:'V-demo'})-[r:VISITED {id:'visit-demo'}]->() DELETE r,v;
MATCH (v:Visitor {id:'V1'})-[:INTERESTED_IN]->(:Interest)<-[:INTERESTED_IN]-(other:Visitor)-[:VISITED]->(s:Site) WHERE other<>v AND NOT (v)-[:VISITED]->(s) RETURN s.name,count(DISTINCT other) AS peers ORDER BY peers DESC;
:exit
```

MATCH finds the site. MERGE reuses or creates the specified pattern. VISITED points from visitor to site. The final query recommends sites visited by people with shared interests and excludes sites the current visitor has already visited.

## 3. InfluxDB 1.8: measurements and timestamps

```powershell
docker compose exec influx influx
```

```sql
CREATE DATABASE heritage
USE heritage
SHOW MEASUREMENTS
INSERT practice,ref=demo score=4i 1735689600000000000
SELECT * FROM practice WHERE ref='demo'
INSERT practice,ref=demo score=5i 1735689600000000000
SELECT * FROM practice WHERE ref='demo'
DELETE FROM practice WHERE ref='demo'
SELECT SUM(count) AS visits, MEAN(leadDays) AS avgDays FROM visits GROUP BY site,time(1d) fill(none) ORDER BY time DESC LIMIT 5
SELECT MEAN(score) FROM ratings GROUP BY guide
exit
```

Use the default nanosecond write precision in the shell. The first insert creates the measurement. The ref tag and timestamp identify the point within that measurement. Writing score at the same coordinates updates the field. The application explicitly writes in milliseconds. Daily grouping shows visit counts and average booking lead time per site.

## 4. Redis 8: expiring keys and ranked results

```powershell
docker compose exec redis redis-cli
```

```text
SET practice:session V1 EX 120
GET practice:session
TTL practice:session
SET practice:session V2 XX EX 120
DEL practice:session
GET site:S1
TTL site:S1
ZREVRANGE popular 0 4 WITHSCORES
ZADD practice:interest 1 S1 2 S2
ZUNION 2 popular practice:interest WEIGHTS 2 1 AGGREGATE SUM WITHSCORES
DEL practice:interest
exit
```

SET creates a key. XX requires an existing key. EX sets the lifetime in seconds. TTL returns -2 for a missing key. The popular sorted set ranks sites by completed visits. ZUNION adds twice the visit count to the practice interest score and returns results in ascending order.

## 5. Bonus demonstrations

### Replica set and NGINX

Run these read-only checks in PowerShell. The setup service runs rs.initiate only on a new replica set. See compose.yaml for the exact member configuration.

```powershell
docker compose exec -T mongo mongosh --quiet --eval 'rs.status().members.map(m=>[m.name,m.stateStr,m.health])'
1..6 | ForEach-Object { (Invoke-RestMethod http://localhost:3080/health).instance }
docker compose exec mongo mongosh 'mongodb://mongo:27017,mongo2:27017,mongo3:27017/heritage?replicaSet=heritageRS'
```

In mongosh:

```javascript
db.hello().primary
db.migrations.find().sort({_id:1})
db.visitors.find({}, {name:1,interests:1,languages:1}).limit(3)
db.bookings.find({status:"completed"},{visitor:1,service:1,site:1,pending:1}).limit(3)
exit
```

### Semantic search and Redis vector index

```powershell
docker compose exec redis redis-cli
```

```text
FT._LIST
FT.INFO places
HLEN vec:S1
HSTRLEN vec:S1 embedding
exit
```

The application builds the index once using this definition. Do not recreate it on a running instance.

```text
FT.CREATE places ON HASH PREFIX 1 vec: SCHEMA embedding VECTOR FLAT 6 TYPE FLOAT32 DIM 384 DISTANCE_METRIC COSINE
```

The encoder generates a 1,536-byte query vector. The driver binds the binary value to $v. Use the HTTP API to run a real query from PowerShell.

```powershell
Invoke-RestMethod 'http://localhost:3080/api/search?q=old%20churches' | ConvertTo-Json
Invoke-RestMethod 'http://localhost:3080/api/analytics?year=2025' | ConvertTo-Json -Depth 6
(Invoke-RestMethod 'http://localhost:3080/api/scheme').databases | Select-Object name,subtitle
```

The search requests four nearest descriptions. The application reports 1 minus cosine distance. Redis also stores expiring sessions and cached listings. Both workers share the monitor:log list.

### City filter

Select a city on the visitor page. Look for LOCATED_IN in the monitor log. Neo4j returns site IDs for that city. The browser combines them with the current search, guide language and sort order. NEAR is used separately for related sites on a detail page.

```powershell
$city = (Invoke-RestMethod http://localhost:3080/api/home).sites[0].city
Invoke-RestMethod ("http://localhost:3080/api/sites-by-city?city=" + [uri]::EscapeDataString($city))
```

### Visitor recommendations

Open any site to view recommendations based on shared interests. The first Cypher query lists completed visits for the demo visitor. The next queries inspect site themes and guide coverage.

```powershell
docker compose exec graph cypher-shell
```

```cypher
MATCH (:Visitor {id:'V1'})-[:VISITED]->(s:Site) RETURN DISTINCT s.id,s.name;
MATCH (s:Site)-[:HAS_THEME]->(i:Interest) RETURN s.name,i.id;
MATCH (g:Guide)-[:COVERS]->(s:Site {id:'S1'}) RETURN g.id,s.name;
:exit
```
