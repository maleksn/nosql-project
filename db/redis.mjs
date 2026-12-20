import { redis, record, cache, db } from "./connect.mjs";
// Convert text into vectors
// 1. Send a list of texts to the local model.
// 2. Check that each reply has 384 numbers and pack them for Redis.
async function encode(texts) {
  const response = await fetch("http://encoder:8090/", {
    method: "POST",
    body: JSON.stringify(texts),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error("Encoder unavailable");
  return (await response.json()).map((a) => {
    if (a.length !== 384) throw Error("Unexpected embedding dimension");
    // Use 32-bit numbers to match the search index.
    return Buffer.from(new Float32Array(a).buffer);
  });
}
// Index sites and initialize popularity
// 1. Read all sites and prepare the Redis search index.
// 2. Store each description as a list of numbers called a vector.
// 3. Set the visit score for each site.
export async function indexSites() {
  // Read sites in ID order to keep each vector with the correct site.
  const all = await db.collection("sites").find().sort({ _id: 1 }).toArray();
  // FT._LIST checks if the places index already exists.
  if (!(await redis.sendCommand(["FT._LIST"])).includes("places")) {
    // FT.CREATE builds a search index for hashes with keys that start with vec:.
    await redis.sendCommand([
      "FT.CREATE",
      "places",
      "ON",
      "HASH",
      "PREFIX",
      "1",
      "vec:",
      "SCHEMA",
      "embedding",
      "VECTOR",
      // FLAT checks all vectors. COSINE compares their directions to find similar text.
      "FLAT",
      "6",
      "TYPE",
      "FLOAT32",
      "DIM",
      "384",
      "DISTANCE_METRIC",
      "COSINE",
    ]);
  }
  // Use the description only. Site names and prices are not part of this search.
  const vectors = await encode(all.map((s) => s.description));
  for (const [i, s] of all.entries()) {
    // HSET stores the vector in the embedding field of this site's hash.
    await redis.sendCommand(["HSET", "vec:" + s._id, "embedding", vectors[i]]);
    // ZADD sets the site's score in the sorted set called popular.
    await redis.zAdd("popular", {
      // Count only completed tours in MongoDB. Skip stays and cancelled bookings.
      score: await db
        .collection("bookings")
        .countDocuments({ site: s._id, kind: "tour", status: "completed" }),
      value: s._id,
    });
  }
}
// Find sites by semantic similarity
// 1. Turn the search text into a vector.
// 2. Ask Redis for the four closest site descriptions.
// 3. Return the site IDs and similarity scores.
export async function semantic(q) {
  const [vec] = await encode([q]);
  // KNN 4 means find the four nearest vectors.
  const query = "*=>[KNN 4 @embedding $v AS distance]";
  // FT.SEARCH uses the vector as parameter v. A smaller distance is a closer match.
  const result = await redis.sendCommand([
    "FT.SEARCH",
    "places",
    query,
    "PARAMS",
    "2",
    "v",
    vec,
    "SORTBY",
    "distance",
    "RETURN",
    "1",
    "distance",
    "DIALECT",
    "2",
  ]);
  // Show a short copy of the query instead of printing 384 numbers.
  record(
    "Redis",
    'FT.SEARCH places "' +
      query +
      '" PARAMS 2 v <384 floats> SORTBY distance RETURN 1 distance DIALECT 2',
  );
  const out = [];
  for (let i = 1; i < result.length; i += 2)
    out.push({
      // Remove vec: from the key to get the site ID.
      id: result[i].slice(4),
      // Change distance to similarity. A higher score means a closer match.
      similarity: 1 - Number(result[i + 1][1]),
    });
  return out;
}
// Update site popularity after tour completion
// 1. Count finished tours for this site in MongoDB.
// 2. Update the Redis score and clear the old list if it exists.
export async function popularity(b) {
  // Count again instead of adding one. A retry must not count a tour twice.
  const score = await db
    .collection("bookings")
    .countDocuments({ site: b.site, kind: "tour", status: "completed" });
  // GT adds a new site or raises its score. An older count cannot lower it.
  await cache("ZADD", "popular", "GT", String(score), b.site);
  // DEL removes the old list key. It keeps the popular sorted set.
  await cache("DEL", "popular:sites");
}
// Retrieve sites ranked by popularity
// 1. Read sites from the highest score to the lowest.
// 2. Turn each pair into a site ID and a number for the page.
export async function rankedSites() {
  // ZREVRANGE reads all positions from 0 to -1. WITHSCORES includes the visit counts.
  const result = await redis.sendCommand([
    "ZREVRANGE",
    "popular",
    "0",
    "-1",
    "WITHSCORES",
  ]);

  // Log this read without sending it a second time.
  record("Redis", "ZREVRANGE popular 0 -1 WITHSCORES");

  const sites = [];

  // Redis returns an ID, then a score. Move two steps for each site.
  for (let i = 0; i < result.length; i += 2) {
    sites.push([result[i], Number(result[i + 1])]);
  }

  return sites;
}
