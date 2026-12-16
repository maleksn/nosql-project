import { db, redis } from './connect.mjs'
import { profileGraph } from './neo4j.mjs'
import { interests } from './discovery.mjs'
import { randomUUID } from 'node:crypto'
const users = db.collection('visitors')
function check(ok) {
  if (!ok) throw Error('Invalid profile')
}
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
export async function current(req) {
  const token = req.headers.cookie?.match(
    /(?:^|; *)sid=([a-f0-9-]{36})(?:;|$)/,
  )?.[1]
  const key = token ? 'session:' + token : null
  const id = key ? await redis.get(key) : null
  return { key, id: id || 'V1' }
}
export async function profile(id) {
  return users.findOne(
    { _id: id },
    { projection: { name: 1, interests: 1, languages: 1 } },
  )
}
export async function update(body, session, res) {
  if (body.mode === 'end') {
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
    await users.updateOne(
      { _id: id },
      { $set: { ...details, syncProfile: true } },
    )
    await flushProfiles()
    return { ok: true }
  }
  check(body.mode === 'create' && session.id === 'V1')
  const id = randomUUID()
  await users.insertOne({ _id: id, ...fields(body), syncProfile: true })
  await flushProfiles()
  const token = randomUUID()
  await redis.set('session:' + token, id, { EX: 1800 })
  if (session.key) await redis.del(session.key)
  res.setHeader(
    'Set-Cookie',
    'sid=' + token + '; Path=/; Max-Age=1800; HttpOnly; SameSite=Strict',
  )
  return { ok: true }
}
export async function flushProfiles() {
  for (const u of await users.find({ syncProfile: true }).toArray()) {
    try {
      await profileGraph(u._id, u.interests)
      await users.updateOne(
        { _id: u._id, interests: u.interests },
        { $unset: { syncProfile: 1 } },
      )
    } catch (e) {
      console.error(e.message)
    }
  }
}
