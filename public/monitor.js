// Find a monitor element by ID.
const el = (id) => document.getElementById(id)
// Show special characters as text so a command cannot change the page.
const esc = (v) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
const names = ['MongoDB', 'Neo4j', 'InfluxDB', 'Redis']
let before = {},
  last = '',
  op = '',
  stamps = {}
// Make a text copy for comparison. Ignore the time left on Redis keys.
const snapshot = (v) =>
  JSON.stringify(v, (k, x) => (k === 'ttl' ? undefined : x))
// Build a key to find the same record after the next refresh.
const identity = (c, v) =>
  c + ':' + (v._id || v.key || v.ref || JSON.stringify(v))

let paused = false,
  entries = [],
  page = 0
const rowsByDb = []
const zoom = el('zoom')
// Close the large view.
el('dismiss').onclick = () => zoom.close()
// 1. Pause or restart updates.
// 2. Change the button so the user can see the current state.
function pause(value) {
  paused = value
  el('ops').inert = value
  el('pause').textContent = paused ? 'استئناف العرض' : 'تجميد العرض'
  el('pause').setAttribute('aria-pressed', String(paused))
  el('live').textContent = paused ? 'العرض مجمّد' : 'جارٍ التحديث'
  if (!value) {
    page = 0
    showLog()
  }
}
// Switch between live and paused updates.
el('pause').onclick = () => pause(!paused)
// 1. Find the current page and the last page.
// 2. Set up the back and next buttons.
function pager(target, current, count, go) {
  const pages = Math.max(1, Math.ceil(count / 5))
  target.innerHTML =
    '<button ' +
    (current === 0 ? 'disabled' : '') +
    '>السابق</button><bdi>' +
    (current + 1) +
    ' / ' +
    pages +
    '</bdi><button ' +
    (current + 1 >= pages ? 'disabled' : '') +
    '>التالي</button>'
  // Go back one page.
  target.firstElementChild.onclick = () => go(current - 1)
  // Go forward one page.
  target.lastElementChild.onclick = () => go(current + 1)
}
// Make the Read or Write label for this command.
function label(l) {
  return `<span class="kind ${l.operation}">${l.operation}</span><strong>${esc(l.base)}</strong><span>${l.time.slice(11, 19)} UTC · ${esc(l.instance || 'lab')}</span>`
}
// Format the command text for the monitor.
function command(l) {
  return `<button class="command"><span class="meta">${label(l)}<span class="expand" aria-label="تكبير">⤢</span></span><code>${esc(l.command)}</code></button>`
}
// 1. Get the full command.
// 2. Open it in a larger view so long queries are easy to read.
function focusCommand(l) {
  el('zoomTitle').textContent = l.base
  el('browse').replaceChildren()
  el('snapshot').innerHTML =
    `<div class="meta">${label(l)}</div><code>${esc(l.command)}</code>`
  zoom.showModal()
}
// Show one row with its data and change label.
function rowHtml({ c, v, change, stamp }) {
  return `<div class="row ${change ? 'flash' : ''}"><b>${esc(c)}</b> ${change || (Date.now() - stamp < 12000 ? 'CHANGED' : '')}<pre>${esc(JSON.stringify(v))}</pre></div>`
}
// 1. Get the saved rows for one database.
// 2. Show them in pages in a larger window.
function browse(i) {
  const rows = rowsByDb[i] || []
  el('zoomTitle').textContent = names[i] + ' · ' + rows.length
  // Pick the rows for this page and update the page buttons.
  function go(n) {
    el('snapshot').innerHTML = rows
      .slice(n * 5, n * 5 + 5)
      .map(rowHtml)
      .join('')
    pager(el('browse'), n, rows.length, go)
    zoom.scrollTop = 0
  }
  go(0)
  zoom.showModal()
}
// 1. Filter commands by database and type.
// 2. Show one page and let the user open a full command.
function showLog() {
  const filtered = entries.filter(
    (l) =>
      (!el('base').value || l.base === el('base').value) &&
      (!el('operation').value || l.operation === el('operation').value),
  )
  const visible = filtered.slice(page * 5, page * 5 + 5)
  el('log').innerHTML =
    visible.map(command).join('') || '<p dir="rtl">لا توجد أوامر مطابقة</p>'
  el('log')
    .querySelectorAll('button')
    .forEach((b, i) => (b.onclick = () => focusCommand(visible[i])))
  // Show the selected page of commands.
  pager(el('pages'), page, filtered.length, (n) => {
    pause(true)
    page = n
    showLog()
  })
}
for (const name of names) el('base').add(new Option(name, name))
// Start at the first page when a filter changes.
el('base').onchange = el('operation').onchange = () => {
  page = 0
  showLog()
}
el('grid').innerHTML = names
  .map(
    (n, i) =>
      `<article class="db d${i}"><div class="summary"><h2>${n}</h2><b class="health" id="health${i}">…</b><span id="change${i}"></span><button id="n${i}" disabled>…</button></div><div id="q${i}" class="recent"></div></article>`,
  )
  .join('')
