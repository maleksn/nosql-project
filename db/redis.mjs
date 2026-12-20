import { redis, record, cache, db } from "./connect.mjs";
// Convert text into vectors
async function encode(texts) {
  const response = await fetch("http://encoder:8090/", {
    method: "POST",
    body: JSON.stringify(texts),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error("Encoder unavailable");
  return (await response.json()).map((a) => {
    if (a.length !== 384) throw Error("Unexpected embedding dimension");
    return Buffer.from(new Float32Array(a).buffer);
  });
}
// Index sites and initialize popularity
export async function indexSites() {
  const all = await db.collection("sites").find().sort({ _id: 1 }).toArray();
  if (!(await redis.sendCommand(["FT._LIST"])).includes("places")) {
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
  const vectors = await encode(all.map((s) => s.description));
  for (const [i, s] of all.entries()) {
    await redis.sendCommand(["HSET", "vec:" + s._id, "embedding", vectors[i]]);
    await redis.zAdd("popular", {
      score: await db
        .collection("bookings")
        .countDocuments({ site: s._id, kind: "tour", status: "completed" }),
      value: s._id,
    });
  }
}
// Find sites by semantic similarity
export async function semantic(q) {
  const [vec] = await encode([q]);
  const query = "*=>[KNN 4 @embedding $v AS distance]";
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
  record(
    "Redis",
    'FT.SEARCH places "' +
      query +
      '" PARAMS 2 v <384 floats> SORTBY distance RETURN 1 distance DIALECT 2',
  );
  const out = [];
  for (let i = 1; i < result.length; i += 2)
    out.push({
      id: result[i].slice(4),
      similarity: 1 - Number(result[i + 1][1]),
    });
  return out;
}
// Update site popularity after tour completion
export async function popularity(b) {
  const score = await db
    .collection("bookings")
    .countDocuments({ site: b.site, kind: "tour", status: "completed" });
  await cache("ZADD", "popular", "GT", String(score), b.site);
  await cache("DEL", "popular:sites");
}
// Retrieve sites ranked by popularity
export async function rankedSites() {
  const result = await redis.sendCommand([
    "ZREVRANGE",
    "popular",
    "0",
    "-1",
    "WITHSCORES",
  ]);

  record("Redis", "ZREVRANGE popular 0 -1 WITHSCORES");

  const sites = [];

  for (let i = 0; i < result.length; i += 2) {
    sites.push([result[i], Number(result[i + 1])]);
  }

  return sites;
}
