import { point, influx } from './connect.mjs'
export async function analytics(year) {
  const where = year
    ? " WHERE time >= '" +
      year +
      "-01-01' AND time < '" +
      (+year + 1) +
      "-01-01'"
    : ''
  const rows = await influx(
    'SELECT SUM(count) AS total, MEAN(leadDays) AS lead FROM visits' +
      where +
      ' GROUP BY site,time(1d) fill(none)',
  )
  const counts = {},
    months = {},
    week = {},
    days = {}
  let sum = 0,
    n = 0
  for (const r of rows) {
    for (const [obj, key] of [
      [counts, r.site],
      [months, r.time.slice(0, 7)],
      [week, new Date(r.time).getUTCDay()],
      [days, r.time.slice(0, 10)],
    ])
      obj[key] = (obj[key] || 0) + r.total
    sum += r.total * r.lead
    n += r.total
  }
  const sorted = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])
  const tourFilter = where + (where ? ' AND' : ' WHERE') + " guide != ''"
  const ratings = await influx(
    'SELECT MEAN(score) AS avg FROM ratings' +
      tourFilter +
      ' GROUP BY site,guide',
  )
  const siteRatings = await influx(
    'SELECT MEAN(score) AS avg FROM ratings' + tourFilter + ' GROUP BY site',
  )
  const guideRatings = await influx(
    'SELECT MEAN(score) AS avg FROM ratings' + tourFilter + ' GROUP BY guide',
  )
  return {
    counts: sorted(counts),
    months: sorted(months),
    week: sorted(week),
    days: sorted(days).slice(0, 5),
    lead: n ? sum / n : 0,
    total: n,
    ratings,
    siteRatings,
    guideRatings,
  }
}
export async function visitsBetween(from, to) {
  const valid = (d) =>
    /^20\d\d-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d
  if (!valid(from) || !valid(to) || from > to) return null
  // Include the entire last UTC day, even for sub-second timestamps.
  const end = new Date(Date.parse(to) + 86400000).toISOString()
  const rows = await influx(
    `SELECT SUM(count) AS total FROM visits WHERE time >= '${from}T00:00:00Z' AND time < '${end}' GROUP BY site`,
  )
  return rows.map((r) => [r.site, r.total]).sort((a, b) => b[1] - a[1])
}

export async function siteVisits(site) {
  return influx(
    "SELECT sum(count) AS visits FROM visits WHERE site='" + site + "'",
  )
}
export async function event(b) {
  await point(
    'bookings,site=' +
      b.site +
      ',ref=' +
      b._id +
      ',kind=' +
      b.kind +
      ' count=1i ' +
      b.created,
  )
}
export async function rating(b) {
  await point(
    'ratings,site=' +
      b.site +
      ',ref=' +
      b.booking +
      (b.kind === 'tour'
        ? ',guide=G' + b.site.slice(1)
        : ',house=H' + b.site.slice(1)) +
      ' score=' +
      b.rating +
      'i ' +
      b.created,
  )
}
export async function stats(b) {
  await point(
    'visits,site=' +
      b.site +
      ',ref=' +
      b._id +
      ' count=1i,leadDays=' +
      ((b.completed - b.created) / 86400000).toFixed(8) +
      ' ' +
      b.completed,
  )
}
