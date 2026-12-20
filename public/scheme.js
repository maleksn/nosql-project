// Find a page element by its ID.
const el = (id) => document.getElementById(id)
// Show field names and values as safe text.
const escapeText = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
let selected = 0,
  databases = []
// 1. Read the selected database tab.
// 2. Show its fields, links, indexes or keys.
function display() {
  const { name, subtitle, items } = databases[selected]
  el('tabs').innerHTML = databases
    .map(
      (d, i) =>
        `<button data-tab="${i}" class="${i === selected ? 'active' : ''}">${d.name}</button>`,
    )
    .join('')
  el('schema').innerHTML =
    `<h2>${name}</h2><p>${subtitle}</p>${selected === 0 ? '<p class="links">reviews.booking → bookings._id &nbsp; / &nbsp; bookings.visitor → visitors._id &nbsp; / &nbsp; bookings.service → tours._id or guesthouses._id<br>tours.guide → guides._id &nbsp; / &nbsp; tours.site → sites._id &nbsp; / &nbsp; sites.city → cities._id</p>' : ''}<div class="schemas d${selected}">${items.map((t) => `<article><h3>${escapeText(t.name)} <small>${t.count ?? ''}</small></h3>${t.fields.map((f) => '<code>' + escapeText(f) + '</code>').join('')}${(t.notes || []).map((n) => '<p>' + escapeText(n) + '</p>').join('')}</article>`).join('')}</div>`
}
// 1. Ask the server for the four database structures.
// 2. Show the MongoDB roles and draw the selected tab.
async function load() {
  try {
    // The backend reads the current structure from each database.
    const r = await fetch('/api/scheme'),
      data = await r.json()
    if (!r.ok) throw Error()
    databases = data.databases
    el('cluster').textContent = data.nodes
      .map((n) => n.name + ' ' + n.state)
      .join('   /   ')
    el('summary').textContent =
      'Snapshot at ' +
      new Date().toLocaleTimeString() +
      ' via ' +
      r.headers.get('x-instance') +
      ' · 4 databases'
    display()
  } catch {
    el('summary').textContent =
      'Could not load the schemas. Refresh after services recover.'
  }
}
el('reload').onclick = load
// Switch to the selected tab and draw its data.
el('tabs').onclick = (e) => {
  if (e.target.dataset.tab) {
    selected = +e.target.dataset.tab
    display()
  }
}
load()
