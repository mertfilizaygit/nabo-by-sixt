/* Nabo by SIXT — app (drivers + hosts). Plain JS, hash routes: #home #find #car-<id> #trip #host #add */
{
const D = window.NABO_DATA;
const { AI, shrink, radar, upcoming, d0 } = window.NaboAI;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = n => '€' + Math.round(n).toLocaleString('en-GB');
const fmtD = s => d0(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const store = {
  get(k, f) { try { const v = localStorage.getItem('nabo.' + k); return v ? JSON.parse(v) : f; } catch (e) { return f; } },
  set(k, v) { try { localStorage.setItem('nabo.' + k, JSON.stringify(v)); } catch (e) {} }
};
const SEG_LABEL = Object.fromEntries(D.segments.map(s => [s.id, s.label]));
const WIESN = D.events.find(e => e.id === 'wiesn');

const S = {
  q: { area: 'All Munich', from: '2026-12-05', to: '2026-12-06', seg: 'all' },
  ask: null, showMap: false,
  mine: store.get('mine', []),
  trip: store.get('trip', null),
  add: { step: 1, photos: [], details: { seg: 'family', title: 'Estate car', make: 'Škoda Octavia Combi', colour: 'Grey', year: 2020, seats: 5, fuel: 'Diesel', gear: 'Automatic', area: 'Haidhausen', desc: 'Family estate with a roof box, perfect for weekend trips to the Alps.' }, check: null, price: null, opts: { delivery: true, handsOff: true, availability: 'weekends' } },
  radar: { carId: 'c1', availability: 'weekends', handsOff: ['wiesn'], ai: null },
  pushed: false
};
const all = () => [...S.mine, ...D.listings];
const byId = id => all().find(c => c.id === id);

/* ---------- overlay loader ---------- */
const OV = {
  init() { this.el = $('#overlay'); this.L = NaboLoader.mount($('#ovLoader'), { size: 110, label: 'Loading' }); },
  load(msg, sub = '') { this.el.classList.add('on'); $('#ovMsg').textContent = msg; $('#ovSub').textContent = sub; $('#ovAct').innerHTML = ''; this.L.loading(); },
  error(msg, sub, retry) {
    this.el.classList.add('on'); $('#ovMsg').textContent = msg; $('#ovSub').textContent = sub || ''; this.L.error();
    $('#ovAct').innerHTML = (retry ? '<button class="btn gold" id="ovRetry">Try again</button>' : '') + '<button class="btn line" id="ovClose">Close</button>';
    if (retry) $('#ovRetry').onclick = () => { this.hide(); retry(); };
    $('#ovClose').onclick = () => this.hide(); $('#ovClose').focus();
  },
  hide() { this.el.classList.remove('on'); this.L.idle(); }
};
function toast(html, ms = 3200) { const t = $('#toast'); t.innerHTML = `<span>${html}</span>`; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), ms); }
function push(title, body, ms = 6500) {
  const p = $('#push');
  p.innerHTML = `<img src="img/nabo-app-icon.svg" alt="" width="44" height="44"><div><div style="display:flex;justify-content:space-between;gap:8px"><b class="h" style="font-size:16px">${esc(title)}</b><span class="small muted">now</span></div><div class="small" style="margin-top:2px">${esc(body)}</div></div>`;
  p.classList.add('on'); clearTimeout(p._h); p._h = setTimeout(() => p.classList.remove('on'), ms);
  p.onclick = () => { p.classList.remove('on'); location.hash = 'host'; };
}
function aiErr(e) {
  if (e && e.code === 'offline') return ['AI is not connected in this view', 'Open the Claude-hosted link while signed in, or run the server version with the SIXT LLM Gateway key.'];
  if (e && e.code === 'not_granted') return ['AI permission was declined', 'Allow Nabo to ask Claude, then try again.'];
  if (e && e.code === 'rate_limited') return ['AI is busy right now', 'Wait a few seconds, then try again.'];
  if (e && e.code === 'parse') return ['The AI answer came back garbled', 'Try again. If it repeats, the model may be overloaded.'];
  return ['Something broke on the way', (e && e.message) || 'Try again.'];
}

/* ---------- availability ---------- */
const overlapsWiesn = (f, t) => d0(f) <= d0(WIESN.end) && d0(t) >= d0(WIESN.start);
function available(c) { return !(c.wiesnBooked && overlapsWiesn(S.q.from, S.q.to)); }
function days(f, t) { return Math.max(1, Math.round((d0(t) - d0(f)) / 86400000) + 1); }

/* ---------- map ---------- */
function mapSVG(list, opts = {}) {
  const A = D.areas, counts = {}, big = !!opts.big, sc = big ? 1.45 : 1;
  const pins = list.map(c => {
    const [x, y] = A[c.area] || [500, 420]; const k = counts[c.area] = (counts[c.area] || 0) + 1;
    const ox = (k - 1) * 62 * sc - (k > 1 ? 26 * sc : 0), oy = (k - 1) * 40 * sc;
    const on = available(c);
    return `<g class="mpin${S.mapSel === c.id ? ' sel' : ''}${on ? '' : ' off'}" data-id="${esc(c.id)}" transform="translate(${x + ox} ${y + oy}) scale(${sc})" tabindex="0" role="button" aria-label="${esc(c.title)} ${eur(c.price)} per day">
      <rect x="-40" y="-52" width="80" height="40" rx="20" fill="${on ? '#fff' : '#eee'}" stroke="#111" stroke-opacity=".14" stroke-width="1.5"/>
      <text x="0" y="-25" text-anchor="middle" font-family="Gabarito" font-weight="800" font-size="22" fill="${on ? '#111' : '#999'}">${eur(c.price)}</text>
      <path d="M-8 -13 L0 -4 L8 -13Z" fill="${on ? '#fff' : '#eee'}"/></g>`;
  }).join('');
  const sixt = opts.sixt ? `<g transform="translate(445 430) scale(${sc})"><rect x="-34" y="-16" width="68" height="32" rx="8" fill="#111"/><text y="6" text-anchor="middle" font-family="Gabarito" font-weight="800" font-size="15" fill="#fff">SIXT</text></g><text x="445" y="${430 + 38 * sc}" text-anchor="middle" font-size="${14 * sc}" fill="#5d5850">Hauptbahnhof</text>` : '';
  const vb = opts.focus && A[opts.focus] ? `${A[opts.focus][0] - 260} ${A[opts.focus][1] - 190} 520 340` : big ? '70 60 760 760' : '70 110 800 620';
  return `<svg viewBox="${vb}" preserveAspectRatio="xMidYMid ${opts.focus ? 'slice' : 'meet'}" role="img" aria-label="Map of Munich with cars">
    <rect x="-600" y="-600" width="2200" height="2000" fill="#f7f2e9"/>
    <g stroke="#ece3d3" stroke-width="3" fill="none">${Array.from({ length: 30 }, (_, i) => `<path d="M-400 ${-380 + i * 55} Q 500 ${-400 + i * 55} 1400 ${-370 + i * 55}"/>`).join('')}${Array.from({ length: 28 }, (_, i) => `<path d="M${-330 + i * 62} -600 Q ${-310 + i * 62} 400 ${-340 + i * 62} 1400"/>`).join('')}</g>
    <ellipse cx="510" cy="420" rx="330" ry="285" fill="none" stroke="#e2d6c2" stroke-width="12"/>
    <path d="M585 150 C 610 170, 640 230, 640 300 C 640 340, 615 360, 595 350 C 575 330, 565 250, 560 190 Z" fill="#dde8cc"/>
    <text x="598" y="258" text-anchor="middle" font-size="13" fill="#6d8a55" transform="rotate(-80 598 258)">Englischer Garten</text>
    <path d="M690 -600 C 660 -300, 670 -120, 655 -10 C 625 120, 640 230, 615 330 C 595 420, 568 470, 598 560 C 622 640, 605 720, 565 810 C 530 900, 520 1100, 540 1400" fill="none" stroke="#bcd7e6" stroke-width="18" stroke-linecap="round"/>
    <ellipse cx="430" cy="505" rx="36" ry="22" fill="#efe1c4"/><text x="430" y="540" text-anchor="middle" font-size="${12 * (big ? 1.3 : 1)}" fill="#8a7a5c">Theresienwiese</text>
    ${Object.entries(A).map(([n, [x, y]]) => `<text x="${x}" y="${y + 26 * (big ? 1.25 : 1)}" text-anchor="middle" font-size="${big ? 23 : 17}" font-weight="600" fill="#9a907f">${esc(n)}</text>`).join('')}
    ${sixt}${pins}</svg>`;
}
function mapPreview(c) {
  if (!c) return '';
  const on = available(c);
  return `<div class="mprev" role="dialog" aria-label="${esc(c.title)}">
    <img src="${esc(c.img)}" alt="${esc(c.color + ' ' + c.title)}">
    <div class="mi"><b>${esc(c.title)}</b><span class="small muted">${esc(c.host)} · ${esc(c.area)} · ${esc(c.walk)} min walk</span><span class="pr">${eur(c.price)}<span class="muted">/day</span> <span class="small muted">· ${fmtD(S.q.from)}–${fmtD(S.q.to)}</span></span></div>
    <button class="x" type="button" aria-label="Close" id="mpx">×</button>
    <div class="mb"><a class="btn line sm" href="#car-${esc(c.id)}">Details</a><button class="btn gold sm" type="button" id="mres" ${on ? '' : 'disabled'}>${on ? 'Reserve · pay at pickup' : 'Booked for these dates'}</button></div>
  </div>`;
}
function quickReserve(c) {
  const f = S.q.from, t = S.q.to, n = days(f, t), total = c.price * n;
  OV.load('Reserving…', `Telling ${c.host} you're coming`);
  setTimeout(() => {
    S.trip = { carId: c.id, from: f, to: t, pickup: c.pickup.includes('keyless') ? 'keyless' : 'meet', total, code: 'NB-' + Math.random().toString(36).slice(2, 6).toUpperCase() };
    store.set('trip', S.trip); S.mapSel = null; S.showMap = false; document.body.classList.remove('mapmode');
    OV.hide(); location.hash = 'trip'; toast(`<b>Reserved.</b>&nbsp;${esc(c.title)} · ${fmtD(f)}`);
  }, 1500);
}
// pins select a car on the map; the preview card on the map finishes the choice
function bindMap(root, opts = {}) {
  const box = opts.box;
  const select = id => {
    if (!box) { location.hash = 'car-' + id; return; }
    S.mapSel = id; document.body.classList.add('mapsel');
    $$('.mpin', root).forEach(p => p.classList.toggle('sel', p.dataset.id === id));
    const prev = $('.mprev', box); if (prev) prev.remove();
    box.insertAdjacentHTML('beforeend', mapPreview(byId(id)));
    $('#mpx', box).onclick = e => { e.stopPropagation(); S.mapSel = null; document.body.classList.remove('mapsel'); $$('.mpin', root).forEach(p => p.classList.remove('sel')); $('.mprev', box).remove(); };
    const r = $('#mres', box); if (r) r.onclick = () => quickReserve(byId(id));
  };
  $$('.mpin', root).forEach(p => { p.onclick = e => { e.stopPropagation(); select(p.dataset.id); }; p.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(p.dataset.id); } }; });
  if (box && S.mapSel && byId(S.mapSel)) select(S.mapSel);
}

