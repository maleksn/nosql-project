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
// Show one percentage as a bar. The official figures use a scale from 0 to 100.
function surveyBar(label, value, max = 100) {
  return `<div class="bar"><span>${escapeText(label)}</span><meter min="0" max="${max}" value="${value}"></meter><b dir="ltr">${value}%</b></div>`
}
// Show the six published answers for the selected service, including unknown answers.
function showSatisfaction(service) {
  el('satisfaction').innerHTML = [
    ['جيد جدًا', service.veryGood], ['جيد', service.good], ['مقبول', service.fair],
    ['سيئ', service.poor], ['سيئ جدًا', service.veryPoor], ['لا أعرف', service.unknown],
  ].map(([label, value]) => surveyBar(label, value)).join('')
}
// 1. Read the PCBS survey from MongoDB through the API.
// 2. Keep household percentages separate from test visits and star ratings.
async function official() {
  const { destinations, duration, services, year, source } = await api('official-statistics')
  section(`<h1>السياحة في الضفة الغربية</h1><nav><button class="active">المسح الرسمي ${year}</button><button id="sim">نشاط المنصة التجريبي</button></nav>
  <p>نتائج مسح الأسر في الضفة الغربية التي نفّذت رحلات محلية عام ${year}. قد يختلف مجموع النسب قليلًا عن ١٠٠٪ بسبب التقريب.</p>
  <div class="survey">
    <article><h2>الرضا عن الخدمات المتوفرة</h2>
      <label>نوع الخدمة <select id="serviceSurvey">${services.map((s, i) => `<option value="${i}">${escapeText(s.name)}</option>`).join('')}</select></label>
      <div id="satisfaction" aria-live="polite"></div>
      <p>النسب تخصّ نوع الخدمة بشكل عام، ولا تقيّم مرشدًا أو مكانًا بعينه.</p>
      <a class="source" href="${escapeText(source)}#page=35" target="_blank" rel="noopener">الجهاز المركزي للإحصاء الفلسطيني · الجدول ٨ ↗</a>
    </article>
    <article><h2>توفّر الخدمات في الأماكن المزارة</h2>
      <p>نسبة الأسر التي أفادت بتوفّر كل خدمة</p>
      ${[...services].sort((a,b) => b.available - a.available).map((s) => surveyBar(s.name, s.available)).join('')}
      <a class="source" href="${escapeText(source)}#page=35" target="_blank" rel="noopener">الجدول ٧ ↗</a>
    </article>
    <article><h2>الوجهة الرئيسية للرحلة</h2>
      ${destinations.map(([city, value]) => surveyBar(city, value, 25)).join('')}
      <a class="source" href="${escapeText(source)}#page=33" target="_blank" rel="noopener">الجدول ٤ ↗</a>
    </article>
    <article><h2>مدة الإقامة</h2>
      ${surveyBar('مع مبيت', duration.overnight)}${surveyBar('يوم دون مبيت', duration.sameDay)}
      <hr><p>الوجهة الرئيسية محسوبة حسب المحافظة. عدد الزيارات لكل معلم متاح ضمن نشاط المنصة التجريبي فقط.</p>
      <a class="source" href="${escapeText(source)}#page=33" target="_blank" rel="noopener">الجدول ٣ ↗</a>
    </article>
  </div>`)
  showSatisfaction(services[0])
  // Change the service without another database read.
  el('serviceSurvey').onchange = (e) => showSatisfaction(services[Number(e.target.value)])
  // Open the report for activity on this platform.
  el('sim').onclick = () => reports().catch(error)
}
// Sort by the full average. Show whole stars and the number of tour reviews.
function ratingRows(rows, name) {
  return [...rows].sort((a, b) => b.avg - a.avg || b.votes - a.votes)
    .map((r) => `<div class="rating-row"><span>${escapeText(name(r))}</span>${stars(r.avg)}<small>${r.votes} تقييم</small></div>`)
    .join('') || 'لا يوجد تقييمات'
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
 <p>ترتيب المواقع ومواسم الذروة محسوبان من جولات المنصة التجريبية. المسح الرسمي يعرض نسبًا حسب المحافظة.</p>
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
 <article><h2>تقييم المواقع</h2><p>متوسط تقييم الجولات لأقرب نجمة</p>${ratingRows(a.siteRatings, (r) => byId(r.site).name)}</article>
 <article><h2>تقييم المرشدين</h2><p>متوسط تقييم الجولات لأقرب نجمة</p>${ratingRows(a.guideRatings, (r) => sites.find((s) => s.guide._id === r.guide).guide.name)}</article></div>`)
  el('official').onclick = () => official().catch(error)
  el('year').value = year
  // Load the report again for the new year.
  el('year').onchange = (e) => reports(e.target.value).catch(error)
}
el('stats').onclick = () => official().catch(error)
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
