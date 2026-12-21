import { point, influx } from './connect.mjs'
// 1. Choose a year or use all years.
// 2. Read visits per site and day. Add totals for months and weekdays.
// 3. Get tour ratings and return the report.
export async function analytics(year) {
  // Start at January 1 and stop before the next year.
  const where = year
    ? " WHERE time >= '" +
      year +
      "-01-01' AND time < '" +
      (+year + 1) +
      "-01-01'"
    : ''
  // SUM counts visits. MEAN gives the average time from booking to visit.
  const rows = await influx(
    'SELECT SUM(count) AS total, MEAN(leadDays) AS lead FROM visits' +
      where +
      // Group by site and day. Skip days with no points.
      ' GROUP BY site,time(1d) fill(none)',
  )
  const counts = {},
    months = {},
    week = {},
    days = {}
  let sum = 0,
    n = 0
  // Add the same visit count to four groups for four different views.
  for (const r of rows) {
    for (const [obj, key] of [
      [counts, r.site],
      [months, r.time.slice(0, 7)],
      [week, new Date(r.time).getUTCDay()],
      [days, r.time.slice(0, 10)],
    ])
      obj[key] = (obj[key] || 0) + r.total
    // Give each visit equal weight, even when some days have more visits.
    sum += r.total * r.lead
    n += r.total
  }
  // Turn each group into a list with the biggest total first.
  const sorted = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])
  // Only tours have a guide. Leave house scores out of these averages.
  const tourFilter = where + (where ? ' AND' : ' WHERE') + " guide != ''"
  // Get one average for each site and guide pair.
  const ratings = await influx(
    'SELECT MEAN(score) AS avg FROM ratings' +
      tourFilter +
      ' GROUP BY site,guide',
  )
  // Combine all tour scores for each site.
  const siteRatings = await influx(
    'SELECT MEAN(score) AS avg, COUNT(score) AS votes FROM ratings' + tourFilter + ' GROUP BY site',
  )
  // Combine scores for each guide across sites.
  const guideRatings = await influx(
    'SELECT MEAN(score) AS avg, COUNT(score) AS votes FROM ratings' + tourFilter + ' GROUP BY guide',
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
// 1. Check the two dates.
// 2. Ask InfluxDB for visits in that period.
// 3. Return site IDs and totals with the busiest site first.
export async function visitsBetween(from, to) {
  // Check the date format and reject impossible dates like February 30.
  const valid = (d) =>
    /^20\d\d-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d
  if (!valid(from) || !valid(to) || from > to) return null
  // Include the entire last UTC day, even for sub-second timestamps.
  // Stop just before midnight on the next day. One day is 86400000 milliseconds.
  const end = new Date(Date.parse(to) + 86400000).toISOString()
  // Add all visit counts per site between these two times. Sites with no visits have no row.
  const rows = await influx(
    `SELECT SUM(count) AS total FROM visits WHERE time >= '${from}T00:00:00Z' AND time < '${end}' GROUP BY site`,
  )
  return rows.map((r) => [r.site, r.total]).sort((a, b) => b[1] - a[1])
}

// 1. Use the selected site ID.
// 2. Read its total visits across all dates for the detail page.
export async function siteVisits(site) {
  // SUM adds the count field only for points with this site tag.
  return influx(
    "SELECT sum(count) AS visits FROM visits WHERE site='" + site + "'",
  )
}
// 1. Take the booking ID, site and service type.
// 2. Record one booking at the time it was made.
export async function event(b) {
  // Write to bookings. A request is not a visit yet.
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
// 1. Choose the guide for a tour or the house for a stay.
// 2. Write the score and the review time.
export async function rating(b) {
  // Use the booking ID as a tag so different reviews stay separate.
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
// 1. Use the time when the tour ended.
// 2. Save one visit and the number of days since booking.
export async function stats(b) {
  // Use the same tags and time on a retry so it updates the same point.
  await point(
    'visits,site=' +
      b.site +
      ',ref=' +
      b._id +
      ' count=1i,leadDays=' +
      // Divide milliseconds by the length of a day to get days.
      ((b.completed - b.created) / 86400000).toFixed(8) +
      ' ' +
      b.completed,
  )
}
