// Find a page element by its ID.
const el = (id) => document.getElementById(id)
// Turn special characters into safe text before showing them on the page.
const escapeText = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
let sites = [],
  bookings = [],
  user,
  tags
const labels = {
  requested: 'بانتظار التأكيد',
  confirmed: 'مؤكّد',
  completed: 'مكتمل',
  cancelled: 'ملغي',
}
// Round only for display. The database keeps the original score.
function stars(score) {
  const n = Math.round(score)
  return `<span class="stars" dir="ltr" role="img" aria-label="${n} من 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`
}
// Get today's date in Palestine for the booking form.
const day = () =>
  new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Hebron' })
// 1. Build an API request. Send JSON for changes and use GET for reads.
// 2. Check the reply and return the data.
async function api(path, data) {
  const response = await fetch(
    '/api/' + path,
    data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }
      : {},
  )
  if (!response.ok) throw Error()
  return response.json()
}
// Close the site window and show an error message.
function error() {
  el('panel').close()
  el('notice').hidden = false
  el('notice').textContent = 'تعذّرت العملية. حدّث الصفحة وحاول مرة ثانية.'
}
// 1. Choose the site list or bookings.
// 2. Show the right section and mark its button.
function view(trips) {
  el('other').hidden = true
  el('explore').hidden = trips
  el('trips').hidden = !trips
  el('mine').className = trips ? 'active' : ''
  el('home').className = trips ? '' : 'active'
}
// 1. Keep review text that the visitor is still writing.
// 2. Draw the bookings with their status and allowed actions.
function render() {
  const drafts = new Map(
    Array.from(el('list').querySelectorAll('form'), (f) => [
      f.closest('article').dataset.id,
      new FormData(f),
    ]),
  )
  el('list').innerHTML =
    bookings
      // Find the site and show one card for each service in the booking.
      .map((b) => {
        const site = sites.find((s) => s._id === b.site)
        const tour = b.kind === 'tour'
        const service = tour ? 'الجولة' : 'الإقامة'
        return `<article data-id="${b._id}"><small>${labels[b.status]} · ${b.date}</small>
 <h2>${tour ? 'جولة في ' + site.name + ' مع ' + site.guide.name : 'ليلة في ' + site.house.name}</h2>
 ${b.bundleId ? `<p>جولة ومبيت · <bdi>#${b.bundleId.slice(0, 6)}</bdi></p>` : ''}
 ${b.price != null ? `<p>سعر ${service} · ${b.price} ₪</p>` : ''}
 ${['requested', 'confirmed'].includes(b.status) ? `<button class="light" data-action="cancelled">إلغاء ${service}</button>` : ''}
 ${b.status === 'completed' ? (b.rated ? 'شكرًا على تقييم ' + service : `<form><select name="rating" aria-label="تقييم ${service}">${[5, 4, 3, 2, 1].map((n) => '<option value="' + n + '">' + '★'.repeat(n) + ' (' + n + '/5)</option>').join('')}</select><input required maxlength="240" name="comment" placeholder="كيف كانت ${service}؟"><button>أرسل تقييم ${service}</button></form>`) : ''}</article>`
      })
      .join('') || '<p>لسه ما عندك حجوزات.</p>'
  for (const form of el('list').querySelectorAll('form')) {
    const draft = drafts.get(form.closest('article').dataset.id)
    if (draft) {
      form.rating.value = draft.get('rating')
      form.comment.value = draft.get('comment')
    }
  }
}
// 1. Send a booking, cancellation or review for this visitor.
// 2. Use the new list from the server to refresh the bookings page.
async function send(data) {
  el('notice').hidden = true
  try {
    // The backend saves the action in MongoDB and runs any new jobs.
    bookings = await api('action', { ...data, visitor: user._id })
    el('panel').close()
    render()
    view(true)
  } catch {
    error()
  }
}
// 1. Find the site and load details, suggestions and photo credits together.
// 2. Show the site, nearby places and reviews.
// 3. Show the prices and set up the booking form.
async function openSite(id) {
  const s = sites.find((v) => v._id === id)
  // These requests read data. Opening the page does not count as a visit.
  const [d, suggested, credits] = await Promise.all([
    // Get details from all four databases.
    api('site?id=' + id),
    // Ask Neo4j for suggestions based on shared interests.
    api('recommendations').catch(() => []),
    fetch('/credits.json').then((r) => r.json()),
  ])
  // Use the tour guide on the home card when graph details are missing.
  if (!d.guides.length && s.guide) d.guides = [s.guide]
  const photo = credits[id]
  // Skip this site and show at most three other sites.
  const picks = suggested.filter(([k]) => k !== id).slice(0, 3)
  el('content').innerHTML =
    `<div class="detail"><div class="detail-photo"><img src="${s.photo}" alt="${s.name}"><div dir="ltr"><a href="${photo.source}" target="_blank" rel="noopener">${escapeText(photo.author)}</a> · <a href="${photo.terms}" target="_blank" rel="noopener">${photo.license}</a></div></div>
 <div class="detail-copy"><small>${s.city} · ${s.tag}</small><h2 id="place-title">${s.name}</h2><p>${d.info.description}</p><h3>شو تلاحظ في زيارتك؟</h3><p>${d.info.highlight}</p>
 <div class="facts"><strong>${s.tour.durationMinutes} دقيقة</strong>${d.visits === null ? '' : '<span>' + d.visits + ' زيارة تجريبية</span>'}</div>
 <p>المرشد · ${d.guides.map((g) => g.name + ' (' + g.languages.join(' / ') + ')').join('، ')}</p><p>الإقامة · ${s.house.name}، ${s.house.services.join('، ')} وغرفة لشخصين</p>
 <form><select aria-label="الخدمة" name="kind"><option value="tour">جولة مع ${s.guide.name} · ${s.tour.price} ₪</option><option value="stay">ليلة في ${s.house.name} · ${s.house.price} ₪</option><option value="bundle">جولة ومبيت · ${s.tour.price + s.house.price} ₪</option></select>
 <small id="bundleInfo" hidden>جولة مع ${s.guide.name} وليلة في ${s.house.name} بنفس التاريخ. رح يظهر حجز لكل خدمة، وبتقدر تلغيها أو تقيّمها بشكل منفصل.</small>
 <input type="date" name="date" aria-label="التاريخ" min="${day()}" value="${day()}" required><button>اطلب الحجز</button></form>
 ${d.nearby.length ? '<h3>في نفس المنطقة</h3>' + d.nearby.map((k) => '<button class="light" data-pick="' + k + '">' + byId(k).name + '</button>').join('') : ''}
 ${picks.length ? '<h3>زوار بيشاركوك اهتماماتك زاروا كمان</h3>' + picks.map(([k]) => '<button class="light" data-pick="' + k + '">' + byId(k).name + '</button>').join('') : ''}
 <h3>آراء الزوّار التجريبية</h3>${d.top.map((x) => '<p>' + (x.kind === 'stay' ? 'الإقامة' : 'الجولة') + ' ' + stars(x.rating) + ' · ' + escapeText(x.comment) + '</p>').join('') || 'ما في تقييمات بعد.'}</div></div>`
  // Show the note about two bookings only when the visitor picks a bundle.
  el('content').querySelector('[name=kind]').onchange = (e) => {
    el('bundleInfo').hidden = e.target.value !== 'bundle'
  }
  // Read the form and send the service and date for this site.
  el('content').querySelector('form').onsubmit = async (e) => {
    e.preventDefault()
    const f = e.target
    f.querySelector('button').disabled = true
    await send({
      action: 'book',
      site: id,
      ...Object.fromEntries(new FormData(f)),
    })
    f.querySelector('button').disabled = false
  }
  // Open a nearby or suggested site when its button is clicked.
  el('content').onclick = (e) => {
    if (e.target.dataset.pick) openSite(e.target.dataset.pick).catch(error)
  }
  if (!el('panel').open) el('panel').showModal()
  el('panel').scrollTop = 0
  el('close').focus({ preventScroll: true })
}
// Close the details window.
el('close').onclick = () => el('panel').close()
// Open the visitor's bookings and show the current list.
el('mine').onclick = () => {
  render()
  view(true)
}
// Return to the sites and update visit counts if a ranking is active.
el('home').onclick = () => {
  view(false)
  if (isRanked()) refreshRank()
}
// Read the booking ID from the selected card and send the action.
el('list').onclick = (e) => {
  if (e.target.dataset.action)
    send({
      action: e.target.dataset.action,
      id: e.target.closest('article').dataset.id,
    })
}
// Send a separate score and comment for the selected service.
el('list').onsubmit = (e) => {
  e.preventDefault()
  send({
    action: 'review',
    id: e.target.closest('article').dataset.id,
    rating: +e.target.rating.value,
    comment: e.target.comment.value,
  })
}
// 1. Load the home page data when the page is ready.
// 2. Set up filters, site buttons and booking updates.
window.addEventListener('DOMContentLoaded', () =>
  api('home')
    // Keep the current user and site data in the browser.
    .then((data) => {
      sites = data.sites
      bookings = data.bookings
      user = data.user
      tags = data.interests
      el('user').textContent = user._id === 'V1' ? 'ملفي' : user.name
      setupSearch()
      // Open the selected site by its ID.
      el('explore').onclick = (e) => {
        const key = e.target.closest('[data-site]')?.dataset.site
        if (key) openSite(key).catch(error)
      }
      view(false)
      // Check bookings every 1.8 seconds while the list is open. Avoid interrupting a form.
      setInterval(async () => {
        if (!el('trips').hidden && !document.activeElement.closest('form')) {
          try {
            // Ask MongoDB for the latest bookings through the API.
            let next = await api('mine')
            if (JSON.stringify(next) !== JSON.stringify(bookings)) {
              bookings = next
              render()
            }
          } catch {
            error()
          }
        }
      }, 1800)
    })
    .catch(error),
)
