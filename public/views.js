// Find the site object for an ID from the server.
const byId = (id) => sites.find((s) => s._id === id)
let matches = null,
  cityIds = null,
  cityRequest = 0,
  searchRequest = 0,
  rankRequest = 0,
  rank = null,
  rankMessage = ''
// Check if the selected order uses visit counts.
const isRanked = () => ['popular', 'period'].includes(el('sort').value)
// 1. Read the selected order and dates.
// 2. Ask Redis for all dates or InfluxDB for a chosen period.
// 3. Show the newest result and ignore late replies from older requests.
async function refreshRank() {
  const request = ++rankRequest
  const period = el('sort').value === 'period'
  el('period').hidden = !period
  rank = null
  if (!isRanked()) return cards()
  const from = el('from').value, to = el('to').value
  if (period && (!el('period').checkValidity() || from > to)) {
    rankMessage = 'اختر تاريخين صالحين، بداية الفترة قبل نهايتها أو في نفس اليوم.'
    return cards()
  }
  rankMessage = 'جارٍ تحميل الزيارات…'
  cards()
  try {
    // Use the date range only for the period option.
    const rows = await api(period ? 'visits-by-date?' + new URLSearchParams({ from, to }) : 'popular')
    if (request !== rankRequest) return
    rank = rows
    rankMessage = 'زيارات المنصة التجريبية · ' + (period ? from + ' إلى ' + to : 'كل الفترات')
  } catch {
    if (request !== rankRequest) return
    rankMessage = 'تعذّر تحميل الزيارات. حاول مرة أخرى.'
  }
  cards()
}
// 1. Start with the server order for visit counts.
// 2. Keep sites that match the search, city and language.
// 3. Sort other results by price or meaning and show the cards.
function cards() {
  const ranked = isRanked()
  // Match each site ID to its card without changing the order.
  const candidates = ranked ? (rank || []).map(([id]) => byId(id)).filter(Boolean) : sites
  const filtered = candidates.filter(
    (s) =>
      (!matches || matches.some((m) => m.id === s._id)) &&
      (!cityIds || cityIds.has(s._id)) &&
      (!el('lang').value || s.guide.languages.includes(el('lang').value)),
  )
  const order = el('sort').value
  // Read the similarity score for this site or use zero.
  const score = (s) => matches?.find((m) => m.id === s._id)?.similarity || 0
  // Read the visit count for this site or use zero.
  const visits = (s) => rank.find((m) => m[0] === s._id)?.[1] || 0
  if (!ranked)
    // Sort by price if selected. Otherwise show closer text matches first.
    filtered.sort((a, b) =>
      order
        ? (a.tour.price - b.tour.price) * (order === 'up' ? 1 : -1)
        : score(b) - score(a),
    )
  el('results').textContent = ranked ? rankMessage : matches
    ? 'أقرب الأوصاف لمعنى بحثك · الرقم يبيّن التشابه الدلالي'
    : ''
  el('total').textContent = filtered.length
  el('cards').innerHTML =
    filtered
      .map(
        (s) =>
          `<button class="site" data-site="${s._id}" aria-label="عرض تفاصيل ${s.name} في ${s.city}"><span class="scene"><img src="${s.photo}" alt="${s.name}، ${s.city}" loading="lazy"><span class="region">${s.city}</span></span><span class="copy"><span class="line"><b>${s.name}</b><small>${s.tag}</small></span><span class="desc">${s.description}</span><span class="line bottom"><span>${s.tour.price} ₪ <em>للجولة · ${s.tour.durationMinutes} د</em></span><span>${ranked ? visits(s) + ' زيارة تجريبية' : matches ? 'تشابه ' + score(s).toFixed(2) : 'التفاصيل'} ↖</span></span></button>`,
      )
      .join('') || (ranked ? (rank ? 'ما في زيارات بتطابق خياراتك.' : '') : 'ما في مواقع بتطابق خياراتك.')
}
// 1. Fill the city list and set up the filters.
// 2. Ask the server for matches when the visitor searches.
// 3. Refresh the cards after a change or reset.
function setupSearch() {
  for (const city of new Set(sites.map((s) => s.city)))
    el('city').add(new Option(city, city))
  // Load IDs for the selected city. Ignore the reply if the city changed again.
  el('city').onchange = async () => {
    const city = el('city').value
    const request = ++cityRequest
    try {
      const ids = city
        // Use Neo4j city links to find the sites.
        ? await api('sites-by-city?city=' + encodeURIComponent(city))
        : null
      if (request !== cityRequest) return
      cityIds = ids ? new Set(ids) : null
      cards()
    } catch {
      if (request !== cityRequest) return
      cityIds = null
      el('city').value = ''
      cards()
      el('results').textContent =
        'تعذّر تحميل مواقع المدينة. اختر المدينة مرة ثانية.'
    }
  }
  el('lang').onchange = cards
  el('sort').onchange = refreshRank
  // Apply the two dates when the visitor sends the form.
  el('period').onsubmit = (e) => {
    e.preventDefault()
    refreshRank()
  }
  // Read the search text and wait for the closest descriptions.
  el('search').onsubmit = async (e) => {
    e.preventDefault()
    const q = e.target.q.value.trim()
    const request = ++searchRequest
    el('results').textContent = 'بنبحث في أوصاف المواقع…'
    try {
      // The backend asks Redis for similar site vectors. Empty text clears the search.
      const results = q ? await api('search?q=' + encodeURIComponent(q)) : null
      if (request !== searchRequest) return
      matches = results
      el('sort').value = ''
      refreshRank()
    } catch {
      if (request !== searchRequest) return
      el('results').textContent = 'تعذّر البحث. حاول مجددًا.'
    }
  }
  // Clear the filters and ignore results from earlier searches.
  el('search').onreset = () => {
    ++searchRequest
    ++cityRequest
    cityIds = null
    matches = null
    for (const id of ['city', 'lang', 'sort']) el(id).value = ''
    el('period').reset()
    refreshRank()
  }
  cards()
}
// Hide sites and bookings, then show the requested page.
function section(html) {
  el('other').innerHTML = html
  el('other').hidden = false
  el('trips').hidden = el('explore').hidden = true
  el('home').className = el('mine').className = ''
}
// 1. Take a title and a list of values.
// 2. Make a bar and a label for each value.
function bars(title, rows, label = (k) => k) {
  return (
    '<article><h2>' +
    title +
    '</h2>' +
    rows
      .map(
        ([k, n]) =>
          `<div class="bar"><span>${label(k)}</span><meter min="0" max="${rows[0][1]}" value="${n}"></meter><b>${n}</b></div>`,
      )
      .join('') +
    '</article>'
  )
}
// 1. Load the 2025 survey figures written below.
// 2. Show household percentages by area, separate from test visits.
function official() {
  // PCBS, Domestic and Outbound Tourism Survey 2025, tables 3 and 4.
  const destinations = [
    ['نابلس', 21.3],
    ['بيت لحم', 17.8],
    ['رام الله والبيرة', 16.5],
    ['أريحا والأغوار', 16.1],
    ['قلقيلية', 15.3],
    ['الخليل', 9.4],
    ['طوباس والأغوار الشمالية', 1.2],
    ['القدس', 0.7],
    ['طولكرم', 0.7],
    ['سلفيت', 0.4],
    ['جنين', 0.4],
  ]
  section(`<h1>السياحة في الضفة الغربية</h1><nav><button class="active">المسح الرسمي ٢٠٢٥</button><button id="sim">نشاط المنصة التجريبي</button></nav>
  <p>من بين أسر الضفة الغربية التي نفّذت رحلات محلية في ٢٠٢٥، كيف توزّعت الوجهات الرئيسية حسب المحافظة؟</p>
  <div class="survey"><article><h2>الوجهة الرئيسية للرحلة</h2>${destinations.map(([city, value]) => '<div class="bar"><span>' + city + '</span><meter min="0" max="25" value="' + value + '"></meter><b dir="ltr">' + value + '%</b></div>').join('')}</article>
  <article><small>مدة الإقامة</small><h2>٦٢٫٣٪ من الأسر قضت أكثر من يوم</h2><p>شملت رحلات هذه الأسر مبيتًا، مقابل ٣٧٫٧٪ اقتصرت رحلاتها على يوم واحد دون مبيت.</p>
  <hr><h3>عن الأرقام</h3><p>النسب تخصّ الأسر حسب وجهة الرحلة، ولا تقيس عدد زوار معلم بعينه. قد يختلف المجموع قليلًا عن ١٠٠٪ بسبب التقريب.</p><a class="source" href="https://www.pcbs.gov.ps/media/wqjf14lo/book2757.pdf#page=33" target="_blank" rel="noopener">الجهاز المركزي للإحصاء الفلسطيني · مسح السياحة المحلية والخارجية ٢٠٢٥، الجدولان ٣ و٤ ↗</a></article></div>`)
  // Open the report for activity on this platform.
  el('sim').onclick = () => reports().catch(error)
}
// 1. Ask InfluxDB for the selected year or all years.
// 2. Group the months into seasons and show visits and ratings.
async function reports(year = '') {
  // This API reads the visits and ratings measurements.
  const a = await api('analytics?year=' + year)
  const weekdays = [
    'الأحد',
    'الإثنين',
    'الثلاثاء',
    'الأربعاء',
    'الخميس',
    'الجمعة',
    'السبت',
  ]
  const seasons = ['شتاء', 'ربيع', 'صيف', 'خريف']
  const counts = {}
  for (const [m, n] of a.months) {
    const key = seasons[Math.floor((Number(m.slice(5)) % 12) / 3)]
    counts[key] = (counts[key] || 0) + n
  }
  const years = Array.from(
    { length: new Date().getFullYear() - 2024 },
    (_, i) => 2025 + i,
  )
  section(`<h1>نشاط المنصة</h1><nav><button id="official">المسح الرسمي ٢٠٢٥</button><button class="active">نشاط المنصة التجريبي</button></nav><select id="year" aria-label="السنة"><option value="">كل السنوات</option>${years.map((y) => '<option>' + y + '</option>').join('')}</select>
 <p>بيانات تجريبية · التوقيت العالمي UTC · ${a.total} زيارة · متوسط المدة من الحجز للزيارة ${a.total ? a.lead.toFixed(2) + ' يوم' : '—'}</p>
 <div class="report">${
   a.total
     ? bars('المواقع الأكثر زيارة', a.counts, (k) => byId(k)?.name) +
       bars(
         'مواسم الذروة',
         Object.entries(counts).sort((a, b) => b[1] - a[1]),
       ) +
       bars('الأشهر', a.months) +
       bars('أيام الأسبوع', a.week, (k) => weekdays[k]) +
       bars('أكثر التواريخ ازدحامًا', a.days)
     : '<p>ما في زيارات بهالفترة.</p>'
 }
 <article><h2>تقييم المواقع من ٥</h2>${a.siteRatings.map((r) => '<p>' + byId(r.site).name + ' ★ ' + r.avg.toFixed(2) + '</p>').join('') || 'لا يوجد تقييمات'}</article>
 <article><h2>تقييم المرشدين من ٥</h2>${a.guideRatings.map((r) => '<p>' + sites.find((s) => s.guide._id === r.guide).guide.name + ' ★ ' + r.avg.toFixed(2) + '</p>').join('') || 'لا يوجد تقييمات'}</article></div>`)
  el('official').onclick = official
  el('year').value = year
  // Load the report again for the new year.
  el('year').onchange = (e) => reports(e.target.value).catch(error)
}
el('stats').onclick = official
// 1. Show a new profile form or the current visitor's details.
// 2. Handle saving the form and ending a session.
function profilePage() {
  const demo = user._id === 'V1'
  const checks = tags
    .map(
      // Make one choice for each interest.
      (x) =>
        `<label><input type="checkbox" name="interests" value="${x}" ${!demo && user.interests.includes(x) ? 'checked' : ''}> ${x}</label>`,
    )
    .join(' ')
  section(`<h1>${demo ? 'إنشاء ملف زائر' : 'تعديل ملفّي'}</h1>
  <p>بتقدر ترجع لملفك وحجوزاتك من هالمتصفح خلال 30 دقيقة من إنشاء الملف. بعدها بترجع للزائر التجريبي.</p>
  <form id="profile">
    <label for="visitorName">الاسم</label>
    <input id="visitorName" name="name" placeholder="اسمك" required maxlength="45">
    <fieldset><legend>اهتماماتك (اختر واحدًا على الأقل)</legend>${checks}</fieldset>
    <label for="language">اللغة المفضّلة</label>
    <select id="language" name="languages" required><option value="ar">العربية</option><option value="en">English</option><option value="fr">Français</option></select>
    <button type="submit">${demo ? 'إنشاء الملف' : 'حفظ التعديلات'}</button>
    ${demo ? '' : '<button type="button" class="light" id="endSession">إنهاء الجلسة والعودة للزائر التجريبي</button>'}
    <p id="message" role="alert"></p>
  </form>`)
  const form = el('profile')
  if (!demo) {
    el('visitorName').value = user.name
    el('language').value = user.languages[0]
    // Ask the backend to delete the Redis session and clear the cookie.
    el('endSession').onclick = async () => {
      if (!confirm('بعد إنهاء الجلسة ما رح تقدر ترجع لهالملف وحجوزاته. متأكد؟'))
        return
      try {
        await api('profile', { mode: 'end' })
        location.reload()
      } catch {
        el('message').textContent = 'تعذّر إنهاء الجلسة.'
      }
    }
  }
  // Read the profile form and send the visitor's choices.
  form.onsubmit = async (e) => {
    e.preventDefault()
    const f = new FormData(form)
    if (!f.getAll('interests').length || !f.get('name').trim()) {
      el('message').textContent = 'اكتب اسمك واختر اهتمامًا واحدًا على الأقل.'
      return
    }
    try {
      // The backend saves the profile in MongoDB and sends the interests to Neo4j.
      await api('profile', {
        mode: demo ? 'create' : 'edit',
        visitor: user._id,
        name: f.get('name'),
        interests: f.getAll('interests'),
        languages: f.getAll('languages'),
      })
      location.reload()
    } catch {
      el('message').textContent = 'تعذّر الحفظ. حدّث الصفحة وتأكد من جلستك.'
    }
  }
}
el('user').onclick = profilePage
