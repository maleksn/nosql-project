const el = (id) => document.getElementById(id)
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
const snapshot = (v) =>
  JSON.stringify(v, (k, x) => (k === 'ttl' ? undefined : x))
const identity = (c, v) =>
  c + ':' + (v._id || v.key || v.ref || JSON.stringify(v))

let paused = false,
  entries = [],
  page = 0
const rowsByDb = []
const zoom = el('zoom')
el('dismiss').onclick = () => zoom.close()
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
el('pause').onclick = () => pause(!paused)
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
  target.firstElementChild.onclick = () => go(current - 1)
  target.lastElementChild.onclick = () => go(current + 1)
}
function label(l) {
  return `<span class="kind ${l.operation}">${l.operation}</span><strong>${esc(l.base)}</strong><span>${l.time.slice(11, 19)} UTC · ${esc(l.instance || 'lab')}</span>`
}
function command(l) {
  return `<button class="command"><span class="meta">${label(l)}<span class="expand" aria-label="تكبير">⤢</span></span><code>${esc(l.command)}</code></button>`
}
function focusCommand(l) {
  el('zoomTitle').textContent = l.base
  el('browse').replaceChildren()
  el('snapshot').innerHTML =
    `<div class="meta">${label(l)}</div><code>${esc(l.command)}</code>`
  zoom.showModal()
}
function rowHtml({ c, v, change, stamp }) {
  return `<div class="row ${change ? 'flash' : ''}"><b>${esc(c)}</b> ${change || (Date.now() - stamp < 12000 ? 'CHANGED' : '')}<pre>${esc(JSON.stringify(v))}</pre></div>`
}
function browse(i) {
  const rows = rowsByDb[i] || []
  el('zoomTitle').textContent = names[i] + ' · ' + rows.length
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
  pager(el('pages'), page, filtered.length, (n) => {
    pause(true)
    page = n
    showLog()
  })
}
for (const name of names) el('base').add(new Option(name, name))
el('base').onchange = el('operation').onchange = () => {
  page = 0
  showLog()
}
el('grid').innerHTML = names
  .map(
    (n, i) =>
      `<article class="db d${i}"><div class="summary"><h2>${n}</h2><span id="change${i}"></span><button id="n${i}" disabled>…</button></div><div id="q${i}" class="recent"></div></article>`,
  )
  .join('')
let recent = {}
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
el('limit').onchange = () => names.forEach((name, i) => showRecent(name, i))
function draw(name, i, data) {
  showRecent(name, i, true)
  if (data.error) {
    el('n' + i).textContent = 'Offline · last snapshot'
    return
  }
  const prev = before[name],
    curr = new Map(),
    rows = []
  for (const [c, items] of Object.entries(data))
    for (const v of items) {
      const k = identity(c, v),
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
async function refresh() {
  try {
    if (paused) return
    const { state, log, byBase, instance, nodes } = await (
      await fetch('/api/monitor')
    ).json()
    if (paused) return
    recent = byBase
    names.forEach((n, i) => draw(n, i, state[n]))
    const waiting = (state.MongoDB.bookings || []).filter((b) =>
      ['requested', 'confirmed'].includes(b.status),
    )
    el('cluster').textContent =
      instance +
      '   /   ' +
      nodes.map((n) => n.name.split(':')[0] + ' ' + n.state).join('   ·   ')
    const html = waiting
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
    if (last !== JSON.stringify(log)) {
      last = JSON.stringify(log)

      entries = log
      showLog()
    }
    el('live').textContent =
      '● آخر قراءة ' + new Date().toLocaleTimeString('ar')
  } catch {
    if (!paused) el('live').textContent = 'تعذّرت القراءة، جارٍ إعادة المحاولة'
  } finally {
    setTimeout(refresh, 1300)
  }
}
el('ops').onclick = async (e) => {
  if (!e.target.dataset.id) return
  e.target.disabled = true
  try {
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
