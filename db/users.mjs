import { db, redis } from './connect.mjs'
import { profileGraph } from './neo4j.mjs'
import { interests } from './discovery.mjs'
import { randomUUID } from 'node:crypto'
const users = db.collection('visitors')
// Stop if a profile rule fails.
function check(ok) {
  if (!ok) throw Error('Invalid profile')
}
// 1. Check the name, interests and one language.
// 2. Remove extra spaces and repeated values.
function fields(body) {
  const { name, languages, interests: tags } = body
  check(typeof name === 'string' && name.trim() && name.length <= 45)
  check(
    Array.isArray(tags) &&
      tags.length &&
      tags.every((x) => interests.includes(x)),
  )
  check(
    Array.isArray(languages) &&
      languages.length === 1 &&
      languages.every((x) => ['ar', 'en', 'fr'].includes(x)),
  )
  return {
    name: name.trim(),
    languages: [...new Set(languages)],
    interests: [...new Set(tags)],
  }
}
// 1. Read the session ID from the cookie.
// 2. Look up the visitor in Redis. Use V1 if there is no active session.
export async function current(req) {
  const token = req.headers.cookie?.match(
    /(?:^|; *)sid=([a-f0-9-]{36})(?:;|$)/,
  )?.[1]
  const key = token ? 'session:' + token : null
  // GET returns the visitor ID while the key is active.
  const id = key ? await redis.get(key) : null
  return { key, id: id || 'V1' }
}
// 1. Find the visitor by ID.
// 2. Return only the ID, name, interests and languages.
export async function profile(id) {
  return users.findOne(
    { _id: id },
    // A value of 1 means we want this field.
    { projection: { name: 1, interests: 1, languages: 1 } },
  )
}
// 1. Check if the visitor wants to leave, edit or create a profile.
// 2. Save changes in MongoDB and try to update Neo4j.
// 3. For a new profile, start a Redis session and send a cookie.
export async function update(body, session, res) {
  if (body.mode === 'end') {
    // Delete the Redis session and clear the cookie.
    if (session.key) await redis.del(session.key)
    res.setHeader(
      'Set-Cookie',
      'sid=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict',
    )
    return { ok: true }
  }
  if (body.mode === 'edit') {
    const id = session.id
    check(id !== 'V1' && body.visitor === id)
    const details = fields(body)
    // Change the profile and mark it for a Neo4j update.
    await users.updateOne(
      { _id: id },
      { $set: { ...details, syncProfile: true } },
    )
    await flushProfiles()
    return { ok: true }
  }
  check(body.mode === 'create' && session.id === 'V1')
  const id = randomUUID()
  // Insert a visitor with a new ID and a job for Neo4j.
  await users.insertOne({ _id: id, ...fields(body), syncProfile: true })
  await flushProfiles()
  const token = randomUUID()
  // Save the visitor ID under a random key for 1800 seconds (30 minutes).
  await redis.set('session:' + token, id, { EX: 1800 })
  // Remove the previous session if it exists.
  if (session.key) await redis.del(session.key)
  res.setHeader(
    'Set-Cookie',
    'sid=' + token + '; Path=/; Max-Age=1800; HttpOnly; SameSite=Strict',
  )
  return { ok: true }
}
// 1. Look for profiles that need a graph update.
// 2. Send the interests to Neo4j.
// 3. Clear the flag only if the interests still match.
export async function flushProfiles() {
  // Read only visitors with syncProfile set to true.
  for (const u of await users.find({ syncProfile: true }).toArray()) {
    try {
      // Replace the visitor's interest links.
      await profileGraph(u._id, u.interests)
      // $unset removes the flag. Keep it if the interests changed again.
      await users.updateOne(
        { _id: u._id, interests: u.interests },
        { $unset: { syncProfile: 1 } },
      )
    } catch (e) {
      console.error(e.message)
    }
  }
}