/* ---------- views ---------- */
const V = {};
V.home = () => {
  const up = upcoming(1)[0];
  return `<div class="wrap">
  <section class="hero">
    <div>
      <h1>Car rental from the people next door.</h1>
      <p class="lead">Borrow the car parked on your street, or let yours earn while it sits. Insurance, damage handling and 24/7 support come from SIXT.</p>
      <div class="ctas"><a class="btn gold" href="#find">Find a car</a><a class="btn line" href="#add">List your car</a></div>
      <p class="small muted" style="margin-top:14px">Nabo is a SIXT company for neighbourhood rentals. Separate app, separate prices.</p>
    </div>
    <div class="pic"><img src="img/street-drone.jpg" alt="Munich street from above with parked cars">
      <div class="pin" style="left:64.5%;top:58%"><div class="pp"><img src="img/nabo-mark.svg" alt="" width="26" height="26">€39</div><div class="tip"></div></div>
      <div class="pin" style="left:38%;top:44%"><div class="pp"><img src="img/nabo-mark.svg" alt="" width="26" height="26">€49</div><div class="tip"></div></div>
      <div class="pin" style="left:76%;top:84%"><div class="pp"><img src="img/nabo-mark.svg" alt="" width="26" height="26">€29</div><div class="tip"></div></div>
    </div>
  </section>
  <section class="split">
    <div class="card cream"><h3>For drivers</h3><ol class="steps">
      <li><b class="n">1</b><div><b>Say what the trip is for.</b><br><span class="muted">Ask Nabo matches a car: a pickup for the sofa, nine seats for Wiesn.</span></div></li>
      <li><b class="n">2</b><div><b>Walk to it.</b><br><span class="muted">Cars are minutes away, not at a station across town.</span></div></li>
      <li><b class="n">3</b><div><b>Unlock with your phone.</b><br><span class="muted">No key handover. A photo check logs the car's condition.</span></div></li></ol></div>
    <div class="card"><h3>For hosts</h3><ol class="steps">
      <li><b class="n">1</b><div><b>Snap your car.</b><br><span class="muted">AI checks the photos match your description before it goes live.</span></div></li>
      <li><b class="n">2</b><div><b>See what it can earn.</b><br><span class="muted">Earnings Radar prices Wiesn, trade fairs and holidays for you.</span></div></li>
      <li><b class="n">3</b><div><b>Away? Hand it to SIXT.</b><br><span class="muted">SIXT Hands-off does handover, cleaning and support.</span></div></li></ol></div>
  </section>
  ${up ? `<section><div class="alertbar"><div><div class="small" style="opacity:.75">Season alert · in ${up.inDays} days</div><div class="h">${esc(up.name)} · ${fmtD(up.start)}–${fmtD(up.end)}</div><div class="small" style="opacity:.85;margin-top:2px">${esc(up.why)}</div></div><a class="btn gold" href="#host">See what your car earns</a></div></section>` : ''}
  </div>`;
};