let recent = {}
// 1. Pick recent commands for this database.
// 2. Show the selected number and mark new commands.
function showRecent(name, i, animate = false) {
  const cmd = el('q' + i)
  const lines = (recent[name] || []).slice(0, Number(el('limit').value))
  const signature = JSON.stringify(lines)
  if (cmd.dataset.last === signature) return
  cmd.dataset.last = signature
  cmd.innerHTML =
    lines
      .map(
        (l) =>
          `<button class="command"><span class="kind ${l.operation}">${l.operation}</span><code>${esc(l.command)}</code><time title="${esc(l.instance || 'lab')} · UTC">${l.time.slice(11, 19)}</time></button>`,
      )
      .join('') || '<p dir="rtl">بانتظار أوامر</p>'
  // Connect each button to the full command for that row.
  cmd.querySelectorAll('button').forEach((button, index) => {
    button.onclick = () => focusCommand(lines[index])
  })
  if (
    animate &&
    before[name] &&
    lines.length &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    cmd.firstElementChild.animate(
      [{ background: '#ffe58b' }, { background: 'transparent' }],
      1400,
    )
}
// Update all four lists when the user changes the row limit.
el('limit').onchange = () => names.forEach((name, i) => showRecent(name, i))
// 1. Compare this database with the last copy.
// 2. Mark new, changed and missing records.
// 3. Put recent changes first and show the record count.
function draw(name, i, data) {
  showRecent(name, i, true)
  // Only a successful read from this database earns a LIVE label.
  const badge = el('health' + i)
  badge.textContent = data.error ? 'FAILURE' : 'LIVE'
  badge.className = 'health ' + (data.error ? 'down' : 'up')
  if (data.error) {
    el('change' + i).textContent = ''
    el('n' + i).textContent = before[name] ? 'Last snapshot ↗' : 'No snapshot'
    return
  }
  const prev = before[name],
    curr = new Map(),
    rows = []
  for (const [c, items] of Object.entries(data))
    for (const v of items) {
      const k = identity(c, v),
        // Ignore a change in TTL alone. The value must change.
        value = snapshot(v)
      const change =
        prev && prev.get(k) !== value ? (prev.has(k) ? 'UPDATE' : 'NEW') : ''
      if (change) stamps[k] = Date.now()
      curr.set(k, value)
      rows.push({ k, c, v, change, stamp: stamps[k] || 0 })
    }
  if (prev)
    for (const [k, v] of prev)
      if (!curr.has(k))
        rows.push({
          k,
          c: k.split(':')[0],
          v: JSON.parse(v),
          change: 'REMOVED',
          stamp: Date.now(),
        })
  rows.sort((a, b) => b.stamp - a.stamp)

  rowsByDb[i] = rows
  const records = el('n' + i)
  records.disabled = !rows.length
  records.textContent = curr.size + ' records ↗'
  // Open the full list of records for this database.
  records.onclick = () => browse(i)
  const first = rows[0]
  const status = el('change' + i)
  status.textContent =
    first && Date.now() - first.stamp < 12000
      ? first.c + ' · ' + (first.change || 'CHANGED')
      : ''
  status.className = first?.change ? 'flash' : ''
  before[name] = curr
}
// 1. Track completed tours that still have a visit job in MongoDB.
// 2. Check the booking ID on the real Neo4j link after the job is gone.
// 3. Keep the last confirmed link on screen so it is easy to explain.
const tracked = new Map()
let verified = null
function showSync({ MongoDB: mongo, Neo4j: graph }) {
  const panel = el('sync')
  if (mongo.error) {
    panel.hidden = false
    panel.className = 'waiting'
    panel.textContent = 'تعذّر قراءة مهام المزامنة من MongoDB'
    return
  }
  const tours = mongo.bookings.filter((b) => b.kind === 'tour' && b.status === 'completed')
  const pending = tours.filter((b) => b.pending?.includes('visit'))
  for (const b of pending) tracked.set(b._id, b)
  // A green connection alone does not prove that a write worked.
  if (!graph.error && tracked.size) {
    const links = new Map(graph.relationships.filter((r) => r.rel === 'VISITED').map((r) => [r.id, r]))
    for (const b of tours) {
      if (!tracked.has(b._id) || b.pending?.includes('visit')) continue
      const link = links.get(b._id)
      if (link?.from !== 'Visitor ' + b.visitor || link.to !== 'Site ' + b.site) continue
      verified = b
      tracked.delete(b._id)
    }
  }
  const b = pending[0] || tracked.values().next().value || verified
  panel.hidden = !b || (!tracked.size && graph.error)
  if (panel.hidden) return
  const waiting = tracked.size > 0
  const label = pending.length
    ? 'بانتظار المزامنة · ' + pending.length + ' · إعادة المحاولة كل 15 ثانية'
    : waiting ? 'جارٍ التحقق من العلاقة' : 'تمّت المزامنة · آخر علاقة تحقّقنا منها'
  const proof = pending.length ? 'MongoDB · pending: ' + JSON.stringify(b.pending) : waiting
    ? 'Neo4j · VISITED ?' : 'Neo4j · VISITED ✓'
  panel.className = waiting ? 'waiting' : 'verified'
  const evidence = proof + ' · ' + b.visitor.slice(0, 8) + ' → ' + b.site + ' · #' + b._id.slice(0, 6)
  const html = esc(label) + ' &nbsp; | &nbsp; <bdi dir="ltr">' + esc(evidence) + '</bdi>'
  if (panel.innerHTML !== html) panel.innerHTML = html
  panel.title = b._id
}
// 1. Ask the server for the latest data from all four databases.
// 2. Update the lists, server roles and provider actions.
async function refresh() {
  try {
    if (paused) return
    // Read the monitor data and the recent command history together.
    const { state, log, byBase, instance, nodes } = await (
      await fetch('/api/monitor')
    ).json()
    if (paused) return
    // Logs live in Redis. Keep the last copy if Redis stops.
    if (byBase) recent = byBase
    el('historyNote').textContent = log
      ? 'آخر ٨٠ أمرًا عبر نسختَي التطبيق. قراءة المراقبة نفسها ما بتظهر هون.'
      : 'سجل الأوامر غير متاح حاليًا. المعروض آخر قراءة محفوظة.'
    showSync(state)
    names.forEach((n, i) => draw(n, i, state[n]))
    // Show provider actions only for bookings that can move to the next step.
    const waiting = (state.MongoDB.bookings || []).filter((b) =>
      ['requested', 'confirmed'].includes(b.status),
    )
    el('cluster').textContent =
      instance +
      '   /   ' +
      (nodes.map((n) => n.name.split(':')[0] + ' ' + n.state).join('   ·   ') || 'MongoDB status unavailable')
    const html = state.MongoDB.error ? 'تعذّر تحميل الحجوزات' : waiting
      .map(
        (b) =>
          `<button data-id="${esc(b._id)}" data-action="${b.status === 'requested' ? 'confirmed' : 'completed'}">${b.status === 'requested' ? 'تأكيد' : 'تسجيل الحضور وإتمام'} ${b.kind === 'tour' ? 'الجولة' : 'الإقامة'} · ${b.site} · ${b.date} · ${b._id.slice(0, 6)}${b.bundleId ? ' · جولة ومبيت #' + esc(b.bundleId.slice(0, 6)) : ''}</button>`,
      )
      .join('')
    if (op !== html || !op) {
      el('ops').innerHTML =
        '<strong>إجراءات مقدّم الخدمة</strong> ' +
        (html || ' · ما في حجوزات بانتظار الإجراء')
      op = html
    }
    if (log && last !== JSON.stringify(log)) {
      last = JSON.stringify(log)

      entries = log
      showLog()
    }
    el('live').textContent =
      '● آخر قراءة ' + new Date().toLocaleTimeString('ar')
  } catch {
    // A lost server connection gives no current database reading.
    if (!paused) document.querySelectorAll('.health').forEach((badge) => {
      badge.className = 'health'
      badge.textContent = '…'
    })
    if (!paused) el('live').textContent = 'تعذّرت القراءة، جارٍ إعادة المحاولة'
  } finally {
    setTimeout(refresh, 1300)
  }
}
// 1. Read the chosen booking and new status.
// 2. Ask the server to confirm or finish the booking.
el('ops').onclick = async (e) => {
  if (!e.target.dataset.id) return
  e.target.disabled = true
  try {
    // The backend checks the status in MongoDB before it changes the booking.
    const r = await fetch('/api/provider', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...e.target.dataset }),
    })
    if (!r.ok) throw Error()
  } catch {
    e.target.disabled = false
    alert('تحقق من حالة الحجز')
  }
}
refresh()
