const el = (id) => document.getElementById(id)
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
const day = () =>
  new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Hebron' })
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
function error() {
  el('panel').close()
  el('notice').hidden = false
  el('notice').textContent = 'تعذّرت العملية. حدّث الصفحة وحاول مرة ثانية.'
}
function view(trips) {
  el('other').hidden = true
  el('explore').hidden = trips
  el('trips').hidden = !trips
  el('mine').className = trips ? 'active' : ''
  el('home').className = trips ? '' : 'active'
}
function render() {
  const drafts = new Map(
    Array.from(el('list').querySelectorAll('form'), (f) => [
      f.closest('article').dataset.id,
      new FormData(f),
    ]),
  )
  el('list').innerHTML =
    bookings
      .map((b) => {
        const site = sites.find((s) => s._id === b.site)
        const tour = b.kind === 'tour'
        const service = tour ? 'الجولة' : 'الإقامة'
        return `<article data-id="${b._id}"><small>${labels[b.status]} · ${b.date}</small>
 <h2>${tour ? 'جولة في ' + site.name + ' مع ' + site.guide.name : 'ليلة في ' + site.house.name}</h2>
 ${b.bundleId ? `<p>جولة ومبيت · <bdi>#${b.bundleId.slice(0, 6)}</bdi></p>` : ''}
 ${b.price != null ? `<p>سعر ${service} · ${b.price} ₪</p>` : ''}
 ${['requested', 'confirmed'].includes(b.status) ? `<button class="light" data-action="cancelled">إلغاء ${service}</button>` : ''}
 ${b.status === 'completed' ? (b.rated ? 'شكرًا على تقييم ' + service : `<form><select name="rating" aria-label="تقييم ${service}">${[5, 4, 3, 2, 1].map((n) => '<option value="' + n + '">' + n + ' / 5</option>').join('')}</select><input required maxlength="240" name="comment" placeholder="كيف كانت ${service}؟"><button>أرسل تقييم ${service}</button></form>`) : ''}</article>`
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
async function send(data) {
  el('notice').hidden = true
  try {
    bookings = await api('action', { ...data, visitor: user._id })
    el('panel').close()
    render()
    view(true)
  } catch {
    error()
  }
}
async function openSite(id) {
  const s = sites.find((v) => v._id === id)
  const [d, suggested, credits] = await Promise.all([
    api('site?id=' + id),
    api('recommendations'),
    fetch('/credits.json').then((r) => r.json()),
  ])
  const photo = credits[id]
  const picks = suggested.filter(([k]) => k !== id).slice(0, 3)
  el('content').innerHTML =
    `<div class="detail"><div class="detail-photo"><img src="${s.photo}" alt="${s.name}"><div dir="ltr"><a href="${photo.source}" target="_blank" rel="noopener">${escapeText(photo.author)}</a> · <a href="${photo.terms}" target="_blank" rel="noopener">${photo.license}</a></div></div>
 <div class="detail-copy"><small>${s.city} · ${s.tag}</small><h2 id="place-title">${s.name}</h2><p>${d.info.description}</p><h3>شو تلاحظ في زيارتك؟</h3><p>${d.info.highlight}</p>
 <div class="facts"><strong>${s.tour.durationMinutes} دقيقة</strong><span>${d.visits} زيارة تجريبية</span></div>
 <p>المرشد · ${d.guides.map((g) => g.name + ' (' + g.languages.join(' / ') + ')').join('، ')}</p><p>الإقامة · ${s.house.name}، ${s.house.services.join('، ')} وغرفة لشخصين</p>
 <form><select aria-label="الخدمة" name="kind"><option value="tour">جولة مع ${s.guide.name} · ${s.tour.price} ₪</option><option value="stay">ليلة في ${s.house.name} · ${s.house.price} ₪</option><option value="bundle">جولة ومبيت · ${s.tour.price + s.house.price} ₪</option></select>
 <small id="bundleInfo" hidden>جولة مع ${s.guide.name} وليلة في ${s.house.name} بنفس التاريخ. رح يظهر حجز لكل خدمة، وبتقدر تلغيها أو تقيّمها بشكل منفصل.</small>
 <input type="date" name="date" aria-label="التاريخ" min="${day()}" value="${day()}" required><button>اطلب الحجز</button></form>
 ${d.nearby.length ? '<h3>في نفس المنطقة</h3>' + d.nearby.map((k) => '<button class="light" data-pick="' + k + '">' + byId(k).name + '</button>').join('') : ''}
 ${picks.length ? '<h3>زوار بيشاركوك اهتماماتك زاروا كمان</h3>' + picks.map(([k]) => '<button class="light" data-pick="' + k + '">' + byId(k).name + '</button>').join('') : ''}
 <h3>آراء الزوّار التجريبية</h3>${d.top.map((x) => '<p>' + (x.kind === 'stay' ? 'الإقامة' : 'الجولة') + ' ★ ' + x.rating + ' · ' + escapeText(x.comment) + '</p>').join('') || 'ما في تقييمات بعد.'}</div></div>`
  el('content').querySelector('[name=kind]').onchange = (e) => {
    el('bundleInfo').hidden = e.target.value !== 'bundle'
  }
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
  el('content').onclick = (e) => {
    if (e.target.dataset.pick) openSite(e.target.dataset.pick).catch(error)
  }
  if (!el('panel').open) el('panel').showModal()
  el('panel').scrollTop = 0
  el('close').focus({ preventScroll: true })
}
el('close').onclick = () => el('panel').close()
el('mine').onclick = () => {
  render()
  view(true)
}
el('home').onclick = () => {
  view(false)
  if (isRanked()) refreshRank()
}
el('list').onclick = (e) => {
  if (e.target.dataset.action)
    send({
      action: e.target.dataset.action,
      id: e.target.closest('article').dataset.id,
    })
}
el('list').onsubmit = (e) => {
  e.preventDefault()
  send({
    action: 'review',
    id: e.target.closest('article').dataset.id,
    rating: +e.target.rating.value,
    comment: e.target.comment.value,
  })
}
window.addEventListener('DOMContentLoaded', () =>
  api('home')
    .then((data) => {
      sites = data.sites
      bookings = data.bookings
      user = data.user
      tags = data.interests
      el('user').textContent = user._id === 'V1' ? 'ملفي' : user.name
      setupSearch()
      el('explore').onclick = (e) => {
        const key = e.target.closest('[data-site]')?.dataset.site
        if (key) openSite(key).catch(error)
      }
      view(false)
      setInterval(async () => {
        if (!el('trips').hidden && !document.activeElement.closest('form')) {
          try {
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