V.find = () => {
  const list = all().filter(c => S.q.seg === 'all' || c.seg === S.q.seg).filter(c => S.q.area === 'All Munich' || c.area === S.q.area);
  const picks = S.ask && S.ask.res && S.ask.res.picks ? S.ask.res.picks : null;
  const sorted = picks ? [...list].sort((a, b) => (picks.indexOf(b.id) > -1) - (picks.indexOf(a.id) > -1) || picks.indexOf(a.id) - picks.indexOf(b.id)) : list;
  const avail = sorted.filter(available), booked = sorted.filter(c => !available(c));
  const wiesn = overlapsWiesn(S.q.from, S.q.to);
  const showSixt = wiesn || avail.length < 3;
  return `<div class="wrap"><section style="padding-bottom:12px">
    <form class="searchbar" id="sf" role="search">
      <label>Where<select id="qa">${['All Munich', ...Object.keys(D.areas)].map(a => `<option ${a === S.q.area ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
      <label>From<input type="date" id="qf" value="${esc(S.q.from)}" min="${D.today}"></label>
      <label>To<input type="date" id="qt" value="${esc(S.q.to)}" min="${D.today}"></label>
      <button class="btn gold go" type="submit">Search</button>
    </form>
    <form class="ask" id="af"><div class="in"><svg viewBox="0 0 24 24" fill="none" stroke="#C26A00" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.7L18.5 9l-4.7 1.8L12 15.5l-1.8-4.7L5.5 9l4.7-1.3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>
      <label class="vh" for="ai-q">What is the trip for?</label><input id="ai-q" placeholder="What's the trip? e.g. moving a sofa on Saturday, Wiesn with 7 friends" value="${esc(S.ask ? S.ask.q : '')}" autocomplete="off"></div>
      <button class="btn ink" type="submit">Ask Nabo</button></form>
    ${S.ask && S.ask.res ? `<div class="aibox" role="status"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b class="h" style="font-size:18px">${esc(SEG_LABEL[S.ask.res.segment] || 'Suggested cars')}${S.ask.res.seats_needed ? ` · for ${esc(S.ask.res.seats_needed)} people` : ''}</b><span class="ai-pill" data-p="${esc(S.ask.provider)}"><i></i>${esc(S.ask.label)}</span></div><div>${esc(S.ask.res.why || '')}</div>${S.ask.res.tip ? `<div class="small muted">Tip: ${esc(S.ask.res.tip)}</div>` : ''}<div><button class="btn sm ghost" id="aclear" type="button">Clear</button></div></div>` : ''}
    <div class="chips" role="group" aria-label="Car type">${D.segments.map(s => `<button class="chip" data-seg="${s.id}" aria-pressed="${S.q.seg === s.id}">${esc(s.label)}</button>`).join('')}
      <button class="chip" id="wiesnTry" aria-pressed="${wiesn}">Try Wiesn weekend</button></div>
    ${wiesn ? `<div class="banner"><span class="tag red">Wiesn</span><div><b>${booked.length} of ${sorted.length} neighbour cars are booked for these dates.</b> <span class="muted">SIXT covers the gap below.</span></div></div>` : ''}
  </section>
  <div class="results">
    <div>
      <p class="muted small" style="margin:0 0 12px">${avail.length} car${avail.length === 1 ? '' : 's'} available · ${fmtD(S.q.from)}–${fmtD(S.q.to)}${S.q.area !== 'All Munich' ? ' · ' + esc(S.q.area) : ''}</p>
      <div class="grid">${avail.map(c => carCard(c, picks)).join('') || `<div class="card cream"><b>No neighbour cars for this search.</b><p class="muted">Try another area or type, or take a SIXT car below.</p></div>`}</div>
      ${booked.length ? `<h3 style="margin:28px 0 12px">Booked for these dates</h3><div class="grid">${booked.map(c => carCard(c)).join('')}</div>` : ''}
      ${showSixt ? sixtBlock() : ''}
    </div>
    <div class="mapbox ${S.showMap ? 'show' : ''}" id="map">${mapSVG(sorted, { sixt: showSixt, big: S.showMap && matchMedia('(max-width:980px)').matches })}</div>
  </div>
  <button class="btn ink maptoggle" id="mt">${S.showMap ? 'Show list' : 'Show map'}</button>
  </div>`;
};
function carCard(c, picks) {
  const on = available(c), top = picks && picks.indexOf(c.id) === 0;
  const tag = !on ? '<span class="tag red">Booked for Wiesn</span>' : top ? '<span class="tag gold">Best match</span>' : c.mine ? '<span class="tag ink">Your car</span>' : c.seats >= 9 ? '<span class="tag">9 seats</span>' : c.pickup.includes('keyless') ? '<span class="tag">Keyless</span>' : '';
  return `<a class="car ${on ? '' : 'dim'}" href="#car-${esc(c.id)}"><div class="ph"><img src="${esc(c.img)}" alt="${esc(c.color + ' ' + c.title)}" loading="lazy">${tag}</div>
    <div class="row"><span>${esc(c.title)}</span><span class="pr">${eur(c.price)}<span class="muted" style="font-weight:500">/day</span></span></div>
    <div class="meta">${esc(c.host)} · ${esc(c.area)} · ${esc(c.walk)} min walk</div></a>`;
}
const sixtKey = () => `${S.q.area}|${S.q.from}|${S.q.to}`;
function sixtCards(list, live) { return list.map(o => `<div class="o"><span class="tag ink" style="justify-self:start">SIXT</span><b class="h">${esc(o.title)}</b><span class="small muted">${esc(o.branch || '')}</span><b>${o.price ? eur(o.price) + '<span class="muted" style="font-weight:500">/day</span>' : ''}</b>${live ? '' : `<button class="btn sm line" data-sixt="${esc(o.id)}">Reserve</button>`}</div>`).join(''); }
function sixtBlock() {
  const cached = S.sixt && S.sixt.key === sixtKey() ? S.sixt.offers : null;
  return `<div class="sixt"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h3>Not enough? SIXT has cars nearby</h3><span class="tag ink">${AI.sixtLive ? 'Live from SIXT' : 'Sample offers'}</span></div>
  <p class="muted small" style="margin-top:4px">${AI.sixtLive ? 'Pulled from the SIXT MCP server for your dates.' : 'In the server version these come live from the SIXT MCP server.'} Same app, same booking.</p>
  <div class="list" id="sixtList">${cached ? sixtCards(cached, true) : sixtCards(D.sixtOffers, false)}</div></div>`;
}
function bindFind() {
  $('#sf').onsubmit = e => { e.preventDefault(); S.q.area = $('#qa').value; S.q.from = $('#qf').value || S.q.from; S.q.to = $('#qt').value || S.q.to; if (d0(S.q.to) < d0(S.q.from)) S.q.to = S.q.from; render(); };
  $$('[data-seg]').forEach(b => b.onclick = () => { S.q.seg = b.dataset.seg; render(); });
  $('#wiesnTry').onclick = () => { if (overlapsWiesn(S.q.from, S.q.to)) { S.q.from = '2026-12-05'; S.q.to = '2026-12-06'; } else { S.q.from = '2027-09-18'; S.q.to = '2027-09-19'; } render(); };
  $('#af').onsubmit = e => { e.preventDefault(); askNabo($('#ai-q').value.trim()); };
  const ac = $('#aclear'); if (ac) ac.onclick = () => { S.ask = null; S.q.seg = 'all'; render(); };
  $('#mt').onclick = () => { S.showMap = !S.showMap; if (!S.showMap) S.mapSel = null; render(); };
  document.body.classList.toggle('mapmode', !!S.showMap && matchMedia('(max-width:980px)').matches);
  bindMap($('#map'), { box: $('#map') });
  $$('[data-sixt]').forEach(b => b.onclick = () => sixtReserve(b.dataset.sixt));
  if (AI.sixtLive) loadSixtLive();
}
async function loadSixtLive() {
  const key = sixtKey(); if ((S.sixt && S.sixt.key === key) || S.sixtLoading === key) return; S.sixtLoading = key;
  try {
    const r = await fetch(`api/sixt/offers?from=${encodeURIComponent(S.q.from)}&to=${encodeURIComponent(S.q.to)}&q=${encodeURIComponent(S.q.area === 'All Munich' ? 'München Hauptbahnhof' : 'München ' + S.q.area)}`);
    if (!r.ok) return; const j = await r.json(); if (!j.offers || !j.offers.length) return;
    S.sixt = { key, offers: j.offers.slice(0, 6) };
    const box = $('#sixtList'); if (box && key === sixtKey()) box.innerHTML = sixtCards(S.sixt.offers, true);
  } catch (e) {} finally { if (S.sixtLoading === key) S.sixtLoading = null; }
}
function sixtReserve(id) {
  const o = D.sixtOffers.find(x => x.id === id);
  OV.load('Reserving with SIXT…', o.branch);
  setTimeout(() => { OV.hide(); toast(`<b>Reserved with SIXT.</b>&nbsp;${esc(o.title)}, pay at pickup.`); }, 1400);
}

async function askNabo(q) {
  if (!q) { $('#ai-q').focus(); return; }
  const cat = all().map(c => ({ id: c.id, title: c.title, seg: c.seg, seats: c.seats, fuel: c.fuel, gear: c.gear, area: c.area, price: c.price, feats: c.feats, available: available(c) }));
  const prompt = `You are Nabo, a car-rental assistant for neighbourhood car sharing in Munich. A driver describes a trip. Choose the best cars from the catalog.
Trip: "${q.replace(/"/g, "'")}"
Dates: ${S.q.from} to ${S.q.to}
Catalog: ${JSON.stringify(cat)}
Return JSON {"segment":"everyday|electric|family|group|camper|utility|classic","seats_needed":number,"picks":["id",...up to 3, available cars first],"why":"one or two short plain sentences naming the key reason","tip":"one short practical tip for this trip"}`;
  OV.load('Asking Nabo…', 'Matching your trip to cars nearby');
  try {
    const res = await AI.askJSON(prompt, { tier: 'quick' });
    S.ask = { q, res, provider: AI.provider, label: AI.label() };
    if (res.segment && SEG_LABEL[res.segment]) S.q.seg = 'all';
    OV.hide(); render();
  } catch (e) {
    if (e.code === 'offline') { S.ask = { q, res: ruleAsk(q), provider: 'offline', label: 'Offline rules' }; OV.hide(); render(); return; }
    const [m, s] = aiErr(e); OV.error(m, s, () => askNabo(q));
  }
}
function ruleAsk(q) {
  const t = q.toLowerCase(); const n = (t.match(/(\d+)\s*(friends|people|persons|of us|kişi)/) || [])[1];
  const R = (segment, why, tip, seats) => ({ segment, why, tip, seats_needed: seats, picks: all().filter(c => c.seg === segment && available(c)).map(c => c.id).slice(0, 3) });
  if (/sofa|move|moving|ikea|furniture|umzug|boxes/.test(t)) return R(/sofa|ikea/.test(t) ? 'utility' : 'utility', 'You need load space: a pickup or a cargo van.', 'Ask the host for straps and blankets.', 2);
  if (/wiesn|oktoberfest|team|group|friends|stag|bachelor/.test(t) || (n && +n >= 5)) return R('group', 'A group this size fits in one 9-seat minibus.', 'Pick a sober driver; parking near Theresienwiese is closed during Wiesn.', Math.min(9, (+n || 7) + 1));
  if (/camp|lake|see|alps|berge|road trip|festival/.test(t)) return R('camper', 'A camper lets you sleep by the lake instead of booking a hotel.', 'Check overnight parking rules at the lake.', 2);
  if (/wedding|hochzeit|classic|oldtimer|date/.test(t)) return R('classic', 'A classic makes the day; the host gives a short intro.', 'Book the host intro 15 minutes before pickup.', 2);
  if (/ski|garmisch|snow|winter/.test(t)) return R('family', 'All-wheel drive and winter tyres for the mountains.', 'Ask for the ski rack.', 4);
  return R('everyday', 'A compact car nearby covers most city trips.', 'Keyless cars are the fastest pickup.', 2);
}

V.car = id => {
  const c = byId(id); if (!c) return `<div class="wrap"><section><h2>Car not found</h2><p class="muted">It may have been removed. <a href="#find">Back to search</a></p></section></div>`;
  const n = days(S.q.from, S.q.to), on = available(c);
  return `<div class="wrap"><section>
  <a href="#find" class="small muted" style="text-decoration:none">← Back to results</a>
  <div class="detail" style="margin-top:14px">
    <div>
      <div class="big"><img src="${esc(c.img)}" alt="${esc(c.color + ' ' + c.title)}"></div>
      <h2 style="margin-top:20px">${esc(c.title)}</h2>
      <p class="muted" style="margin-top:6px">Hosted by ${esc(c.host)} · ${esc(c.area)} · ${esc(c.walk)} min walk</p>
      <div class="specs">${[...new Set([c.color, String(c.year), c.seats + ' seats', c.fuel, c.gear, ...(c.feats || [])])].map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>
      <p>${esc(c.blurb)}</p>
      <h3 style="margin-top:26px">Included</h3>
      <div class="incl">
        <div>${ico('shield')}<span><b>Insurance by SIXT.</b> <span class="muted">Liability and damage cover for every trip.</span></span></div>
        <div>${ico('clock')}<span><b>24/7 SIXT support.</b> <span class="muted">Breakdown, accident or a flat battery, call SIXT.</span></span></div>
        <div>${ico('camera')}<span><b>Photo check at pickup and return.</b> <span class="muted">AI logs the condition so nobody argues about scratches.</span></span></div>
      </div>
      <div class="mapbox" style="position:relative;top:0;height:280px;min-height:0;display:block;margin-top:24px">${mapSVG([c], { focus: c.area })}</div>
    </div>
    <aside class="book" aria-label="Book this car">
      <div><span class="price">${eur(c.price)}</span><span class="muted"> / day</span></div>
      <div class="dates"><label>From<input type="date" id="bf" value="${esc(S.q.from)}" min="${D.today}"></label><label>To<input type="date" id="bt" value="${esc(S.q.to)}" min="${D.today}"></label></div>
      ${!on ? `<div class="banner" style="margin:0"><span class="tag red">Booked</span><span class="small">Booked for Wiesn. Pick other dates or a SIXT car.</span></div>` : ''}
      <fieldset style="border:0;padding:0;margin:0;display:grid;gap:8px"><legend class="small" style="font-weight:700;margin-bottom:6px">Pickup</legend>
        ${c.pickup.includes('keyless') ? opt('keyless', 'Keyless at the car', `${c.walk} min walk, unlock with your phone`, 0, true) : ''}
        ${c.pickup.includes('meet') ? opt('meet', `Meet ${c.host}`, 'Quick hello and key handover', 0, !c.pickup.includes('keyless')) : ''}
        ${c.delivery ? opt('deliver', 'Delivered to your door', `${c.host === 'You' ? 'You deliver' : c.host + ' brings it'} within 2 km`, 12, false) : ''}
      </fieldset>
      <div class="sum" id="sum"></div>
      <button class="btn gold" id="reserve" ${on ? '' : 'disabled'}>Reserve · pay at pickup</button>
      <p class="small muted" style="text-align:center">No checkout. You only pay when you pick up the car.</p>
    </aside>
  </div></section></div>`;
  function opt(v, t, s, p, chk) { return `<label class="opt"><input type="radio" name="pu" value="${v}" data-p="${p}" ${chk ? 'checked' : ''}><span><b>${esc(t)}</b><br><span class="small muted">${esc(s)}</span></span><span class="small">${p ? '+' + eur(p) : 'Free'}</span></label>`; }
};
function bindCar(id) {
  const c = byId(id); if (!c) return; bindMap(document);
  const upd = () => {
    const f = $('#bf').value, t = $('#bt').value, n = days(f, t), pu = $('input[name=pu]:checked'), extra = pu ? +pu.dataset.p : 0;
    $('#sum').innerHTML = `<div><span>${eur(c.price)} × ${n} day${n > 1 ? 's' : ''}</span><span>${eur(c.price * n)}</span></div>${extra ? `<div><span>Delivery</span><span>${eur(extra)}</span></div>` : ''}<div><span>Insurance by SIXT</span><span>Included</span></div><div class="tot"><span>Total</span><span>${eur(c.price * n + extra)}</span></div>`;
  };
  $$('#bf,#bt,input[name=pu]').forEach(x => x.onchange = () => { S.q.from = $('#bf').value; S.q.to = $('#bt').value; upd(); const on = available(c); $('#reserve').disabled = !on; });
  upd();
  $('#reserve').onclick = () => {
    const f = $('#bf').value, t = $('#bt').value, n = days(f, t), pu = $('input[name=pu]:checked');
    const total = c.price * n + (pu ? +pu.dataset.p : 0);
    OV.load('Reserving…', `Telling ${c.host} you're coming`);
    setTimeout(() => {
      S.trip = { carId: c.id, from: f, to: t, pickup: pu ? pu.value : 'meet', total, code: 'NB-' + Math.random().toString(36).slice(2, 6).toUpperCase() };
      store.set('trip', S.trip); OV.hide(); location.hash = 'trip'; toast(`<b>Reserved.</b>&nbsp;${esc(c.title)} · ${fmtD(f)}`);
    }, 1500);
  };
}
function ico(k) {
  const p = { shield: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>' }[k];
  return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#C26A00" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

/* ---------- trip ---------- */
V.trip = () => {
  const t = S.trip, c = t && byId(t.carId);
  if (!t || !c) return `<div class="wrap"><section><h2>No trip yet</h2><p class="muted" style="margin:8px 0 18px">Cars are parked a few minutes from you.</p><a class="btn gold" href="#find">Find a car</a></section></div>`;
  return `<div class="wrap"><section>
    <span class="tag ok">Confirmed · ${esc(t.code)}</span>
    <h2 style="margin-top:12px">${esc(c.title)} · ${fmtD(t.from)}–${fmtD(t.to)}</h2>
    <p class="muted" style="margin-top:6px">${esc(c.area)} · ${esc(c.walk)} min walk · total ${eur(t.total)}, paid at pickup</p>
    <div class="split" style="margin-top:22px">
      <div class="unlock">
        <img src="${esc(c.img)}" alt="" style="width:100%;max-width:360px;border-radius:16px;aspect-ratio:4/3;object-fit:cover">
        ${t.pickup === 'keyless' || t.pickup === 'deliver' ? `<button class="lockbtn" id="lock" aria-label="Hold to unlock the car"><span class="ring"></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></button><b id="lockTxt">Hold to unlock</b><span class="small muted">Works when you're next to the car.</span>`
        : `<b>Meet ${esc(c.host)} at the car</b><span class="small muted">${esc(c.host)} gets a message when you're 5 minutes away.</span>`}
      </div>
      <div class="card">
        <h3>Photo check at pickup</h3>
        <p class="muted" style="margin:6px 0 14px">Snap the car from the front, back and both sides. AI compares it with the listing photo and logs any existing damage, so you don't pay for someone else's scratch.</p>
        <input type="file" id="pc" accept="image/*" ${coarse() ? 'capture="environment"' : ''} multiple class="vh">
        <div class="ctrls"><label for="pc" class="btn ink" role="button" tabindex="0">${coarse() ? 'Take photos' : 'Upload photos'}</label><button class="btn line" id="pcDemo">Use demo photo</button></div>
        <div class="thumbs" id="pcThumbs"></div>
        <div id="pcOut" style="margin-top:14px"></div>
      </div>
    </div>
    <p class="small muted" style="margin-top:18px"><a href="#find">Find another car</a> · Return: park where you found it, AI checks the return photos.</p>
  </section></div>`;
};
const coarse = () => window.matchMedia && matchMedia('(pointer:coarse)').matches;
function bindTrip() {
  const t = S.trip, c = t && byId(t.carId); if (!c) return;
  const lb = $('#lock');
  if (lb) {
    let p = 0, timer = null;
    const step = () => { p = Math.min(100, p + 4); lb.style.setProperty('--p', p); if (p >= 100) { clearInterval(timer); unlock(); } };
    const start = e => { e.preventDefault(); if (lb.classList.contains('open')) return; clearInterval(timer); timer = setInterval(step, 30); };
    const stop = () => { if (p < 100) { clearInterval(timer); p = 0; lb.style.setProperty('--p', 0); } };
    lb.addEventListener('pointerdown', start); ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => lb.addEventListener(ev, stop));
    lb.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { p = 100; lb.style.setProperty('--p', 100); unlock(); } });
    function unlock() { lb.classList.add('open'); lb.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="48" height="48"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.7-1.5"/></svg>'; $('#lockTxt').textContent = 'Unlocked. Enjoy the drive.'; if (navigator.vibrate) navigator.vibrate(40); }
  }
  const photos = [];
  const show = () => { $('#pcThumbs').innerHTML = photos.map((p, i) => `<div><img src="${p.url}" alt="Pickup photo ${i + 1}"></div>`).join(''); };
  $('#pc').onchange = async e => { for (const f of e.target.files) photos.push({ file: f, url: URL.createObjectURL(f) }); show(); runPickupCheck(c, photos); };
  $('#pcDemo').onclick = async () => { const b = await (await fetch(c.img)).blob(); photos.push({ file: b, url: URL.createObjectURL(b) }); show(); runPickupCheck(c, photos); };
}
async function runPickupCheck(c, photos) {
  const out = $('#pcOut');
  OV.load('Checking the car…', 'Comparing your photos with the listing');
  try {
    const ref = await (await fetch(c.img)).blob();
    const imgs = [ (await shrink(ref, 768)).blob, ...(await Promise.all(photos.slice(0, 3).map(p => shrink(p.file, 768)))).map(x => x.blob) ];
    if (!AI.images && AI.provider !== 'offline') throw Object.assign(new Error('This AI connection cannot see photos.'), { code: 'noimg' });
    const res = await AI.askJSON(`You are Nabo's condition checker for a peer-to-peer car rental in Munich. Image 1 is the host's listing photo of a ${c.color} ${c.title}. The other images were taken by the driver at pickup.
Compare them. Note existing visible damage (scratches, dents, cracks, curb rash), dirt, and whether the car in the pickup photos is the same car as the listing.
For each damage, give a rough repair cost range in EUR for Munich workshops.
Return JSON {"same_car":true|false,"summary":"one short sentence for the driver, max 14 words, e.g. Same car as the listing, light wear only.","damage":[{"where":"e.g. rear bumper left","what":"short","cost_min":number,"cost_max":number}],"cleanliness":"clean|ok|dirty"}`, { images: imgs, tier: 'default' });
    OV.hide();
    const dmg = (res.damage || []);
    out.innerHTML = `<div class="verdict"><span class="tag ${res.same_car === false ? 'red' : 'ok'}">${res.same_car === false ? 'Different car?' : 'Logged'}</span><div><b>${esc(res.summary || '')}</b><div class="small muted">${esc(AI.label())} · cleanliness: ${esc(res.cleanliness || 'n/a')}</div></div></div>
      ${dmg.length ? `<ul class="issues" style="margin-top:10px">${dmg.map(d => `<li>${ico('shield')}<span><b>${esc(d.where)}</b>: ${esc(d.what)} <span class="muted">· est. ${eur(d.cost_min)}–${eur(d.cost_max)}</span></span></li>`).join('')}</ul><p class="small muted" style="margin-top:8px">Logged before your trip, so it's not on you. If a host claims more than the estimate, SIXT's claims team decides.</p>` : '<p class="small muted" style="margin-top:8px">No visible damage logged.</p>'}`;
  } catch (e) {
    if (e.code === 'offline') { OV.hide(); out.innerHTML = `<div class="verdict"><span class="tag">Saved</span><div><b>Photos saved with time and place.</b><div class="small muted">AI comparison runs in the Claude-hosted link or the server version.</div></div></div>`; return; }
    const [m, s] = e.code === 'noimg' ? ['Photo AI is not available here', e.message] : aiErr(e); OV.error(m, s, () => runPickupCheck(c, photos));
  }
}

/* ---------- host ---------- */
// Earnings Radar chart: monthly bars over a lane of Munich's peak periods, placed by date. Tapping a band hands it to SIXT.
const EV_SHORT = { xmas: 'Christmas', bau: 'BAU fair', fasching: 'Winter break', easter: 'Easter', pfingsten: 'Whitsun', tl: 'Messe', summer: 'Summer holidays', iaa: 'IAA', wiesn: 'Wiesn' };
function radarChart(R, max) {
  const pos = iso => { const d = d0(iso), idx = (d.getFullYear() * 12 + d.getMonth()) - (2026 * 12 + 11), dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); return (idx + (d.getDate() - 1) / dim) / 12; };
  const rows = []; const bands = D.events.map(e => {
    const on = S.radar.handsOff.includes(e.id), label = EV_SHORT[e.id] || e.name;
    const need = (label.length * 7.4 + 18 + (on ? 34 : 0)) / 620;   // label width as a share of the narrowest chart (620px)
    let a = Math.max(0, pos(e.start));
    if (a + need > 1) a = 1 - need;
    const b = Math.min(1, Math.max(pos(e.end) + 1 / 365, a + need));
    let r = rows.findIndex(end => end <= a - 0.006); if (r < 0) { rows.push(b); r = rows.length - 1; } else rows[r] = b;
    return `<button class="ev" data-ho="${e.id}" aria-pressed="${on}" title="${esc(e.name)} · ${fmtD(e.start)}–${fmtD(e.end)}. ${on ? 'SIXT handles the handovers.' : 'Tap to let SIXT handle the handovers.'}" style="left:${(a * 100).toFixed(2)}%;width:${((b - a) * 100).toFixed(2)}%;top:${r * 38}px">${esc(EV_SHORT[e.id] || e.name)}${on ? '<small>SIXT</small>' : ''}</button>`;
  }).join('');
  const cols = R.months.map(m => {
    const pk = m.events.length > 0, isMax = m.earn === max, h = Math.max(3, (m.earn / max) * 100);
    return `<div class="col ${pk ? 'pk' : ''} ${isMax ? 'max' : ''}" title="${esc(m.label)} ${m.year}: ${eur(m.earn)}"><span class="val">${eur(m.earn)}</span><i style="height:${h.toFixed(1)}%"></i></div>`;
  }).join('');
  return `<div class="rchart" role="group" aria-label="Estimated earnings by month and Munich's peak periods"><div class="rin">
    <div class="cols">${cols}</div>
    <div class="mlabels">${R.months.map(m => `<span>${esc(m.label)}</span>`).join('')}</div>
    <div class="lane" style="height:${rows.length * 38}px">${bands}</div>
  </div></div>
  <div class="rleg small muted"><span><i class="sw pk"></i>Month with a peak</span><span><i class="sw ho"></i>SIXT Hands-off: tap a period to hand it over</span></div>`;
}
V.host = () => {
  const cars = [...S.mine, ...D.listings.filter(c => c.id === 'c1')];
  const sel = byId(S.radar.carId) || cars[0];
  const R = radar(sel, { availability: S.radar.availability, handsOffEvents: S.radar.handsOff, overrides: S.radar.ai && S.radar.ai.carId === sel.id ? S.radar.ai.ov : null });
  const max = Math.max(...R.months.map(m => m.earn), 1), dec = R.months[0];
  const up = upcoming(4);
  return `<div class="wrap"><section>
    <div style="display:flex;justify-content:space-between;align-items:end;gap:12px;flex-wrap:wrap"><div><p class="muted">Hosting</p><h2>Your car is parked. Let's change that.</h2></div><a class="btn gold" href="#add">Add a car</a></div>
    <div class="kpis" style="margin-top:20px">
      <div class="kpi"><div class="small muted">December estimate</div><div class="v">${eur(dec.earn)}</div><div class="small muted">${esc(sel.title)}, ${S.radar.availability === 'most' ? 'most days' : 'weekends'}</div></div>
      <div class="kpi"><div class="small muted">Next peak</div><div class="v">${up[0] ? up[0].inDays + ' days' : '—'}</div><div class="small muted">${up[0] ? esc(up[0].name) : ''}</div></div>
      <div class="kpi"><div class="small muted">12-month estimate</div><div class="v">${eur(R.total)}</div><div class="small muted">after Nabo fee and SIXT insurance</div></div>
    </div>
  </section>
  <section style="padding-top:0"><h3 style="margin-bottom:12px">Season alerts</h3><div class="alerts">${up.map(e => { const ec = R.eventCards.find(x => x.ev.id === e.id); return `<div class="al"><div class="d">${d0(e.start).toLocaleString('en-GB', { month: 'short' })}<b>${d0(e.start).getDate()}</b></div><div><b>${esc(e.name)}</b> <span class="small muted">· ${fmtD(e.start)}–${fmtD(e.end)} · in ${e.inDays} days</span><div class="small muted">${esc(e.why)}</div></div><div style="text-align:right"><b>${eur(ec.self)}</b><div class="small muted">if you host</div></div></div>`; }).join('')}</div></section>
  <section class="radar" style="padding-top:0"><div class="card">
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center"><div><h3>Earnings Radar</h3><p class="small muted">What your car earns across Munich's peaks. Estimates, not a promise.</p></div><span class="ai-pill" data-p="${S.radar.ai ? esc(S.radar.ai.provider) : 'offline'}"><i></i>${S.radar.ai ? esc(S.radar.ai.label) : 'Baseline model'}</span></div>
    <div class="ctrls" style="margin-top:14px">
      <label class="small" style="font-weight:700">Car <select id="rc" style="border:1.5px solid var(--line);border-radius:10px;padding:8px 10px;margin-left:6px">${[...cars, ...D.listings.filter(c => c.id !== 'c1')].map(c => `<option value="${esc(c.id)}" ${c.id === sel.id ? 'selected' : ''}>${esc(c.title)} · ${esc(c.area)}</option>`).join('')}</select></label>
      <div class="seg" role="group" aria-label="Availability"><button data-av="weekends" aria-pressed="${S.radar.availability === 'weekends'}">Weekends</button><button data-av="most" aria-pressed="${S.radar.availability === 'most'}">Most days</button></div>
      <button class="btn ink sm" id="rai">${S.radar.ai && S.radar.ai.carId === sel.id ? 'Re-run AI pricing' : 'Tune with AI'}</button>
    </div>
    <div class="heads">
      <div class="hd"><div class="small muted">You hand over the car on weekends</div><div class="v">~${eur(R.weekendMonthly)}<span style="font-size:18px">/month</span></div><div class="small muted">Self-hosted, you keep 75%</div></div>
      <div class="hd k"><div class="small" style="opacity:.75">On holiday during Wiesn? Leave it to SIXT</div><div class="v">~${eur(R.wiesnHandsOff)}</div><div class="small" style="opacity:.75">${R.wiesnDays} days, SIXT Hands-off, zero effort</div></div>
    </div>
    ${radarChart(R, max)}
    ${S.radar.ai && S.radar.ai.carId === sel.id ? `<div class="aibox"><b class="h" style="font-size:17px">AI read</b><div>${esc(S.radar.ai.insight || '')}</div></div>` : ''}
  </div></section>
  <section style="padding-top:0"><h3 style="margin-bottom:12px">Your cars</h3><div class="grid">${cars.map(c => carCard({ ...c, mine: true })).join('')}</div></section>
  </div>`;
};
function bindHost() {
  $('#rc').onchange = e => { S.radar.carId = e.target.value; render(); };
  $$('[data-av]').forEach(b => b.onclick = () => { S.radar.availability = b.dataset.av; render(); });
  $$('[data-ho]').forEach(b => b.onclick = () => { const id = b.dataset.ho, h = S.radar.handsOff; S.radar.handsOff = h.includes(id) ? h.filter(x => x !== id) : [...h, id]; render(); });
  $('#rai').onclick = () => tunePricing(byId(S.radar.carId));
  if (!S.pushed) { S.pushed = true; const u = upcoming(1)[0]; if (u) setTimeout(() => push(`${u.name} in ${u.inDays} days`, `${u.why} Make your car available and earn more than a normal weekend.`), 900); }
}
async function tunePricing(car, { silent = false } = {}) {
  const base = radar(car, { availability: 'weekends' });
  const evs = base.eventCards.map(x => ({ id: x.ev.id, name: x.ev.name, start: x.ev.start, end: x.ev.end, baseline_price: x.price, why: x.ev.why }));
  const prompt = `You are Nabo's pricing analyst for peer-to-peer car rental in Munich. Hosts keep 75% when they hand over the car themselves and 55% with SIXT Hands-off.
Car: ${JSON.stringify({ title: car.title, segment: car.seg, seats: car.seats, fuel: car.fuel, year: car.year, area: car.area, feats: car.feats })}
Host's current price per day: €${car.price}.
Munich peak periods with our baseline price per day: ${JSON.stringify(evs)}
Set a fair everyday base price and a price per peak for THIS car (campers in holidays, 9-seaters at Wiesn, SUVs in ski weeks, trade-fair visitors want compact cars). Stay within ±35% of each baseline.
Return JSON {"base_price":number,"events":[{"id":"wiesn","price":number,"demand":"normal|high|very high"}],"insight":"two short concrete sentences for the host naming the best period","alert":"one push line, max 90 characters, for the next peak"}`;
  if (!silent) OV.load('Tuning prices…', 'Reading Wiesn, trade fairs and holidays for this car');
  try {
    const r = await AI.askJSON(prompt, { tier: 'quick' });
    const clamp = (v, b) => Math.round(Math.min(b * 1.35, Math.max(b * 0.65, +v || b)));
    const ov = { base: clamp(r.base_price, car.price), events: {} };
    (r.events || []).forEach(e => { const b = evs.find(x => x.id === e.id); if (b) ov.events[e.id] = clamp(e.price, b.baseline_price); });
    const out = { carId: car.id, ov, insight: r.insight, alert: r.alert, provider: AI.provider, label: AI.label() };
    if (!silent) { S.radar.ai = out; OV.hide(); render(); if (r.alert) setTimeout(() => push('Nabo', r.alert), 600); }
    return out;
  } catch (e) {
    if (silent) throw e;
    if (e.code === 'offline') { OV.hide(); toast('AI pricing runs in the Claude-hosted link or the server version. Showing the baseline model.'); return null; }
    const [m, s] = aiErr(e); OV.error(m, s, () => tunePricing(car));
  }
}

/* ---------- add a car (host wizard) ---------- */
V.add = () => {
  const A = S.add, st = A.step;
  const steps = ['Photos', 'Details', 'AI check', 'Price & publish'];
  const head = `<div class="stepper" aria-label="Steps">${steps.map((s, i) => `<span class="${i + 1 === st ? 'on' : i + 1 < st ? 'done' : ''}"><b>${i + 1 < st ? '✓' : i + 1}</b>${esc(s)}</span>`).join('')}</div>`;
  let body = '';
  if (st === 1) body = `<h2>Snap your car</h2><p class="muted" style="margin:6px 0 18px">Front three-quarter view in daylight works best. ${coarse() ? 'Your camera opens directly.' : 'On your phone, Nabo opens the camera.'}</p>
    <div class="drop"><input type="file" id="ph" accept="image/*" ${coarse() ? 'capture="environment"' : ''} multiple class="vh">
      <label for="ph" class="btn gold" role="button" tabindex="0">${coarse() ? 'Take photos' : 'Upload photos'}</label>
      <span class="small muted">No car at hand? Try a demo photo:</span>
      <div class="ctrls" style="justify-content:center"><button class="btn line sm" data-demo="img/car-estate.jpg">Grey estate on the street</button><button class="btn line sm" data-demo="img/host-garage.jpg">Phone snap in a garage</button></div></div>
    <div class="thumbs">${A.photos.map((p, i) => `<div><img src="${p.url}" alt="Photo ${i + 1}"><button aria-label="Remove photo ${i + 1}" data-rm="${i}">×</button></div>`).join('')}</div>
    <div class="ctrls" style="margin-top:20px"><button class="btn gold" id="n1" ${A.photos.length ? '' : 'disabled'}>Continue</button></div>`;
  if (st === 2) { const d = A.details; body = `<h2>Describe it</h2><p class="muted" style="margin:6px 0 18px">AI checks this against your photos in the next step.</p>
    <form class="form" id="df">
      <label>Type<select name="seg">${D.segments.filter(s => s.id !== 'all').map(s => `<option value="${s.id}" ${d.seg === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label>
      <label>Listing title<input name="title" value="${esc(d.title)}" maxlength="40" required></label>
      <label>Make and model<input name="make" value="${esc(d.make)}"></label>
      <label>Colour<input name="colour" value="${esc(d.colour)}"></label>
      <label>Year<input name="year" type="number" min="1950" max="2027" value="${esc(d.year)}"></label>
      <label>Seats<input name="seats" type="number" min="1" max="9" value="${esc(d.seats)}"></label>
      <label>Fuel<select name="fuel">${['Petrol', 'Diesel', 'Hybrid', 'Electric'].map(f => `<option ${d.fuel === f ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
      <label>Gearbox<select name="gear">${['Manual', 'Automatic'].map(f => `<option ${d.gear === f ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
      <label class="full">Where it's parked<select name="area">${Object.keys(D.areas).map(a => `<option ${d.area === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
      <label class="full">Description<textarea name="desc" maxlength="400">${esc(d.desc)}</textarea></label>
    </form>
    <div class="ctrls" style="margin-top:20px"><button class="btn line" id="b2">Back</button><button class="btn gold" id="n2">Run AI check</button></div>`; }
  if (st === 3) { const c = A.check; body = `<h2>AI Listing Check</h2><p class="muted" style="margin:6px 0 18px">Drivers trust listings whose photos match the words.</p>
    ${c ? checkView(c) : '<div class="card cream">Running…</div>'}
    <div class="ctrls" style="margin-top:20px"><button class="btn line" id="b3">Edit details</button><button class="btn line" id="r3">Retake photos</button><button class="btn line" id="a3">Run check again</button><button class="btn gold" id="n3" ${c && !c.blocking ? '' : 'disabled'}>Continue</button></div>
    ${c && c.blocking ? '<p class="small" style="margin-top:10px;color:#9c1a14">Fix the mismatch first: update the details or retake the photo.</p>' : ''}`; }
  if (st === 4) { const p = A.price, d = A.details; body = `<h2>Price it and go live</h2>
    <div class="split" style="margin-top:16px">
      <div class="card"><div class="small muted">Suggested price per day</div><div style="display:flex;align-items:center;gap:10px;margin:6px 0"><span class="h" style="font-size:40px;font-weight:900">€</span><input id="pp" type="number" min="10" max="400" value="${esc(p ? p.base : 45)}" style="font:900 40px Gabarito;width:140px;border:1.5px solid var(--line);border-radius:12px;padding:4px 10px"><span class="muted">/day</span></div>
        <div class="small muted">${p ? esc(p.note) : ''}</div>
        ${p && p.wiesn ? `<div class="banner" style="margin-top:12px"><span class="tag red">Wiesn</span><span class="small">AI sets <b>${eur(p.wiesn)}</b>/day for 18 Sep–3 Oct 2027 automatically.</span></div>` : ''}</div>
      <div style="display:grid;gap:10px">
        <label class="toggle"><input type="checkbox" id="o1" ${S.add.opts.delivery ? 'checked' : ''}><span><b>I can deliver within 2 km</b><br><span class="small muted">Drivers pay €12, you bring the car to them.</span></span></label>
        <label class="toggle"><input type="checkbox" id="o2" ${S.add.opts.handsOff ? 'checked' : ''}><span><b>SIXT Hands-off when I'm away</b><br><span class="small muted">SIXT does handover, cleaning and support. You keep 55%.</span></span></label>
        <div class="seg" role="group" aria-label="Availability"><button data-av2="weekends" aria-pressed="${S.add.opts.availability === 'weekends'}">Weekends</button><button data-av2="most" aria-pressed="${S.add.opts.availability === 'most'}">Most days</button></div>
      </div>
    </div>
    <div class="card cream" style="margin-top:16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap"><img src="${A.photos[0] ? A.photos[0].url : ''}" alt="" style="width:120px;aspect-ratio:4/3;object-fit:cover;border-radius:12px"><div><b class="h" style="font-size:20px">${esc(d.title)}</b><div class="small muted">${esc(d.colour)} · ${esc(d.year)} · ${esc(d.seats)} seats · ${esc(d.area)}</div></div></div>
    <div class="ctrls" style="margin-top:20px"><button class="btn line" id="b4">Back</button><button class="btn gold" id="pub">Publish listing</button></div>`; }
  return `<div class="wrap"><section style="max-width:880px">${head}${body}</section></div>`;
};
function checkView(c) {
  const r = c.res || {}, v = r.verdict || 'unclear';
  const V2 = { match: ['ok', 'Photos match your description'], mismatch: ['red', "Photos don't match your description"], unclear: ['', 'Could not confirm the photos'] }[v] || ['', 'Checked'];
  return `<div class="check">
    <div class="verdict"><span class="tag ${V2[0]}">${esc(v)}</span><div><div class="h">${esc(V2[1])}</div><div class="small muted">${esc(c.label)}${r.confidence != null ? ` · confidence ${Math.round(r.confidence * 100)}%` : ''}${r.detected ? ` · AI sees: ${esc([r.detected.colour, r.detected.type, r.detected.make_model_guess].filter(Boolean).join(', '))}` : ''}</div></div></div>
    ${(r.issues || []).length ? `<ul class="issues">${r.issues.map(i => `<li><span class="tag ${i.severity === 'high' ? 'red' : ''}" style="padding:2px 8px">${esc(i.severity || 'low')}</span><span><b>${esc(({ plate: 'Licence plate visible', damage: 'Damage', lighting: 'Lighting', blur: 'Blurry photo', mismatch: 'Mismatch', people: 'Person in photo' }[i.kind]) || 'Note')}</b>: ${esc(i.note)}</span></li>`).join('')}</ul>` : '<p class="muted">No issues found.</p>'}
    ${r.suggested_title || r.suggested_description ? `<div class="aibox"><b class="h" style="font-size:17px">AI wrote this for you</b><div><b>${esc(r.suggested_title || '')}</b></div><div class="small">${esc(r.suggested_description || '')}</div><div class="ctrls"><button class="btn sm ink" id="use">Use it</button>${v === 'mismatch' && r.detected ? '<button class="btn sm line" id="fix">Update details to what AI saw</button>' : ''}</div></div>` : ''}
  </div>`;
}
function bindAdd() {
  const A = S.add;
  if (A.step === 1) {
    const addFiles = fs => { for (const f of fs) A.photos.push({ file: f, url: URL.createObjectURL(f) }); A.check = null; render(); };
    $('#ph').onchange = e => addFiles(e.target.files);
    $$('[data-demo]').forEach(b => b.onclick = async () => { const blob = await (await fetch(b.dataset.demo)).blob(); addFiles([blob]); });
    $$('[data-rm]').forEach(b => b.onclick = () => { A.photos.splice(+b.dataset.rm, 1); A.check = null; render(); });
    $('#n1').onclick = () => { A.step = 2; render(); };
  }
  if (A.step === 2) {
    const save = () => { const f = new FormData($('#df')); for (const [k, v] of f.entries()) A.details[k] = v; A.details.year = +A.details.year; A.details.seats = +A.details.seats; };
    $('#b2').onclick = () => { save(); A.step = 1; render(); };
    $('#n2').onclick = () => { save(); if (!A.details.title) return; A.step = 3; A.check = null; render(); runListingCheck(); };
  }
  if (A.step === 3) {
    $('#b3').onclick = () => { A.step = 2; render(); };
    $('#r3').onclick = () => { A.step = 1; render(); };
    $('#a3').onclick = () => runListingCheck();
    $('#n3').onclick = () => { A.step = 4; render(); suggestPrice(); };
    const u = $('#use'); if (u) u.onclick = () => { const r = A.check.res; if (r.suggested_title) A.details.title = r.suggested_title.slice(0, 40); if (r.suggested_description) A.details.desc = r.suggested_description; toast('Title and description updated.'); };
    const fx = $('#fix'); if (fx) fx.onclick = () => { const r = A.check.res; if (r.detected.colour) A.details.colour = cap(r.detected.colour); if (r.suggested_segment) A.details.seg = r.suggested_segment; if (r.suggested_title) A.details.title = r.suggested_title.slice(0, 40); A.step = 2; render(); toast('Details updated from the photo. Check them, then run the AI check again.'); };
  }
  if (A.step === 4) {
    $('#b4').onclick = () => { A.step = 3; render(); };
    $('#o1').onchange = e => A.opts.delivery = e.target.checked;
    $('#o2').onchange = e => A.opts.handsOff = e.target.checked;
    $$('[data-av2]').forEach(b => b.onclick = () => { A.opts.availability = b.dataset.av2; $$('[data-av2]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $('#pub').onclick = publish;
  }
}
const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
async function runListingCheck() {
  const A = S.add;
  OV.load('Checking your photos…', 'AI compares the photos with your description');
  try {
    const shr = await Promise.all(A.photos.slice(0, 4).map(p => shrink(p.file, 1024)));
    await AI.init();
    if (AI.provider === 'offline' || !AI.images) {
      // offline: honest, limited check
      const dark = shr.some(s => s.brightness < 75);
      A.check = { label: AI.provider === 'offline' ? 'Offline check (brightness only)' : 'Photo AI not available here', res: { verdict: 'unclear', issues: dark ? [{ kind: 'lighting', severity: 'medium', note: 'The photo is dark. Shoot outside in daylight.' }] : [], detected: null }, blocking: false };
      OV.hide(); render(); return;
    }
    const d = A.details;
    const res = await AI.askJSON(`You are Nabo's listing checker for peer-to-peer car rental in Munich. A host uploaded ${shr.length} photo(s) of their car and wrote this:
${JSON.stringify({ type: SEG_LABEL[d.seg], title: d.title, make_model: d.make, colour: d.colour, year: d.year, seats: d.seats, fuel: d.fuel, description: d.desc })}
Check the photos against the text: vehicle type and body style, colour, make/model if obvious, seats. Also flag: readable licence plate (privacy, ask to cover it), visible damage, dark or blurry photos, people in the photo, cluttered interior.
Verdict "mismatch" if the vehicle type or colour clearly differs from the text.
Return JSON {"verdict":"match|mismatch|unclear","confidence":0..1,"detected":{"type":"short","colour":"short","make_model_guess":"short or empty"},"issues":[{"kind":"plate|damage|lighting|blur|mismatch|people|other","severity":"high|medium|low","note":"one short sentence telling the host what to do"}],"suggested_title":"max 40 chars, based on what you SEE","suggested_description":"max 240 chars, friendly and specific to what you see","suggested_segment":"everyday|electric|family|group|camper|utility|classic"}`, { images: shr.map(s => s.blob), tier: 'default' });
    A.check = { res, label: AI.label(), blocking: res.verdict === 'mismatch' };
    OV.hide(); render();
  } catch (e) { const [m, s] = aiErr(e); OV.error(m, s, runListingCheck); }
}
async function suggestPrice() {
  const A = S.add, d = A.details;
  const car = { id: 'draft', title: d.title, seg: d.seg, seats: d.seats, fuel: d.fuel, year: d.year, area: d.area, feats: [], price: ({ everyday: 39, electric: 45, family: 55, group: 89, camper: 115, utility: 69, classic: 139 })[d.seg] || 45 };
  const base = radar(car, {}).eventCards.find(x => x.ev.id === 'wiesn');
  A.price = { base: car.price, wiesn: base.price, note: 'Baseline for this type of car in ' + d.area + '.' };
  render();
  try {
    const out = await tunePricing(car, { silent: true });
    if (out && S.add.step === 4) { A.price = { base: out.ov.base, wiesn: out.ov.events.wiesn || base.price, note: out.insight || '' }; render(); }
  } catch (e) { /* keep baseline */ }
}
async function publish() {
  const A = S.add, d = A.details; const price = +$('#pp').value || 45;
  OV.load('Publishing…', `Putting your ${d.title.toLowerCase()} on the map in ${d.area}`);
  let img = 'img/car-estate.jpg';
  try { const s = await shrink(A.photos[0].file, 640); img = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(s.blob); }); } catch (e) {}
  const id = 'm' + Date.now().toString(36);
  const car = { id, title: d.title, seg: d.seg, img, color: d.colour, year: d.year, seats: d.seats, fuel: d.fuel, gear: d.gear, area: d.area, walk: 2 + Math.floor(Math.random() * 8), price, host: 'You', pickup: ['keyless'], delivery: A.opts.delivery, handsOff: A.opts.handsOff, blurb: d.desc, feats: [], wiesnBooked: false, mine: true };
  S.mine.unshift(car); store.set('mine', S.mine.slice(0, 5));
  setTimeout(() => {
    OV.hide(); S.add = { step: 1, photos: [], details: { ...A.details }, check: null, price: null, opts: A.opts }; S.radar.carId = id; S.radar.ai = null;
    location.hash = 'car-' + id; toast(`<b>Published.</b>&nbsp;Drivers in ${esc(d.area)} can book it now.`);
  }, 1300);
}

/* ---------- router ---------- */
function render() {
  const h = (location.hash || '#home').slice(1);
  const [name, ...rest] = h.split('-'); const id = rest.join('-');
  const r = V[name] ? name : 'home';
  document.body.classList.remove('mapmode', 'mapsel');
  $('#view').innerHTML = V[r](id);
  $$('nav a[data-r]').forEach(a => a.setAttribute('aria-current', a.dataset.r === r ? 'page' : 'false'));
  ({ find: bindFind, car: () => bindCar(id), trip: bindTrip, host: bindHost, add: bindAdd }[r] || (() => {}))();
}
let lastRoute = '';
window.addEventListener('hashchange', () => { render(); const r = location.hash; if (r !== lastRoute) { window.scrollTo(0, 0); $('#view').focus({ preventScroll: true }); } lastRoute = r; });

/* ---------- boot ---------- */
$('#logoSlot').innerHTML = '<img src="img/nabo-wordmark.svg" alt="nabo" height="30" style="height:30px;width:auto;display:block">';
OV.init();
AI.on(p => { const el = $('#aiPill'); el.dataset.p = p; el.querySelector('span').textContent = AI.label(); });
AI.init().then(() => { if ((location.hash || '').startsWith('#find') && AI.sixtLive) loadSixtLive(); });
$('#bell').onclick = () => { const u = upcoming(1)[0]; if (u) push(`${u.name} · in ${u.inDays} days`, `${u.why} Tap to see what your car earns.`); };
render();

/* ---------- PWA: offline cache + "add to home screen" hint ---------- */
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && window.self === window.top) {
  try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
}
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; showPwaHint(); });
function showPwaHint() {
  if (standalone || store.get('pwaHint') || window.self !== window.top || $('.pwa')) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!ios && !installEvt) return;
  const el = document.createElement('div');
  el.className = 'pwa'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Install Nabo');
  el.innerHTML = `<img src="icons/icon-192.png" alt=""><div><b>Add Nabo to your Home Screen</b><span>${ios ? 'In Safari, tap Share, then “Add to Home Screen”.' : 'Opens full screen, like an app.'}</span></div>${ios ? '' : '<button class="go">Install</button>'}<button class="x" aria-label="Close">×</button>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('on'));
  const close = () => { store.set('pwaHint', 1); el.remove(); };
  el.querySelector('.x').onclick = close;
  const go = el.querySelector('.go');
  if (go) go.onclick = async () => { installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; close(); };
}
setTimeout(showPwaHint, 2500);
}
