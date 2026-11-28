/* Nabo by SIXT — app (drivers + hosts). Plain JS, hash routes: #home #find #car-<id> #trip #radar #host #add */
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
// no accounts: each device gets a random id, sent with every call to api/data
const UID = store.get('uid', '') || (() => { const v = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join(''); store.set('uid', v); return v; })();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BUSY = D.busyWeekend;
const DEF = { from: '2026-12-05', to: '2026-12-06' };

const S = {
  q: { area: 'All Munich', from: DEF.from, to: DEF.to, seg: 'all' },
  ask: null, showMap: false, mapSel: null,
  mine: store.get('mine', []),
  trip: store.get('trip', null),
  past: store.get('past', []),
  chat: store.get('chat', {}),
  add: { step: 1, photos: [], details: { seg: 'family', title: 'Estate car', make: 'VW Passat Variant', colour: 'Grey', year: 2017, seats: 5, fuel: 'Diesel', gear: 'Automatic', area: 'Haidhausen', desc: 'Grey estate with a big boot, parked by the recycling bins on our street. Good for IKEA runs and weekends in the Alps.' }, check: null, price: null, opts: { delivery: true, handsOff: true, availability: 'weekends' } },
  calc: Object.assign({ seg: 'family', year: 2019, area: 'Haidhausen', days: 10, plan: 'self', cars: 1, peaks: true }, store.get('calc', {})),
  calcAI: null,
  pushed: false,
  name: store.get('name', ''), shared: [], dbBooked: {}, host: [], unread: {}, last: {}
};
const all = () => [...S.mine, ...S.shared, ...D.listings];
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
function push(title, body, ms = 6500, to = 'host') {
  const p = $('#push');
  p.innerHTML = `<img src="img/nabo-app-icon.svg" alt="" width="44" height="44"><div><div style="display:flex;justify-content:space-between;gap:8px"><b class="h" style="font-size:16px">${esc(title)}</b><span class="small muted">now</span></div><div class="small" style="margin-top:2px">${esc(body)}</div></div>`;
  p.classList.add('on'); clearTimeout(p._h); p._h = setTimeout(() => p.classList.remove('on'), ms);
  p.onclick = () => { p.classList.remove('on'); location.hash = to; };
}
function aiErr(e) {
  if (e && e.code === 'offline') return ['AI is not connected in this view', 'Open nabo-by-sixt.vercel.app, where Nabo talks to the SIXT LLM Gateway.'];
  if (e && e.code === 'not_granted') return ['AI permission was declined', 'Allow Nabo to ask Claude, then try again.'];
  if (e && e.code === 'rate_limited') return ['AI is busy right now', 'Wait a few seconds, then try again.'];
  if (e && e.code === 'parse') return ['The AI answer came back garbled', 'Try again. If it repeats, the model may be overloaded.'];
  return ['Something broke on the way', (e && e.message) || 'Try again.'];
}
const whenTxt = e => e.inDays === 0 ? 'now on' : `in ${e.inDays} days`;

/* ---------- availability ---------- */
const overlap = (f, t, a, b) => d0(f) <= d0(b) && d0(t) >= d0(a);
const available = c => !c.paused && ![...(c.booked || []), ...(S.dbBooked[c.id] || [])].some(([a, b]) => overlap(S.q.from, S.q.to, a, b));
const busyOn = () => overlap(S.q.from, S.q.to, BUSY.from, BUSY.to);
function days(f, t) { return Math.max(1, Math.round((d0(t) - d0(f)) / 86400000) + 1); }
const code = p => p + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();

/* ---------- shared backend: listings, bookings and chats in Upstash Redis via api/data (falls back to this browser) ---------- */
const DB = {
  on: false, busy: false,
  async call(op, data = {}) {
    const r = await fetch('api/data', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, uid: UID, ...data }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Server error ' + r.status), { status: r.status, code: j.code || 'db' });
    return j;
  },
  async sync() { if (!this.on || this.busy) return; this.busy = true; try { applyState(await this.call('state')); } catch (e) {} finally { this.busy = false; } }
};
let firstSync = true, chatOpen = null;
const snap = () => JSON.stringify([S.shared.map(c => c.id + c.paused), S.mine.map(c => c.id + c.paused), S.dbBooked, S.host.map(b => b.code + b.status + b.stage), S.trip && [S.trip.code, S.trip.status, S.trip.stage], S.past.map(p => p.code + p.rating)]);
function applyState(j) {
  const before = snap(), prevHost = new Set(S.host.map(b => b.code)), prevUnread = S.unread;
  S.mine = (j.listings || []).filter(c => c.owner === UID).map(c => ({ ...c, mine: true, hostName: c.host, host: 'You' }));
  S.shared = (j.listings || []).filter(c => c.owner !== UID);
  S.dbBooked = j.booked || {}; S.host = j.host || []; S.unread = j.unread || {}; S.last = j.last || {};
  const trips = j.trips || [], act = trips.find(b => b.status === 'confirmed');
  if (act) S.trip = { ...act }; else if (S.trip && S.trip.code && trips.some(b => b.code === S.trip.code)) S.trip = null;
  store.set('trip', S.trip);
  const done = trips.filter(b => b.status === 'done').map(b => ({ code: b.code, carId: b.carId, title: b.title, host: b.hostName, from: b.from, to: b.to, total: b.total, rating: b.rating, justDone: S.past.some(p => p.code === b.code && p.justDone) }));
  if (done.length) { S.past = done; store.set('past', S.past); }
  if (!firstSync) {
    S.host.filter(b => !prevHost.has(b.code) && b.status === 'confirmed').forEach(b => push('New booking', `${b.driverName} booked your ${b.title} for ${fmtD(b.from)}–${fmtD(b.to)}.`, 8000, 'host'));
    for (const [k, n] of Object.entries(S.unread)) if (n > (prevUnread[k] || 0) && !(chatOpen && chatOpen.key === k) && S.last[k]) push(k.startsWith('host:') ? 'New message from a driver' : 'New message from your host', S.last[k].text, 7000, k.startsWith('host:') ? 'host' : 'trip');
  }
  firstSync = false;
  if (snap() !== before) softRender(); else badges();
}
// re-render only when it cannot interrupt the user
function softRender() {
  const r = (location.hash || '#home').slice(1).split('-')[0], a = document.activeElement;
  if (r === 'add' || r === 'radar' || chatOpen || $('#overlay').classList.contains('on') || (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName))) return badges();
  const y = window.scrollY; render(); window.scrollTo(0, y);
}
function badges() {
  const t = S.trip, b = $('#msgBtn'); if (b && t) { const n = S.unread['driver:' + t.code] || 0, d = $('.dot', b); if (n && !d) b.insertAdjacentHTML('beforeend', `<span class="dot">${n}</span>`); else if (d) { if (n) d.textContent = n; else d.remove(); } }
  $$('[data-chat]').forEach(x => { const n = S.unread['host:' + x.dataset.chat] || 0, d = $('.dot', x); if (n && !d) x.insertAdjacentHTML('beforeend', `<span class="dot">${n}</span>`); else if (d && !n) d.remove(); });
}
async function book(x) {
  if (DB.on) {
    try { const j = await DB.call('book', { name: S.name, booking: x }); S.trip = { ...j.booking }; store.set('trip', S.trip); DB.sync(); return true; }
    catch (e) { if (e.status === 409) { OV.error(e.message, 'Pick other dates or another car.'); DB.sync(); return false; } }
  }
  S.trip = { ...x, code: code(x.type === 'sixt' ? 'SX' : 'NB'), stage: 'booked', status: 'confirmed', local: true }; store.set('trip', S.trip); return true;
}
function tripPatch(patch) {
  const t = S.trip; if (!t) return;
  if (patch.stage) t.stage = patch.stage; if (patch.pickupLog) t.pickupLog = patch.pickupLog; if (patch.returnLog) t.returnLog = patch.returnLog;
  store.set('trip', t);
  if (DB.on && !t.local) DB.call('booking', { code: t.code, patch }).catch(() => {});
}

/* ---------- map: real Munich (© OpenStreetMap contributors), drag + pinch + wheel zoom ---------- */
const MP = D.map;
const merc = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2; };
const MY0 = merc(MP.N), MY1 = merc(MP.S);
const toLatLon = ([x, y]) => { const lon = MP.W + x / MP.w * (MP.E - MP.W); const m = MY0 + y / MP.h * (MY1 - MY0); return [Math.atan(Math.sinh(Math.PI * (1 - 2 * m))) * 180 / Math.PI, lon]; };
function carPos(c) {
  if (c.pos) return c.pos;
  const a = D.areas[c.area] || [1846, 1918]; let h = 7;
  for (const ch of String(c.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return [a[0] + (h % 90) - 45, a[1] + ((h >> 7) % 70) - 20];
}
const dirUrl = p => { const [la, lo] = toLatLon(p); return `https://www.google.com/maps/dir/?api=1&destination=${la.toFixed(5)},${lo.toFixed(5)}&travelmode=walking`; };
function mapHTML(list, opts = {}) {
  const pins = list.map(c => { const on = available(c), [x, y] = carPos(c); return `<button type="button" class="mpin${S.mapSel === c.id ? ' sel' : ''}${on ? '' : ' off'}" data-id="${esc(c.id)}" data-x="${x}" data-y="${y}" aria-label="${esc(c.title)}, ${eur(c.price)} per day, ${esc(c.area)}"><span>${eur(c.price)}</span></button>`; }).join('');
  const labels = Object.entries(D.areas).map(([n, [x, y]]) => `<span class="mlab" data-x="${x}" data-y="${y + 46}">${esc(n)}</span>`).join('')
    + D.landmarks.map(([n, x, y]) => `<span class="mlab lm${n === 'Isar' ? ' water' : ''}" data-x="${x}" data-y="${y}">${esc(n)}</span>`).join('');
  const sixt = opts.sixt ? `<span class="mlab sxp" data-x="${D.sixtBranch.pos[0]}" data-y="${D.sixtBranch.pos[1]}"><b>SIXT</b> Hauptbahnhof</span>` : '';
  const f = opts.focus ? carPos(opts.focus) : null;
  return `<div class="nmap${opts.static ? ' static' : ''}" data-key="${esc(opts.key || 'find')}"${f ? ` data-focus="${f[0]},${f[1]}"` : ''} aria-label="Map of Munich with cars${opts.static ? '' : '. Drag to move, use plus and minus to zoom'}">
    <div class="nm-w"><img src="${MP.img}" alt="" draggable="false" width="${MP.w}" height="${MP.h}"></div>
    <div class="nm-l">${labels}${sixt}</div><div class="nm-p">${pins}</div>
    ${opts.static ? '' : '<div class="nm-c"><button type="button" data-z="1" aria-label="Zoom in">+</button><button type="button" data-z="-1" aria-label="Zoom out">−</button></div>'}
    <a class="nm-a" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div>`;
}
const MV = {};
function initMap(el, opts = {}) {
  if (!el) return;
  const world = $('.nm-w', el), items = $$('[data-x]', el), pins = items.filter(i => i.classList.contains('mpin'));
  const key = el.dataset.key, stat = el.classList.contains('static');
  const focus = el.dataset.focus ? el.dataset.focus.split(',').map(Number) : null;
  let s = 0.3, tx = 0, ty = 0, W = 0, H = 0, ready = false;
  const minS = () => Math.max(W / MP.w, H / MP.h);
  const apply = () => {
    if (!W || !H) return;
    s = Math.min(1.5, Math.max(minS(), s));
    tx = Math.min(0, Math.max(W - MP.w * s, tx)); ty = Math.min(0, Math.max(H - MP.h * s, ty));
    world.style.transform = `translate3d(${tx.toFixed(1)}px,${ty.toFixed(1)}px,0) scale(${s.toFixed(4)})`;
    for (const it of items) it.style.transform = `translate3d(${(it.dataset.x * s + tx).toFixed(1)}px,${(it.dataset.y * s + ty).toFixed(1)}px,0)`;
    el.classList.toggle('far', s < 0.16);
    if (!stat && !focus) MV[key] = { s, cx: (W / 2 - tx) / s, cy: (H / 2 - ty) / s };
  };
  const center = (cx, cy, ns) => { s = Math.min(1.5, Math.max(minS(), ns)); tx = W / 2 - cx * s; ty = H / 2 - cy * s; apply(); };
  const fit = () => {
    const P = (pins.length ? pins : items).map(i => [+i.dataset.x, +i.dataset.y]);
    const xs = P.map(p => p[0]), ys = P.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const ns = Math.min((W - 110) / Math.max(300, x1 - x0), (H - 150) / Math.max(300, y1 - y0), 0.8);
    center((x0 + x1) / 2, (y0 + y1) / 2 - 18 / ns, ns);
  };
  const zoomAt = (f, px, py) => { const ns = Math.min(1.5, Math.max(minS(), s * f)), k = ns / s; tx = px - (px - tx) * k; ty = py - (py - ty) * k; s = ns; apply(); };
  const start = () => {
    W = el.clientWidth; H = el.clientHeight; if (!W || !H) return;
    if (!ready) { ready = true; if (focus) center(focus[0], focus[1], opts.zoom || 0.55); else if (MV[key] && !opts.refit) center(MV[key].cx, MV[key].cy, MV[key].s); else fit(); }
    else if (focus) center(focus[0], focus[1], s); else if (MV[key]) center(MV[key].cx, MV[key].cy, MV[key].s);
  };
  el._map = {
    center, fit, zoomAt, toScreen: (x, y) => [x * s + tx, y * s + ty], W: () => W, H: () => H, s: () => s,
    anim(cb) { el.classList.add('anim'); cb(); clearTimeout(el._at); el._at = setTimeout(() => el.classList.remove('anim'), 360); }
  };
  start();
  if (window.ResizeObserver) new ResizeObserver(start).observe(el);
  if (stat) return;
  const pts = new Map(); let last = null, moved = 0;
  el.addEventListener('pointerdown', e => { if (e.target.closest('button,a')) return; try { el.setPointerCapture(e.pointerId); } catch (x) {} pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) moved = 0; last = null; el.classList.add('drag'); });
  el.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) { const dx = e.clientX - prev[0], dy = e.clientY - prev[1]; moved += Math.abs(dx) + Math.abs(dy); tx += dx; ty += dy; apply(); }
    else if (pts.size === 2) {
      const [a, b] = [...pts.values()], r = el.getBoundingClientRect();
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2 - r.left, my = (a[1] + b[1]) / 2 - r.top;
      if (last) { tx += mx - last.mx; ty += my - last.my; zoomAt(d / last.d, mx, my); }
      last = { d, mx, my }; moved += 20;
    }
  });
  const up = e => { pts.delete(e.pointerId); last = null; if (!pts.size) { el.classList.remove('drag'); el._moved = moved > 6; } };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', e => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  el.addEventListener('dblclick', e => { if (e.target.closest('button,a')) return; const r = el.getBoundingClientRect(); el._map.anim(() => zoomAt(1.8, e.clientX - r.left, e.clientY - r.top)); });
  $$('[data-z]', el).forEach(b => b.onclick = e => { e.stopPropagation(); el._map.anim(() => zoomAt(b.dataset.z > 0 ? 1.6 : 1 / 1.6, W / 2, H / 2)); });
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
const tripFor = (c, f, t, pickup, total) => ({ type: 'nabo', carId: c.id, from: f, to: t, pickup, total, title: c.title, hostName: c.hostName || c.host });
async function quickReserve(c) {
  const f = S.q.from, t = S.q.to;
  OV.load('Reserving…', `Telling ${c.host} you're coming`);
  const [ok] = await Promise.all([book(tripFor(c, f, t, c.pickup.includes('keyless') ? 'keyless' : 'meet', c.price * days(f, t))), sleep(1500)]);
  if (!ok) return;
  S.mapSel = null; S.showMap = false; document.body.classList.remove('mapmode');
  OV.hide(); location.hash = 'trip'; toast(`<b>Reserved.</b>&nbsp;${esc(c.title)} · ${fmtD(f)}`);
}
// pins select a car on the map; the preview card on the map finishes the choice
function bindMap(box) {
  const nm = $('.nmap', box); initMap(nm);
  const select = id => {
    S.mapSel = id; document.body.classList.add('mapsel');
    $$('.mpin', box).forEach(p => p.classList.toggle('sel', p.dataset.id === id));
    const prev = $('.mprev', box); if (prev) prev.remove();
    box.insertAdjacentHTML('beforeend', mapPreview(byId(id)));
    $('#mpx', box).onclick = e => { e.stopPropagation(); S.mapSel = null; document.body.classList.remove('mapsel'); $$('.mpin', box).forEach(p => p.classList.remove('sel')); $('.mprev', box).remove(); };
    const r = $('#mres', box); if (r) r.onclick = () => quickReserve(byId(id));
    // keep the chosen pin visible above the card
    const p = $(`.mpin[data-id="${id}"]`, box), M = nm && nm._map; if (!p || !M) return;
    const card = $('.mprev', box), top = M.H() - (card ? card.offsetHeight : 150) - 28;
    const [sx, sy] = M.toScreen(+p.dataset.x, +p.dataset.y);
    if (sy > top || sy < 70 || sx < 50 || sx > M.W() - 50) M.anim(() => M.center(+p.dataset.x, +p.dataset.y + (M.H() / 2 - top * 0.55) / M.s(), M.s()));
  };
  $$('.mpin', box).forEach(p => { p.onclick = e => { e.stopPropagation(); select(p.dataset.id); }; });
  if (S.mapSel && byId(S.mapSel)) select(S.mapSel);
}

/* ---------- views ---------- */
const V = {};
V.home = () => {
  const up = upcoming(1)[0];
  const hp = [['c1', 64.5, 58], ['c3', 38, 44], ['c8', 76, 84]].map(([id, l, t]) => { const c = byId(id); return `<a class="pin" href="#car-${id}" style="left:${l}%;top:${t}%" aria-label="${esc(c.title)} ${eur(c.price)} per day"><span class="pp"><img src="img/nabo-mark.svg" alt="" width="26" height="26">${eur(c.price)}</span><span class="tip"></span></a>`; }).join('');
  return `<div class="wrap">
  <section class="hero">
    <div>
      <h1>Car rental from the people next door.</h1>
      <p class="lead">Borrow the car parked on your street, or let yours earn while it sits. Insurance, damage handling and 24/7 support come from SIXT.</p>
      <div class="ctas"><a class="btn gold" href="#find">Find a car</a><a class="btn line" href="#radar">What could my car earn?</a></div>
      <p class="small muted" style="margin-top:14px">Nabo is a SIXT company for neighbourhood rentals. Separate app, separate prices.</p>
    </div>
    <div class="pic"><img src="img/street-drone.jpg" alt="Munich street from above with parked cars">${hp}</div>
  </section>
  <section class="split">
    <div class="card cream"><h3>For drivers</h3><ol class="steps">
      <li><b class="n">1</b><div><b>Say what the trip is for.</b><br><span class="muted">Ask Nabo AI matches a car: a pickup for the Christmas tree, nine seats for the office party.</span></div></li>
      <li><b class="n">2</b><div><b>Walk to it.</b><br><span class="muted">Cars are minutes away, not at a station across town.</span></div></li>
      <li><b class="n">3</b><div><b>Unlock with your phone.</b><br><span class="muted">No key handover. A photo check logs the car's condition.</span></div></li></ol></div>
    <div class="card"><h3>For hosts</h3><ol class="steps">
      <li><b class="n">1</b><div><b>Snap your car.</b><br><span class="muted">Nabo AI checks the photos match your description before it goes live.</span></div></li>
      <li><b class="n">2</b><div><b>See what it can earn.</b><br><span class="muted">Earnings Radar prices the Christmas markets, trade fairs and holidays for you.</span></div></li>
      <li><b class="n">3</b><div><b>Away? Hand it to SIXT.</b><br><span class="muted">SIXT Hands-off does handover, cleaning and support.</span></div></li></ol></div>
  </section>
  ${up ? `<section><div class="alertbar"><div><div class="small" style="opacity:.75">Season alert · ${whenTxt(up)}</div><div class="h">${esc(up.name)} · ${fmtD(up.start)}–${fmtD(up.end)}</div><div class="small" style="opacity:.85;margin-top:2px">${esc(up.why)}</div></div><a class="btn gold" href="#radar">See what your car earns</a></div></section>` : ''}
  </div>`;
};

/* ---------- find ---------- */
V.find = () => {
  const base = all().filter(c => S.q.seg === 'all' || c.seg === S.q.seg).filter(c => S.q.area === 'All Munich' || c.area === S.q.area);
  const A = S.ask && S.ask.res, picks = A ? A.picks || [] : null, only = !!(S.ask && S.ask.only);
  let list = base;
  if (A && only) list = picks.map(byId).filter(Boolean);
  else if (A) list = [...base].sort((a, b) => (picks.indexOf(b.id) > -1) - (picks.indexOf(a.id) > -1) || picks.indexOf(a.id) - picks.indexOf(b.id));
  const avail = list.filter(available), booked = list.filter(c => !available(c));
  const busy = busyOn();
  const showSixt = busy || avail.length < 3 || (A && (A.no_fit || A.needSixt));
  const empty = A && only && A.no_fit ? `<div class="card cream"><b>No neighbour car fits this trip.</b><p class="muted" style="margin:6px 0 0">${esc(A.why || '')}</p></div>` : `<div class="card cream"><b>No neighbour cars for this search.</b><p class="muted" style="margin:6px 0 0">Try another area or type, or take a SIXT car below.</p></div>`;
  return `<div class="wrap"><section style="padding-bottom:12px">
    <form class="searchbar" id="sf" role="search">
      <label>Where<select id="qa">${['All Munich', ...Object.keys(D.areas)].map(a => `<option ${a === S.q.area ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
      <label>From<input type="date" id="qf" value="${esc(S.q.from)}" min="${D.today}"></label>
      <label>To<input type="date" id="qt" value="${esc(S.q.to)}" min="${D.today}"></label>
      <button class="btn gold go" type="submit">Search</button>
    </form>
    <form class="ask" id="af"><div class="in"><svg viewBox="0 0 24 24" fill="none" stroke="#C26A00" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.7L18.5 9l-4.7 1.8L12 15.5l-1.8-4.7L5.5 9l4.7-1.3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>
      <label class="vh" for="ai-q">What is the trip for?</label><input id="ai-q" placeholder="What's the trip? e.g. bringing a Christmas tree home, Christkindlmarkt with 7 friends" value="${esc(S.ask ? S.ask.q : '')}" autocomplete="off"></div>
      <button class="btn ink" type="submit">Ask Nabo AI</button></form>
    ${A ? askBox() : ''}
    <div class="chips" role="group" aria-label="Car type">${D.segments.map(s => `<button class="chip" data-seg="${s.id}" aria-pressed="${!only && S.q.seg === s.id}">${esc(s.label)}</button>`).join('')}
      <button class="chip xm" id="busyTry" aria-pressed="${busy}">Christmas market weekend</button></div>
    ${busy ? `<div class="banner"><span class="tag red">Christkindlmarkt</span><div><b>${all().filter(c => !available(c)).length} of ${all().length} neighbour cars are booked for ${fmtD(BUSY.from)}–${fmtD(BUSY.to)}.</b> <span class="muted">${esc(BUSY.note)}. SIXT covers the gap below.</span></div></div>` : ''}
  </section>
  <div class="results">
    <div>
      <p class="muted small" style="margin:0 0 12px">${avail.length} car${avail.length === 1 ? '' : 's'} available · ${fmtD(S.q.from)}–${fmtD(S.q.to)}${S.q.area !== 'All Munich' ? ' · ' + esc(S.q.area) : ''}${A && only ? ' · matching your trip' : ''}</p>
      <div class="grid">${avail.map(c => carCard(c, picks)).join('') || empty}</div>
      ${booked.length ? `<h3 style="margin:28px 0 12px">Booked for these dates</h3><div class="grid">${booked.map(c => carCard(c)).join('')}</div>` : ''}
      ${showSixt ? sixtBlock(A && A.segment) : ''}
    </div>
    <div class="mapbox ${S.showMap ? 'show' : ''}" id="map">${mapHTML(list, { key: 'find', sixt: showSixt })}</div>
  </div>
  <button class="btn ink maptoggle" id="mt">${S.showMap ? 'Show list' : 'Show map'}</button>
  </div>`;
};
function askBox() {
  const A = S.ask.res, pc = (A.picks || []).map(byId).filter(Boolean);
  const head = A.no_fit ? 'No neighbour car fits this trip' : esc(SEG_LABEL[A.segment] || 'Suggested cars') + (A.seats_needed > 2 ? ` · for ${esc(A.seats_needed)} people` : '');
  return `<div class="aibox" role="status">
    <div class="aih"><b class="h">${head}</b><span class="ai-pill" data-p="${esc(S.ask.provider)}"><i></i>${esc(S.ask.label)}</span></div>
    <div>${esc(A.why || '')}</div>${A.tip ? `<div class="small muted">Tip: ${esc(A.tip)}</div>` : ''}
    ${pc.length ? `<div class="picks">${pc.map((c, i) => `<a class="pick" href="#car-${esc(c.id)}"><img src="${esc(c.img)}" alt=""><span class="pt"><b>${esc(c.title)}</b><span class="small muted">${eur(c.price)}/day · ${esc(c.area)}${available(c) ? '' : ' · booked'}</span></span>${i === 0 && !A.no_fit ? '<span class="tag gold">Best match</span>' : ''}</a>`).join('')}</div>` : ''}
    <div class="ctrls">${pc.length ? `<button class="btn sm ${S.ask.only ? 'ink' : 'line'}" id="aonly" type="button" aria-pressed="${S.ask.only}">${S.ask.only ? `Showing ${pc.length === 1 ? 'this car' : 'these ' + pc.length} only` : 'Show only these'}</button>` : ''}<button class="btn sm ghost" id="aclear" type="button">${S.ask.only ? 'Show all cars' : 'Clear'}</button></div></div>`;
}
function carCard(c, picks) {
  const on = available(c), top = picks && picks.indexOf(c.id) === 0;
  const tag = c.paused ? '<span class="tag">Paused</span>' : !on ? '<span class="tag red">Booked these dates</span>' : top ? '<span class="tag gold">Best match</span>' : c.mine ? '<span class="tag ink">Your car</span>' : c.seats >= 9 ? '<span class="tag">9 seats</span>' : c.pickup.includes('keyless') ? '<span class="tag">Keyless</span>' : '';
  return `<a class="car ${on ? '' : 'dim'}" href="#car-${esc(c.id)}"><div class="ph"><img src="${esc(c.img)}" alt="${esc(c.color + ' ' + c.title)}" loading="lazy">${tag}</div>
    <div class="row"><span>${esc(c.title)}</span><span class="pr">${eur(c.price)}<span class="muted" style="font-weight:500">/day</span></span></div>
    <div class="meta">${esc(c.host)} · ${esc(c.area)} · ${esc(c.walk)} min walk</div></a>`;
}
const sixtKey = () => `${S.q.from}|${S.q.to}`;
function sixtLiveLine() {
  const L = S.sixt && S.sixt.key === sixtKey() ? S.sixt : null;
  return L ? `<i></i><span><b>Live from the SIXT API:</b> ${L.count} cars free at ${esc(L.branch)} for ${fmtD(S.q.from)}–${fmtD(S.q.to)}, e.g. ${esc(L.models.slice(0, 3).join(', '))}.</span>` : '';
}
function sixtBlock(focusSeg) {
  let offers = D.sixtOffers; const seg = focusSeg || (S.q.seg !== 'all' ? S.q.seg : null);
  if (seg && offers.some(o => o.seg === seg)) offers = [...offers.filter(o => o.seg === seg), ...offers.filter(o => o.seg !== seg)];
  else offers = ['s2', 's5', 's6', 's3'].map(id => D.sixtOffers.find(o => o.id === id));
  const live = sixtLiveLine();
  return `<section class="sixtx" aria-label="SIXT cars nearby">
    <div class="sx-top"><span class="sx-word">SIXT</span><span class="sx-sub">München Hauptbahnhof · open 24/7</span></div>
    <h3>Not enough neighbour cars? Take a SIXT.</h3>
    <p class="sx-lead">Premium fleet, booked in the same app, paid at pickup.</p>
    <div class="sx-live" id="sixtLive" ${live ? '' : 'hidden'}>${live}</div>
    <div class="sx-list">${offers.slice(0, 4).map(o => `<div class="sx-o"><span class="sx-cls">${esc(o.cls)} · ${o.seats} seats</span><b class="sx-m">${esc(o.model)}</b><span class="sx-sim">or similar</span><div class="sx-p"><b>${eur(o.price)}</b><span>/day</span></div><button class="sx-btn" type="button" data-sixt="${o.id}">Reserve</button></div>`).join('')}</div>
    <p class="sx-note">Indicative SIXT prices for a December weekend. Live price and availability on <a href="https://www.sixt.de" target="_blank" rel="noopener">sixt.de</a>.</p>
  </section>`;
}
function bindFind() {
  $('#sf').onsubmit = e => { e.preventDefault(); S.q.area = $('#qa').value; S.q.from = $('#qf').value || S.q.from; S.q.to = $('#qt').value || S.q.to; if (d0(S.q.to) < d0(S.q.from)) S.q.to = S.q.from; MV.find = null; render(); };
  $$('[data-seg]').forEach(b => b.onclick = () => { S.q.seg = b.dataset.seg; if (S.ask) S.ask.only = false; MV.find = null; render(); });
  $('#busyTry').onclick = () => { if (busyOn()) { S.q.from = DEF.from; S.q.to = DEF.to; } else { S.q.from = BUSY.from; S.q.to = BUSY.to; } render(); };
  $('#af').onsubmit = e => { e.preventDefault(); askNabo($('#ai-q').value.trim()); };
  const ac = $('#aclear'); if (ac) ac.onclick = () => { if (S.ask && S.ask.only) { S.ask.only = false; } else { S.ask = null; S.q.seg = 'all'; } MV.find = null; render(); };
  const ao = $('#aonly'); if (ao) ao.onclick = () => { S.ask.only = !S.ask.only; MV.find = null; render(); };
  $('#mt').onclick = () => { S.showMap = !S.showMap; if (!S.showMap) S.mapSel = null; render(); };
  document.body.classList.toggle('mapmode', !!S.showMap && matchMedia('(max-width:980px)').matches);
  bindMap($('#map'));
  $$('[data-sixt]').forEach(b => b.onclick = () => sixtReserve(b.dataset.sixt));
  if (AI.sixtLive) loadSixtLive();
}
async function loadSixtLive() {
  const key = sixtKey(); if ((S.sixt && S.sixt.key === key) || S.sixtLoading === key) return; S.sixtLoading = key;
  try {
    const r = await fetch(`api/sixt/offers?from=${encodeURIComponent(S.q.from)}&to=${encodeURIComponent(S.q.to)}&q=${encodeURIComponent('München Hauptbahnhof')}`);
    if (!r.ok) return; const j = await r.json(); if (!j.offers || !j.offers.length) return;
    // stage prices are test values, so we show which real models are free, not their price
    S.sixt = { key, count: j.offers.length, branch: j.offers[0].branch || 'Munich Central Station', models: [...new Set(j.offers.map(o => String(o.title).replace(/\s*\/.*$/, '')))] };
    const box = $('#sixtLive'); if (box && key === sixtKey()) { box.innerHTML = sixtLiveLine(); box.hidden = false; }
  } catch (e) {} finally { if (S.sixtLoading === key) S.sixtLoading = null; }
}
function sixtReserve(id) {
  const o = D.sixtOffers.find(x => x.id === id), f = S.q.from, t = S.q.to;
  OV.load('Reserving with SIXT…', `${o.model} or similar · ${D.sixtBranch.name}`);
  Promise.all([book({ type: 'sixt', offerId: id, from: f, to: t, total: o.price * days(f, t), title: o.model + ' or similar', hostName: 'SIXT' }), sleep(1400)]).then(([ok]) => {
    if (!ok) return; OV.hide(); location.hash = 'trip'; toast(`<b>Reserved with SIXT.</b>&nbsp;${esc(o.model)} or similar, pay at pickup.`);
  });
}

/* ---------- Ask Nabo ---------- */
async function askNabo(q) {
  if (!q) { $('#ai-q').focus(); return; }
  const row = c => ({ id: c.id, title: c.title, seg: c.seg, seats: c.seats, fuel: c.fuel, gear: c.gear, area: c.area, price: c.price, feats: c.feats });
  const free = all().filter(available).map(row), taken = all().filter(c => !available(c)).map(c => c.title);
  const prompt = `You are Nabo, a car-rental assistant for neighbourhood car sharing in Munich. A driver describes a trip. Choose the best cars.
Trip: "${q.replace(/"/g, "'")}"
Dates: ${S.q.from} to ${S.q.to}
Cars free on these dates: ${JSON.stringify(free)}
Booked on these dates (never pick these): ${JSON.stringify(taken)}
Rules: count the people (the driver counts too, "7 friends" means 8 people). The biggest car seats 9. Only pick free cars that fit everyone. If nothing fits, return no picks and say so plainly. Never mention ids in the text.
Return JSON {"segment":"everyday|electric|family|group|camper|utility|classic","seats_needed":number,"picks":["id",...up to 3, best first],"why":"one or two short plain sentences naming the key reason","tip":"one short practical tip for this trip"}`;
  OV.load('Asking Nabo…', 'Matching your trip to cars nearby');
  try {
    const res = fixAsk(q, await AI.askJSON(prompt, { tier: 'quick' }));
    S.ask = { q, res, provider: AI.provider, label: AI.label(), only: true }; S.q.seg = 'all'; MV.find = null;
    OV.hide(); render();
  } catch (e) {
    if (e.code === 'offline') { S.ask = { q, res: fixAsk(q, ruleAsk(q)), provider: 'offline', label: 'Offline rules', only: true }; S.q.seg = 'all'; OV.hide(); render(); return; }
    const [m, s] = aiErr(e); OV.error(m, s, () => askNabo(q));
  }
}
// keep the answer honest: everyone must fit, and very large groups get a plain "no"
function fixAsk(q, res) {
  res = res || {}; const t = q.toLowerCase();
  const m = t.match(/(\d+)\s*(friends|people|persons|of us|kişi|kisi|leute|personen|guests|colleagues|kids|children)/);
  let n = +res.seats_needed || 0; if (m) n = Math.max(n, +m[1] + (/friends|colleagues|guests/.test(m[2]) ? 1 : 0));
  const maxSeats = Math.max(...all().map(c => c.seats));
  res.picks = (res.picks || []).filter(id => byId(id));
  res.no_fit = false; res.needSixt = false;
  if (n > maxSeats) {
    res.seats_needed = n; res.segment = 'group';
    if (n <= maxSeats * 2) { res.picks = all().filter(c => c.seats >= maxSeats).map(c => c.id); res.needSixt = true; res.why = `${n} people need two big cars. Take the ${maxSeats}-seat minibus and add a SIXT VW Caravelle (9 seats) from the list below.`; res.tip = 'Two drivers needed. Meet at one pickup point and drive in convoy.'; }
    else { res.no_fit = true; res.picks = []; res.why = `${n} people is a coach trip. No car on Nabo seats more than ${maxSeats}.`; res.tip = `You would need ${Math.ceil(n / maxSeats)} minibuses. A coach company is simpler and cheaper.`; }
    return res;
  }
  if (n) res.picks = res.picks.filter(id => byId(id).seats >= n);
  if (!res.picks.length) res.picks = all().filter(c => c.seg === res.segment && c.seats >= (n || 1)).map(c => c.id).slice(0, 3);
  if (!res.picks.length) res.picks = all().filter(c => c.seats >= (n || 1)).sort((a, b) => a.seats - b.seats).map(c => c.id).slice(0, 2);
  if (!res.picks.length) { res.no_fit = true; res.why = res.why || 'No neighbour car fits this trip.'; }
  res.picks = [...res.picks.filter(id => available(byId(id))), ...res.picks.filter(id => !available(byId(id)))].slice(0, 3);
  return res;
}
function ruleAsk(q) {
  const t = q.toLowerCase(); const n = (t.match(/(\d+)\s*(friends|people|persons|of us|kişi|leute)/) || [])[1];
  const R = (segment, why, tip, seats) => ({ segment, why, tip, seats_needed: seats, picks: all().filter(c => c.seg === segment).map(c => c.id).slice(0, 3) });
  if (/tree|baum|tanne|christmas tree/.test(t)) return R('utility', 'A Christmas tree rides best on an open load bed or in a van.', 'Bring a blanket for the needles.', 2);
  if (/sofa|move|moving|ikea|furniture|umzug|boxes/.test(t)) return R('utility', 'You need load space: a pickup or a cargo van.', 'Ask the host for straps and blankets.', 2);
  if (/wiesn|oktoberfest|christkindl|market|markt|tollwood|team|group|friends|party|stag|bachelor/.test(t) || (n && +n >= 5)) return R('group', 'A group this size fits in one 9-seat minibus.', 'Pick a sober driver; parking near the markets is scarce.', n ? +n + (/friends|colleagues/.test(t) ? 1 : 0) : 8);
  if (/camp|lake|see|alps|berge|road trip|festival/.test(t)) return R('camper', 'A camper lets you sleep by the lake instead of booking a hotel.', 'Check overnight parking rules at the lake.', 2);
  if (/wedding|hochzeit|classic|oldtimer|date/.test(t)) return R('classic', 'A classic makes the day; the host gives a short intro.', 'Book the host intro 15 minutes before pickup.', 2);
  if (/ski|garmisch|snow|winter/.test(t)) return R('family', 'All-wheel drive and winter tyres for the mountains.', 'Ask for the ski rack.', 4);
  return R('everyday', 'A compact car nearby covers most city trips.', 'Keyless cars are the fastest pickup.', 2);
}

/* ---------- car ---------- */
V.car = id => {
  const c = byId(id); if (!c) return `<div class="wrap"><section><h2>Car not found</h2><p class="muted">It may have been removed. <a href="#find">Back to search</a></p></section></div>`;
  const on = available(c);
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
        <div>${ico('camera')}<span><b>Photo check at pickup and return.</b> <span class="muted">Nabo AI logs the condition so nobody argues about scratches.</span></span></div>
      </div>
      <h3 style="margin-top:26px">Where it's parked</h3>
      <div class="mapbox mini">${mapHTML([c], { key: 'car', focus: c, static: true })}</div>
      <p class="small muted" style="margin-top:8px">${esc(c.area)}, ${esc(c.walk)} min walk. The exact spot is shared after booking. <a href="${dirUrl(carPos(c))}" target="_blank" rel="noopener">Open in Google Maps</a></p>
    </div>
    <aside class="book" aria-label="Book this car">
      <div><span class="price">${eur(c.price)}</span><span class="muted"> / day</span></div>
      <div class="dates"><label>From<input type="date" id="bf" value="${esc(S.q.from)}" min="${D.today}"></label><label>To<input type="date" id="bt" value="${esc(S.q.to)}" min="${D.today}"></label></div>
      <div id="bkd">${on ? '' : bookedNote()}</div>
      <fieldset style="border:0;padding:0;margin:0;display:grid;gap:8px"><legend class="small" style="font-weight:700;margin-bottom:6px">Pickup</legend>
        ${c.pickup.includes('keyless') ? opt('keyless', 'Keyless at the car', `${c.walk} min walk, unlock with your phone`, 0, true) : ''}
        ${c.pickup.includes('meet') ? opt('meet', `Meet ${c.host}`, 'Quick hello and key handover', 0, !c.pickup.includes('keyless')) : ''}
        ${c.delivery ? opt('deliver', 'Delivered to your door', `${c.host === 'You' ? 'You deliver' : c.host + ' brings it'} within 2 km`, 12, false) : ''}
      </fieldset>
      <label class="nm">Your first name<input id="bn" value="${esc(S.name)}" autocomplete="given-name" maxlength="30" placeholder="So ${esc(c.host)} knows who is coming"></label>
      <div class="sum" id="sum"></div>
      <button class="btn gold" id="reserve" ${on ? '' : 'disabled'}>Reserve · pay at pickup</button>
      <p class="small muted" style="text-align:center">No checkout. You only pay when you pick up the car. Free cancellation until pickup.</p>
    </aside>
  </div></section></div>`;
  function opt(v, t, s, p, chk) { return `<label class="opt"><input type="radio" name="pu" value="${v}" data-p="${p}" ${chk ? 'checked' : ''}><span><b>${esc(t)}</b><br><span class="small muted">${esc(s)}</span></span><span class="small">${p ? '+' + eur(p) : 'Free'}</span></label>`; }
};
const bookedNote = () => `<div class="banner" style="margin:0"><span class="tag red">Booked</span><span class="small">Booked for these dates. Pick other dates or a SIXT car.</span></div>`;
function bindCar(id) {
  const c = byId(id); if (!c) return; initMap($('.nmap'), { zoom: 0.6 });
  const upd = () => {
    const f = $('#bf').value, t = $('#bt').value, n = days(f, t), pu = $('input[name=pu]:checked'), extra = pu ? +pu.dataset.p : 0;
    $('#sum').innerHTML = `<div><span>${eur(c.price)} × ${n} day${n > 1 ? 's' : ''}</span><span>${eur(c.price * n)}</span></div>${extra ? `<div><span>Delivery</span><span>${eur(extra)}</span></div>` : ''}<div><span>Insurance by SIXT</span><span>Included</span></div><div class="tot"><span>Total</span><span>${eur(c.price * n + extra)}</span></div>`;
  };
  $$('#bf,#bt,input[name=pu]').forEach(x => x.onchange = () => { S.q.from = $('#bf').value; S.q.to = $('#bt').value; upd(); const on = available(c); $('#reserve').disabled = !on; $('#bkd').innerHTML = on ? '' : bookedNote(); });
  upd();
  $('#reserve').onclick = async () => {
    const f = $('#bf').value, t = $('#bt').value, n = days(f, t), pu = $('input[name=pu]:checked');
    const nm = $('#bn').value.trim(); if (nm) { S.name = nm; store.set('name', nm); }
    OV.load('Reserving…', `Telling ${c.host} you're coming`);
    const [ok] = await Promise.all([book(tripFor(c, f, t, pu ? pu.value : 'meet', c.price * n + (pu ? +pu.dataset.p : 0))), sleep(1500)]);
    if (!ok) return;
    OV.hide(); location.hash = 'trip'; toast(`<b>Reserved.</b>&nbsp;${esc(c.title)} · ${fmtD(f)}`);
  };
}
function ico(k) {
  const p = {
    shield: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="M10 21l2-6 3 3v3M7 12l3-4 4 1 2 4M12 15l-1-6"/>', chat: '<path d="M4 5h16v11H9l-5 4z"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'
  }[k];
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

/* ---------- trip ---------- */
const coarse = () => window.matchMedia && matchMedia('(pointer:coarse)').matches;
let tripPhotos = { pickup: [], ret: [] };
V.trip = () => {
  const t = S.trip;
  if (!t) {
    const last = S.past[0];
    return `<div class="wrap"><section>${last && last.justDone ? doneCard(last) : ''}<h2>${last && last.justDone ? 'Next trip?' : 'No trip yet'}</h2><p class="muted" style="margin:8px 0 18px">Cars are parked a few minutes from you.</p><a class="btn gold" href="#find">Find a car</a>
      ${S.past.length ? `<h3 style="margin:34px 0 10px">Past trips</h3><div class="past">${S.past.slice(0, 5).map(p => `<div><b>${esc(p.title)}</b><span class="small muted">${fmtD(p.from)}–${fmtD(p.to)} · ${eur(p.total)}${p.rating ? ' · ' + '★'.repeat(p.rating) : ''}</span></div>`).join('')}</div>` : ''}</section></div>`;
  }
  if (t.type === 'sixt') return sixtTrip(t);
  const c = byId(t.carId); if (!c) { S.trip = null; store.set('trip', null); return V.trip(); }
  const st = t.stage || 'booked', keyless = t.pickup === 'keyless' || t.pickup === 'deliver';
  return `<div class="wrap"><section>
    <span class="tag ok">${st === 'driving' ? 'On the road' : 'Confirmed'} · ${esc(t.code)}</span>
    <h2 style="margin-top:12px">${esc(c.title)} · ${fmtD(t.from)}–${fmtD(t.to)}</h2>
    <p class="muted" style="margin-top:6px">${esc(c.host)} · ${esc(c.area)} · ${esc(c.walk)} min walk · total ${eur(t.total)}, paid at pickup</p>
    <div class="tacts">
      <a class="btn line sm" href="${dirUrl(carPos(c))}" target="_blank" rel="noopener">${ico('walk')}Directions</a>
      <button class="btn line sm" id="msgBtn" type="button">${ico('chat')}Message ${esc(c.host)}${unread(t) ? `<span class="dot">${unread(t)}</span>` : ''}</button>
      ${st === 'booked' ? `<button class="btn ghost sm" id="cancelBtn" type="button">${ico('x')}Cancel reservation</button>` : ''}
    </div>
    <div class="split" style="margin-top:22px">
      <div class="unlock">
        <img src="${esc(c.img)}" alt="" style="width:100%;max-width:360px;border-radius:16px;aspect-ratio:4/3;object-fit:cover">
        ${keyless ? `<button class="lockbtn${st !== 'booked' ? ' open' : ''}" id="lock" aria-label="Hold to unlock the car"><span class="ring"></span>${st !== 'booked' ? lockSvg(true) : lockSvg(false)}</button><b id="lockTxt">${st !== 'booked' ? 'Unlocked. Enjoy the drive.' : 'Hold to unlock'}</b><span class="small muted">Works when you're next to the car.</span>`
        : `<b>Meet ${esc(c.host)} at the car</b><span class="small muted">${esc(c.host)} gets a message when you're 5 minutes away.</span>${st === 'booked' ? `<button class="btn ink sm" id="gotKeys" type="button">I have the keys</button>` : '<span class="tag ok">Keys handed over</span>'}`}
      </div>
      <div class="card">
        <h3>Photo check at pickup</h3>
        <p class="muted" style="margin:6px 0 14px">Snap the car from the front, back and both sides. Nabo AI compares it with the listing photo and logs any existing damage, so you don't pay for someone else's scratch.</p>
        ${photoCtrls('pc')}
        <div id="pcOut" style="margin-top:14px">${t.pickupLog ? logView(t.pickupLog) : ''}</div>
      </div>
    </div>
    <div class="card retcard" style="margin-top:22px">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap"><div><h3>Return the car</h3><p class="muted" style="margin:6px 0 0">Park where you found it, snap the same four sides, then end the trip. AI compares the return photos with pickup.</p></div>${ico('flag')}</div>
      ${photoCtrls('rc')}
      <div id="rcOut" style="margin-top:14px"></div>
      <div class="ctrls" style="margin-top:14px"><button class="btn gold" id="endTrip" type="button">End trip</button><span class="small muted">You pay ${eur(t.total)} at the end. Nothing else.</span></div>
    </div>
  </section></div>${chatShell()}`;
};
const lockSvg = open => open ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="48" height="48"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.7-1.5"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const photoCtrls = id => `<input type="file" id="${id}" accept="image/*" ${coarse() ? 'capture="environment"' : ''} multiple class="vh" tabindex="-1">
  <div class="ctrls"><button type="button" class="btn ink" data-pick="${id}">${ico('camera')}${coarse() ? 'Take photos' : 'Upload photos'}</button><button type="button" class="btn line" data-demo="${id}">Use demo photo</button></div>
  <div class="thumbs" id="${id}Thumbs"></div>`;
const logView = L => `<div class="verdict"><span class="tag ${L.bad ? 'red' : 'ok'}">${L.bad ? 'Check this' : 'Logged'}</span><div><b>${esc(L.summary || '')}</b><div class="small muted">${esc(L.label || '')}${L.clean ? ' · cleanliness: ' + esc(L.clean) : ''} · ${esc(L.at || '')}</div></div></div>
  ${(L.damage || []).length ? `<ul class="issues" style="margin-top:10px">${L.damage.map(d => `<li>${ico('shield')}<span><b>${esc(d.where)}</b>: ${esc(d.what)}${d.cost_min ? ` <span class="muted">· est. ${eur(d.cost_min)}–${eur(d.cost_max)}</span>` : ''}</span></li>`).join('')}</ul><p class="small muted" style="margin-top:8px">${L.ret ? 'New damage goes to SIXT\'s claims team, not straight to your card.' : 'Logged before your trip, so it\'s not on you.'}</p>` : `<p class="small muted" style="margin-top:8px">${L.ret ? 'No new damage. Thanks for bringing it back clean.' : 'No visible damage logged.'}</p>`}`;
function sixtTrip(t) {
  const o = D.sixtOffers.find(x => x.id === t.offerId) || D.sixtOffers[1];
  return `<div class="wrap"><section>
    <span class="tag ok">Confirmed with SIXT · ${esc(t.code)}</span>
    <h2 style="margin-top:12px">${esc(o.model)} or similar · ${fmtD(t.from)}–${fmtD(t.to)}</h2>
    <p class="muted" style="margin-top:6px">${esc(D.sixtBranch.name)} · ${esc(o.cls)} · total ${eur(t.total)}, paid at pickup</p>
    <div class="tacts"><a class="btn line sm" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent('SIXT München Hauptbahnhof')}&travelmode=transit" target="_blank" rel="noopener">${ico('walk')}Directions to SIXT</a><button class="btn ghost sm" id="cancelBtn" type="button">${ico('x')}Cancel reservation</button></div>
    <div class="sixtx" style="margin-top:22px"><div class="sx-top"><span class="sx-word">SIXT</span><span class="sx-sub">Pickup from 8:00 · 24/7 key box</span></div>
      <p class="sx-lead" style="margin-top:10px">Show the code ${esc(t.code)} at the counter, or open it in the SIXT app and skip the queue. Insurance and roadside help are included.</p></div>
  </section></div>`;
}
const doneCard = p => `<div class="done card cream"><span class="tag ok">Trip complete</span><h2 style="margin-top:10px">Thanks for driving with ${esc(p.host)}.</h2><p class="muted">${esc(p.title)} · ${fmtD(p.from)}–${fmtD(p.to)} · paid ${eur(p.total)}</p>
  <div class="stars" role="radiogroup" aria-label="Rate ${esc(p.host)}">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-star="${i}" aria-label="${i} star${i > 1 ? 's' : ''}" aria-pressed="${(p.rating || 0) >= i}">★</button>`).join('')}</div>
  <p class="small muted" id="rateTxt">${p.rating ? 'Thanks, your rating is saved.' : `How was ${esc(p.host)}'s car?`}</p></div>`;
const unread = t => DB.on && !t.local ? (S.unread['driver:' + t.code] || 0) : ((S.chat[t.code] || []).filter(m => m.from === 'host' && !m.read)).length;
const chatShell = () => `<div class="sheet" id="chat" aria-hidden="true"><div class="sh-in" role="dialog" aria-labelledby="chName">
  <div class="sh-h"><span class="av" id="chAv"></span><div><b id="chName"></b><div class="small muted" id="chSub"></div></div><button class="x" type="button" id="chatX" aria-label="Close">×</button></div>
  <div class="msgs" id="msgs"></div><div class="quick" id="chQuick"></div>
  <form class="mform" id="mf"><label class="vh" for="mi">Message</label><input id="mi" autocomplete="off"><button class="btn gold sm">Send</button></form></div></div>`;
// one chat for both sides: driver on the Trip page, host on the Hosting page
let chatTimer = null;
function openChat(o) {
  const sheet = $('#chat'), msgs = $('#msgs'), key = o.as + ':' + o.code, server = DB.on && !o.local;
  chatOpen = { key };
  $('#chAv').textContent = (o.other || '?')[0]; $('#chName').textContent = o.other; $('#chSub').textContent = o.sub; $('#mi').placeholder = 'Message ' + o.other;
  const quick = o.as === 'driver' ? ["I'm 5 minutes away", 'Where exactly is the car?', 'Can I pick it up an hour later?'] : ['The car is ready, see you soon!', 'The key is in the key box.', 'Message me when you park it, thanks!'];
  $('#chQuick').innerHTML = quick.map(q => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('');
  const hhmm = at => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  let list = [];
  const draw = typing => { msgs.innerHTML = (list.length ? list.map(m => `<div class="m ${m.from === o.as ? 'me' : 'host'}">${esc(m.text)}<span>${esc(m.time || hhmm(m.at))}</span></div>`).join('') : `<p class="small muted" style="text-align:center;margin:20px 0">${o.as === 'driver' ? `Say hi to ${esc(o.other)}. Replies usually come within minutes.` : `Write to ${esc(o.other)} about the pickup.`}</p>`) + (typing ? '<div class="m host typing"><i></i><i></i><i></i></div>' : ''); msgs.scrollTop = 1e6; };
  const local = () => { list = (S.chat[o.code] || []).map(m => ({ ...m, from: m.from === 'me' ? 'driver' : 'host' })); };
  const load = async () => {
    if (!server) { local(); (S.chat[o.code] || []).forEach(m => m.read = true); store.set('chat', S.chat); draw(); return; }
    try { const j = await DB.call('chat', { code: o.code, as: o.as }); if (JSON.stringify(j.messages) !== JSON.stringify(list)) { list = j.messages; draw(); } } catch (e) {}
  };
  const close = () => { sheet.classList.remove('on'); sheet.setAttribute('aria-hidden', 'true'); clearInterval(chatTimer); chatOpen = null; delete S.unread[key]; badges(); };
  sheet.classList.add('on'); sheet.setAttribute('aria-hidden', 'false'); delete S.unread[key]; badges();
  draw(); load(); clearInterval(chatTimer); if (server) chatTimer = setInterval(load, 3000);
  $('#chatX').onclick = close; sheet.onclick = e => { if (e.target === sheet) close(); };
  const send = async text => {
    text = text.trim(); if (!text) return; $('#mi').value = '';
    const ai = o.as === 'driver' && !(o.booking && o.booking.owner);
    if (server) {
      list = [...list, { from: o.as, text, at: Date.now() }]; draw(ai);
      try { const j = await DB.call('send', { code: o.code, as: o.as, text, car: o.car && { host: o.car.host, title: o.car.title, color: o.car.color, area: o.car.area, walk: o.car.walk } }); list = j.messages; draw(); }
      catch (e) { draw(); toast('Message not sent. Check your connection and try again.'); }
      return;
    }
    // this-device fallback: the AI answers as the host
    const c = o.car, t = o.trip, L = S.chat[o.code] = S.chat[o.code] || [], now = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    L.push({ from: 'me', text, time: now(), read: true }); store.set('chat', S.chat); local(); draw(true);
    let reply;
    try {
      reply = await AI.ask(`You are ${c.host}, a private person in Munich's ${c.area} who rents out a ${c.color.toLowerCase()} ${c.title.toLowerCase()} on Nabo (peer-to-peer car rental by SIXT). The driver booked it for ${fmtD(t.from)}–${fmtD(t.to)}, pickup: ${t.pickup === 'meet' ? 'you meet them at the car' : 'keyless with their phone'}. The car is parked ${c.walk} minutes' walk from them in ${c.area}.
Chat so far: ${JSON.stringify(L.slice(-6).map(m => (m.from === 'me' ? 'Driver: ' : c.host + ': ') + m.text))}
Reply as ${c.host} in one or two short, friendly sentences, in the language of the driver's last message. Be concrete and helpful. Do not invent prices, fees or street names: the exact spot is in the app under Directions. Reply with the message text only.`, { tier: 'quick' });
      reply = String(reply || '').trim().replace(/^["']|["']$/g, '').slice(0, 400);
    } catch (e) { reply = /minute|away|da|on my way/i.test(text) ? `Great, see you in a bit! I'll be by the car in ${c.area}.` : /where|wo /i.test(text) ? `It's parked ${c.walk} minutes' walk from you in ${c.area}. Tap Directions and you'll walk right to it.` : /later|hour|später/i.test(text) ? 'An hour later is fine, just message me when you head out.' : 'Thanks for the message! I\'ll get back to you shortly.'; }
    L.push({ from: 'host', text: reply || 'See you soon!', time: now(), read: sheet.classList.contains('on') }); store.set('chat', S.chat); local(); draw();
  };
  $('#mf').onsubmit = e => { e.preventDefault(); send($('#mi').value); };
  $$('[data-q]', sheet).forEach(b => b.onclick = () => send(b.dataset.q));
  setTimeout(() => $('#mi').focus(), 60);
}
function bindTrip() {
  const t = S.trip; if (!t) { $$('[data-star]').forEach(b => b.onclick = () => { const p = S.past[0]; p.rating = +b.dataset.star; store.set('past', S.past); if (DB.on && p.code) DB.call('booking', { code: p.code, patch: { rating: p.rating } }).catch(() => {}); $$('[data-star]').forEach(x => x.setAttribute('aria-pressed', +x.dataset.star <= p.rating)); $('#rateTxt').textContent = 'Thanks, your rating is saved.'; }); return; }
  const cb = $('#cancelBtn');
  if (cb) cb.onclick = () => {
    if (!cb.dataset.arm) { cb.dataset.arm = 1; cb.innerHTML = `${ico('x')}Tap again to cancel`; cb.classList.add('warn'); setTimeout(() => { if (cb.isConnected) { delete cb.dataset.arm; cb.innerHTML = `${ico('x')}Cancel reservation`; cb.classList.remove('warn'); } }, 3500); return; }
    if (DB.on && !t.local) DB.call('booking', { code: t.code, patch: { status: 'cancelled' } }).then(() => DB.sync()).catch(() => {});
    S.trip = null; store.set('trip', null); tripPhotos = { pickup: [], ret: [] }; render(); toast('<b>Cancelled.</b>&nbsp;Nothing to pay.');
  };
  if (t.type === 'sixt') return;
  const c = byId(t.carId); if (!c) return;
  const setStage = s => { if (t.stage === 'booked') tripPatch({ stage: s }); };
  const lb = $('#lock');
  if (lb && !lb.classList.contains('open')) {
    let p = 0, timer = null;
    const step = () => { p = Math.min(100, p + 4); lb.style.setProperty('--p', p); if (p >= 100) { clearInterval(timer); unlock(); } };
    const start = e => { e.preventDefault(); if (lb.classList.contains('open')) return; clearInterval(timer); timer = setInterval(step, 30); };
    const stop = () => { if (p < 100) { clearInterval(timer); p = 0; lb.style.setProperty('--p', 0); } };
    lb.addEventListener('pointerdown', start); ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => lb.addEventListener(ev, stop));
    lb.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { p = 100; lb.style.setProperty('--p', 100); unlock(); } });
    function unlock() { lb.classList.add('open'); lb.innerHTML = lockSvg(true); $('#lockTxt').textContent = 'Unlocked. Enjoy the drive.'; if (navigator.vibrate) navigator.vibrate(40); setStage('driving'); const cb2 = $('#cancelBtn'); if (cb2) cb2.remove(); }
  }
  const gk = $('#gotKeys'); if (gk) gk.onclick = () => { setStage('driving'); render(); };
  bindPhotos('pc', 'pickup', () => runCheck(c, 'pickup'));
  bindPhotos('rc', 'ret', null);
  $('#endTrip').onclick = () => endTrip(c);
  $('#msgBtn').onclick = () => openChat({ code: t.code, as: 'driver', other: c.host, sub: `Host · ${c.title} · ${c.area}`, car: c, trip: t, booking: t, local: t.local || !DB.on });
}
function bindPhotos(id, kind, after) {
  const show = () => { $(`#${id}Thumbs`).innerHTML = tripPhotos[kind].map((p, i) => `<div><img src="${p.url}" alt="${kind === 'ret' ? 'Return' : 'Pickup'} photo ${i + 1}"><button type="button" aria-label="Remove photo ${i + 1}" data-rmp="${i}">×</button></div>`).join(''); $$(`#${id}Thumbs [data-rmp]`).forEach(b => b.onclick = () => { tripPhotos[kind].splice(+b.dataset.rmp, 1); show(); }); };
  const input = $('#' + id);
  $(`[data-pick="${id}"]`).onclick = () => input.click();
  input.onchange = e => { for (const f of e.target.files) tripPhotos[kind].push({ file: f, url: URL.createObjectURL(f) }); input.value = ''; show(); if (after && tripPhotos[kind].length) after(); };
  $(`[data-demo="${id}"]`).onclick = async () => { const c = byId(S.trip.carId); const b = await (await fetch(c.img)).blob(); tripPhotos[kind].push({ file: b, url: URL.createObjectURL(b) }); show(); if (after) after(); };
  show();
}
async function runCheck(c, kind) {
  const t = S.trip, ret = kind === 'ret', out = $(ret ? '#rcOut' : '#pcOut');
  OV.load(ret ? 'Checking the return…' : 'Checking the car…', ret ? 'Comparing return photos with pickup' : 'Comparing your photos with the listing');
  try {
    const ref = ret && tripPhotos.pickup.length ? tripPhotos.pickup[0].file : await (await fetch(c.img)).blob();
    const imgs = [(await shrink(ref, 768)).blob, ...(await Promise.all(tripPhotos[kind].slice(0, 3).map(p => shrink(p.file, 768)))).map(x => x.blob)];
    if (!AI.images && AI.provider !== 'offline') throw Object.assign(new Error('This AI connection cannot see photos.'), { code: 'noimg' });
    const res = await AI.askJSON(ret
      ? `You are Nabo's return checker for a peer-to-peer car rental in Munich. Image 1 shows the ${c.color} ${c.title} at pickup. The other images were taken at return.
Compare them. List only NEW visible damage that is not in image 1, and judge cleanliness. Return JSON {"same_car":true|false,"summary":"one short sentence, max 14 words","damage":[{"where":"short","what":"short","cost_min":number,"cost_max":number}],"cleanliness":"clean|ok|dirty"}`
      : `You are Nabo's condition checker for a peer-to-peer car rental in Munich. Image 1 is the host's listing photo of a ${c.color} ${c.title}. The other images were taken by the driver at pickup.
Compare them. Note existing visible damage (scratches, dents, cracks, curb rash), dirt, and whether the car in the pickup photos is the same car as the listing.
For each damage, give a rough repair cost range in EUR for Munich workshops.
Return JSON {"same_car":true|false,"summary":"one short sentence for the driver, max 14 words, e.g. Same car as the listing, light wear only.","damage":[{"where":"e.g. rear bumper left","what":"short","cost_min":number,"cost_max":number}],"cleanliness":"clean|ok|dirty"}`, { images: imgs, tier: 'default' });
    OV.hide();
    const L = { summary: res.summary, damage: res.damage || [], clean: res.cleanliness, bad: res.same_car === false || (ret && (res.damage || []).length), label: AI.label(), at: new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), ret };
    tripPatch(ret ? { returnLog: L } : { pickupLog: L, stage: 'driving' }); out.innerHTML = logView(L);
    return L;
  } catch (e) {
    if (e.code === 'offline') { OV.hide(); const L = { summary: 'Photos saved with time and place.', damage: [], label: 'AI offline', at: new Date().toLocaleString('en-GB'), ret }; tripPatch(ret ? { returnLog: L } : { pickupLog: L, stage: 'driving' }); out.innerHTML = logView(L); return L; }
    const [m, s] = e.code === 'noimg' ? ['Photo AI is not available here', e.message] : aiErr(e); OV.error(m, s, () => runCheck(c, kind));
    return null;
  }
}
async function endTrip(c) {
  const t = S.trip;
  if (tripPhotos.ret.length && !t.returnLog) { const L = await runCheck(c, 'ret'); if (!L) return; }
  if (!tripPhotos.ret.length && !t.returnLog) {
    const b = $('#endTrip');
    if (!b.dataset.arm) { b.dataset.arm = 1; b.textContent = 'End without return photos?'; $('#rcOut').innerHTML = '<p class="small" style="color:#9c1a14;margin:0">Without return photos, any new damage claim is your word against the host\'s. Add photos, or tap again to end anyway.</p>'; return; }
  }
  OV.load('Ending your trip…', `Locking the car and telling ${c.host}`);
  setTimeout(() => {
    S.past.unshift({ code: t.code, carId: c.id, title: c.title, host: c.host, from: t.from, to: t.to, total: t.total, justDone: true });
    if (DB.on && !t.local) DB.call('booking', { code: t.code, patch: { status: 'done' } }).then(() => DB.sync()).catch(() => {});
    S.past.slice(1).forEach(p => delete p.justDone); store.set('past', S.past.slice(0, 20));
    S.trip = null; store.set('trip', null); tripPhotos = { pickup: [], ret: [] };
    OV.hide(); render(); window.scrollTo(0, 0); toast(`<b>Trip ended.</b>&nbsp;The car is locked and ${esc(c.host)} knows it's back.`);
  }, 1300);
}

/* ---------- Earnings Radar: Turo-style calculator ---------- */
const SEG_BASE = { everyday: 32, electric: 38, family: 46, group: 79, camper: 95, utility: 57, classic: 119 };
const AREA_F = { Altstadt: 1.1, Maxvorstadt: 1.08, Schwabing: 1.08, Haidhausen: 1.06, Au: 1.05, Bogenhausen: 1.04, Neuhausen: 1.02, Sendling: 1, Giesing: 0.98, Pasing: 0.95, Moosach: 0.94 };
const PLAN = { self: { keep: 0.75, t: 'You hand over the keys', s: 'You keep 75%' }, sixt: { keep: 0.55, t: 'SIXT Hands-off', s: 'SIXT does handover and cleaning · you keep 55%' } };
const EV_SHORT = { xmarkets: 'Christmas markets', xmas: 'Christmas holidays', bau: 'BAU fair', fasching: 'Ski week', easter: 'Easter', pfingsten: 'Whitsun', tl: 'Messe week', summer: 'Summer holidays', iaa: 'IAA', wiesn: 'Wiesn' };
const calcKey = C => `${C.seg}|${C.year}|${C.area}`;
const dayPrice = C => { const age = Math.max(0, 2026 - C.year), f = C.seg === 'classic' ? 1 : Math.max(0.6, 1 - age * 0.035); return Math.max(15, Math.round(SEG_BASE[C.seg] * f * (AREA_F[C.area] || 1))); };
const evOn = dt => D.events.find(e => dt >= d0(e.start) && dt <= d0(e.end));
function earnings(C) {
  const ai = S.calcAI && S.calcAI.key === calcKey(C) ? S.calcAI : null;
  const base = ai ? ai.base : dayPrice(C), keep = PLAN[C.plan].keep, months = [];
  let y = 2026, m = 11;
  for (let i = 0; i < 12; i++) {
    const dim = new Date(y, m + 1, 0).getDate(); let mult = 0, pk = 0; const evs = new Set();
    for (let d = 1; d <= dim; d++) {
      const e = C.peaks ? evOn(new Date(y, m, d)) : null;
      if (e) { const ov = ai && ai.events[e.id]; mult += ov ? ov / base : e.mult * ((e.boost && e.boost[C.seg]) || 1); pk++; evs.add(e.id); } else mult += 1;
    }
    const share = pk / dim, price = base * mult / dim, booked = Math.min(dim, Math.round(C.days * (1 + 0.35 * share)));
    months.push({ label: new Date(y, m, 1).toLocaleString('en-GB', { month: 'short' }), year: y, earn: Math.round(booked * price * keep * C.cars), booked, price: Math.round(price), events: [...evs] });
    if (++m > 11) { m = 0; y++; }
  }
  const year = months.reduce((s, x) => s + x.earn, 0);
  return { base, keep, months, year, month: Math.round(year / 12), avgPrice: Math.round(months.reduce((s, x) => s + x.price, 0) / 12), avgBooked: Math.round(months.reduce((s, x) => s + x.booked, 0) / 12) };
}
V.radar = () => {
  const C = S.calc, years = Array.from({ length: 19 }, (_, i) => 2026 - i);
  return `<div class="wrap"><section class="calc">
    <p class="muted">Earnings Radar</p>
    <h1 style="max-width:16em">What could your car earn in Munich?</h1>
    <p class="lead" style="color:var(--muted);margin:10px 0 0;max-width:36em">Move the sliders. Nabo prices your car for the Christmas markets, trade fairs and holidays, and SIXT insures every trip.</p>
    <div class="calc-g">
      <form class="card calc-in" id="cf" onsubmit="return false">
        <label class="fld">Your car<select id="cs">${D.segments.filter(s => s.id !== 'all').map(s => `<option value="${s.id}" ${C.seg === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label>
        <div class="two"><label class="fld">Year<select id="cy">${years.map(y => `<option ${+C.year === y ? 'selected' : ''}>${y}</option>`).join('')}${C.seg === 'classic' ? '<option value="1972" selected>1972</option>' : ''}</select></label>
          <label class="fld">Parked in<select id="ca">${Object.keys(D.areas).map(a => `<option ${C.area === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label></div>
        <div class="rng"><div class="rl"><label for="cd">Days booked per month</label><b id="cdv"></b></div><input type="range" id="cd" min="2" max="25" step="1" value="${C.days}"><div class="rt"><span>2</span><span>Typical in Munich: 8–12</span><span>25</span></div></div>
        <div class="plans" role="radiogroup" aria-label="Who hands over the car">${Object.entries(PLAN).map(([k, p]) => `<button type="button" role="radio" data-plan="${k}" aria-checked="${C.plan === k}"><b>${esc(p.t)}</b><span>${esc(p.s)}</span></button>`).join('')}</div>
        <div class="rng"><div class="rl"><label for="cc">How many cars</label><b id="ccv"></b></div><input type="range" id="cc" min="1" max="5" step="1" value="${C.cars}"><div class="rt"><span>1</span><span>More cars, more income</span><span>5</span></div></div>
        <label class="toggle"><input type="checkbox" id="cp" ${C.peaks ? 'checked' : ''}><span><b>Price Munich's peaks</b><br><span class="small muted">Christmas markets, trade fairs, school holidays, Wiesn</span></span></label>
      </form>
      <div class="card calc-out" aria-live="polite">
        <div class="small muted">You could earn</div>
        <div class="big"><span id="om"></span><small>/month</small></div>
        <div class="yr" id="oy"></div>
        <div class="facts"><div><b id="op"></b><span>average per day</span></div><div><b id="ob"></b><span>days booked a month</span></div><div><b id="ok"></b><span>you keep</span></div></div>
        <div id="ochart"></div>
        <div class="best" id="obest"></div>
        <div id="oai" class="aibox" hidden></div>
        <div class="ctrls" style="margin-top:16px"><a class="btn gold" href="#add" id="olist">List this car</a><button class="btn ink" type="button" id="otune">Tune with Nabo AI</button></div>
        <p class="small muted" style="margin:12px 0 0">Estimates, not a promise. Nabo's Munich model: car type, age, neighbourhood and dated local peaks, after Nabo's fee and SIXT insurance.</p>
      </div>
    </div>
  </section></div>`;
};
function drawCalc() {
  const C = S.calc, R = earnings(C), max = Math.max(...R.months.map(m => m.earn), 1);
  $('#cdv').textContent = `${C.days} days`; $('#ccv').textContent = `${C.cars} car${C.cars > 1 ? 's' : ''}`;
  $('#cd').style.setProperty('--v', ((C.days - 2) / 23 * 100).toFixed(1) + '%'); $('#cc').style.setProperty('--v', ((C.cars - 1) / 4 * 100).toFixed(1) + '%');
  $('#om').textContent = eur(R.month); $('#oy').textContent = `${eur(R.year)} a year${C.cars > 1 ? ` with ${C.cars} cars` : ''}`;
  $('#op').textContent = eur(R.avgPrice); $('#ob').textContent = R.avgBooked; $('#ok').textContent = Math.round(R.keep * 100) + '%';
  $('#ochart').innerHTML = `<div class="rchart"><div class="rin"><div class="cols">${R.months.map(m => `<div class="col ${m.events.length ? 'pk' : ''} ${m.earn === max ? 'max' : ''}" title="${esc(m.label)} ${m.year}: ${eur(m.earn)}${m.events.length ? ' · ' + esc(m.events.map(e => EV_SHORT[e] || e).join(', ')) : ''}"><span class="val">${eur(m.earn)}</span><i style="height:${Math.max(3, m.earn / max * 100).toFixed(1)}%"></i></div>`).join('')}</div><div class="mlabels">${R.months.map(m => `<span>${esc(m.label)}</span>`).join('')}</div></div></div>`;
  const top = [...R.months].filter(m => m.events.length).sort((a, b) => b.earn - a.earn).slice(0, 3);
  $('#obest').innerHTML = top.length ? `<b>Best months</b>${top.map(m => `<span><i></i>${esc(m.label)}: ${esc(m.events.map(e => EV_SHORT[e] || e).join(' + '))} · ${eur(m.earn)}</span>`).join('')}` : '<span class="small muted">Peak pricing is off.</span>';
  const ai = S.calcAI && S.calcAI.key === calcKey(C) ? S.calcAI : null, box = $('#oai');
  box.hidden = !ai; box.innerHTML = ai ? `<b class="h" style="font-size:17px">Nabo AI read</b><div>${esc(ai.insight || '')}</div><div class="small muted">${esc(ai.label)} · base ${eur(ai.base)}/day</div>` : '';
  $('#otune').textContent = ai ? 'Re-run Nabo AI pricing' : 'Tune with Nabo AI';
  store.set('calc', C);
}
function bindRadar() {
  const C = S.calc;
  $('#cs').onchange = e => { C.seg = e.target.value; if (C.seg === 'classic' && C.year > 1990) C.year = 1972; else if (C.seg !== 'classic' && C.year < 2008) C.year = 2019; render(); };
  $('#cy').onchange = e => { C.year = +e.target.value; drawCalc(); };
  $('#ca').onchange = e => { C.area = e.target.value; drawCalc(); };
  $('#cd').oninput = e => { C.days = +e.target.value; drawCalc(); };
  $('#cc').oninput = e => { C.cars = +e.target.value; drawCalc(); };
  $('#cp').onchange = e => { C.peaks = e.target.checked; drawCalc(); };
  $$('[data-plan]').forEach(b => b.onclick = () => { C.plan = b.dataset.plan; $$('[data-plan]').forEach(x => x.setAttribute('aria-checked', x === b)); drawCalc(); });
  $('#olist').onclick = () => { const d = S.add.details; d.seg = C.seg; d.year = C.year; d.area = C.area; };
  $('#otune').onclick = () => tuneCalc();
  drawCalc();
}
async function tuneCalc() {
  const C = S.calc, base = dayPrice(C);
  const evs = D.events.map(e => ({ id: e.id, name: e.name, start: e.start, end: e.end, baseline_price: Math.round(base * e.mult * ((e.boost && e.boost[C.seg]) || 1)), why: e.why }));
  OV.load('Tuning prices…', 'Reading the Christmas markets, trade fairs and holidays for this car');
  try {
    const r = await AI.askJSON(`You are Nabo's pricing analyst for peer-to-peer car rental in Munich. Hosts keep 75% when they hand over the car themselves and 55% with SIXT Hands-off. A neighbour car must stay clearly cheaper than a SIXT rental of the same class.
Car: ${JSON.stringify({ type: SEG_LABEL[C.seg], year: C.year, parked_in: C.area })}
Our baseline price per day: €${base}.
Munich peak periods with our baseline price per day: ${JSON.stringify(evs)}
Set a fair everyday base price and a price per peak for THIS car (pickups and vans before Christmas for trees and gifts, 9-seaters for groups, campers in holidays, SUVs in ski weeks, trade-fair visitors want compact cars). Stay within ±30% of each baseline.
Return JSON {"base_price":number,"events":[{"id":"xmarkets","price":number}],"insight":"two short concrete sentences for the host naming the best period"}`, { tier: 'quick' });
    const clamp = (v, b) => Math.round(Math.min(b * 1.3, Math.max(b * 0.7, +v || b)));
    const ov = {}; (r.events || []).forEach(e => { const b = evs.find(x => x.id === e.id); if (b) ov[e.id] = clamp(e.price, b.baseline_price); });
    S.calcAI = { key: calcKey(C), base: clamp(r.base_price, base), events: ov, insight: r.insight, label: AI.label() };
    OV.hide(); drawCalc();
  } catch (e) {
    if (e.code === 'offline') { OV.hide(); toast('AI pricing runs on nabo-by-sixt.vercel.app. Showing the baseline model.'); return; }
    const [m, s] = aiErr(e); OV.error(m, s, tuneCalc);
  }
}

/* ---------- host ---------- */
V.host = () => {
  const cars = [...S.mine, ...D.listings.filter(c => c.id === 'c1')], sel = cars[0];
  const R = radar(sel, { availability: 'weekends' }), up = upcoming(4);
  return `<div class="wrap"><section>
    <div style="display:flex;justify-content:space-between;align-items:end;gap:12px;flex-wrap:wrap"><div><p class="muted">Hosting</p><h2>Your car is parked. Let's change that.</h2></div><a class="btn gold" href="#add">Add a car</a></div>
    <div class="kpis" style="margin-top:20px">
      <div class="kpi"><div class="small muted">December estimate</div><div class="v">${eur(R.months[0].earn)}</div><div class="small muted">${esc(sel.title)}, weekends</div></div>
      <div class="kpi"><div class="small muted">Next peak</div><div class="v">${up[0] ? (up[0].inDays === 0 ? 'Now' : up[0].inDays + ' days') : '—'}</div><div class="small muted">${up[0] ? esc(up[0].name) : ''}</div></div>
      <div class="kpi"><div class="small muted">12-month estimate</div><div class="v">${eur(R.total)}</div><div class="small muted">after Nabo fee and SIXT insurance</div></div>
    </div>
  </section>
  <section style="padding-top:0"><a class="radarcta" href="#radar"><div><b class="h">Earnings Radar</b><span class="muted">Move the sliders and see what your car earns across Munich's peaks.</span></div><span class="btn ink sm">Open</span></a></section>
  <section style="padding-top:0"><h3 style="margin-bottom:12px">Season alerts</h3><div class="alerts">${up.map(e => { const ec = R.eventCards.find(x => x.ev.id === e.id); return `<div class="al"><div class="d">${d0(e.start).toLocaleString('en-GB', { month: 'short' })}<b>${d0(e.start).getDate()}</b></div><div><b>${esc(e.name)}</b> <span class="small muted">· ${fmtD(e.start)}–${fmtD(e.end)} · ${whenTxt(e)}</span><div class="small muted">${esc(e.why)}</div></div><div style="text-align:right"><b>${eur(ec.self)}</b><div class="small muted">if you host</div></div></div>`; }).join('')}</div></section>
  ${S.mine.length ? `<section style="padding-top:0"><h3 style="margin-bottom:12px">Bookings for your cars</h3>${!DB.on ? '<p class="muted">Bookings from other people show up here when the app is online.</p>' : S.host.length ? `<div class="hbk">${S.host.map(b => `<div class="hb"><div><b>${esc(b.driverName)}</b> <span class="small muted">· ${esc(b.title)}</span><div class="small muted">${fmtD(b.from)}–${fmtD(b.to)} · ${eur(b.total)} · ${b.status === 'done' ? 'Returned' + (b.rating ? ' · ' + '★'.repeat(b.rating) : '') : b.stage === 'driving' ? 'On the road' : 'Confirmed'} · ${esc(b.code)}</div></div><button class="btn line sm" type="button" data-chat="${esc(b.code)}">${ico('chat')}Message</button></div>`).join('')}</div>` : '<p class="muted">No bookings yet. When a driver books one of your cars, it shows up here and you get a notification.</p>'}</section>` : ''}
  <section style="padding-top:0"><h3 style="margin-bottom:12px">Your cars</h3><div class="grid">${cars.map(c => `<div class="mycar">${carCard({ ...c, mine: true })}${c.mine ? `<div class="ctrls"><button class="btn sm line" data-pause="${esc(c.id)}">${c.paused ? 'Resume listing' : 'Pause listing'}</button><button class="btn sm ghost" data-del="${esc(c.id)}">Remove</button></div>${c.paused ? '<span class="small muted">Paused: drivers cannot book it.</span>' : ''}` : '<span class="small muted">Demo car</span>'}</div>`).join('')}</div></section>
  </div>${chatShell()}`;
};
function bindHost() {
  $$('[data-chat]').forEach(x => x.onclick = () => { const b = S.host.find(h => h.code === x.dataset.chat); if (b) openChat({ code: b.code, as: 'host', other: b.driverName, sub: `Driver · ${b.title} · ${fmtD(b.from)}–${fmtD(b.to)}`, car: byId(b.carId), booking: b }); });
  badges();
  $$('[data-pause]').forEach(b => b.onclick = () => { const c = S.mine.find(x => x.id === b.dataset.pause); c.paused = !c.paused; store.set('mine', S.mine); if (DB.on && c.owner) DB.call('listing', { id: c.id, paused: c.paused }).then(() => DB.sync()).catch(() => toast('Could not save. Try again.')); render(); toast(c.paused ? 'Listing paused.' : 'Listing live again.'); });
  $$('[data-del]').forEach(b => b.onclick = () => { if (!b.dataset.arm) { b.dataset.arm = 1; b.textContent = 'Tap again to remove'; return; } const c = S.mine.find(x => x.id === b.dataset.del); if (DB.on && c && c.owner) DB.call('listing', { id: c.id, remove: true }).then(() => DB.sync()).catch(() => toast('Could not save. Try again.')); S.mine = S.mine.filter(x => x.id !== b.dataset.del); store.set('mine', S.mine); render(); toast('Car removed from Nabo.'); });
  if (!S.pushed) { S.pushed = true; const u = upcoming(1)[0]; if (u) setTimeout(() => { if (!$('#push').classList.contains('on')) push(`${u.name} · ${whenTxt(u)}`, `${u.why}`, 6500, 'radar'); }, 900); }
}

/* ---------- add a car (host wizard) ---------- */
V.add = () => {
  const A = S.add, st = A.step;
  const steps = ['Photos', 'Details', 'Nabo AI check', 'Price & publish'];
  const head = `<div class="stepper" aria-label="Steps">${steps.map((s, i) => `<span class="${i + 1 === st ? 'on' : i + 1 < st ? 'done' : ''}"><b>${i + 1 < st ? '✓' : i + 1}</b>${esc(s)}</span>`).join('')}</div>`;
  let body = '';
  if (st === 1) body = `<h2>Snap your car</h2><p class="muted" style="margin:6px 0 18px">Front three-quarter view in daylight works best. ${coarse() ? 'Your camera opens directly.' : 'On your phone, Nabo opens the camera.'}</p>
    <div class="drop"><input type="file" id="ph" accept="image/*" ${coarse() ? 'capture="environment"' : ''} multiple class="vh" tabindex="-1">
      <button type="button" class="btn gold" id="phBtn">${ico('camera')}${coarse() ? 'Take photos' : 'Upload photos'}</button>
      <span class="small muted">No car at hand? Try a demo photo:</span>
      <div class="ctrls" style="justify-content:center"><button class="btn line sm" data-demo="img/host-estate.jpg">Grey estate on the street</button><button class="btn line sm" data-demo="img/host-garage.jpg">Phone snap in a garage</button></div></div>
    <div class="thumbs">${A.photos.map((p, i) => `<div><img src="${p.url}" alt="Photo ${i + 1}"><button aria-label="Remove photo ${i + 1}" data-rm="${i}">×</button></div>`).join('')}</div>
    <div class="ctrls" style="margin-top:20px"><button class="btn gold" id="n1" ${A.photos.length ? '' : 'disabled'}>Continue</button></div>`;
  if (st === 2) { const d = A.details; body = `<h2>Describe it</h2><p class="muted" style="margin:6px 0 18px">Nabo AI checks this against your photos in the next step.</p>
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
    <div class="ctrls" style="margin-top:20px"><button class="btn line" id="b2">Back</button><button class="btn gold" id="n2">Run Nabo AI check</button></div>`; }
  if (st === 3) { const c = A.check; body = `<h2>Nabo AI listing check</h2><p class="muted" style="margin:6px 0 18px">Drivers trust listings whose photos match the words.</p>
    ${c ? checkView(c) : '<div class="card cream">Running…</div>'}
    <div class="ctrls" style="margin-top:20px"><button class="btn line" id="b3">Edit details</button><button class="btn line" id="r3">Retake photos</button><button class="btn line" id="a3">Run check again</button><button class="btn gold" id="n3" ${c && !c.blocking ? '' : 'disabled'}>Continue</button></div>
    ${c && c.blocking ? '<p class="small" style="margin-top:10px;color:#9c1a14">Fix the mismatch first: update the details or retake the photo.</p>' : ''}`; }
  if (st === 4) { const p = A.price, d = A.details; body = `<h2>Price it and go live</h2>
    <div class="split" style="margin-top:16px">
      <div class="card"><div class="small muted">Suggested price per day</div><div style="display:flex;align-items:center;gap:10px;margin:6px 0"><span class="h" style="font-size:40px;font-weight:900">€</span><input id="pp" type="number" min="10" max="400" value="${esc(p ? p.base : 45)}" style="font:900 40px Gabarito;width:140px;border:1.5px solid var(--line);border-radius:12px;padding:4px 10px" aria-label="Price per day in euro"><span class="muted">/day</span></div>
        <div class="small muted">${p ? esc(p.note) : ''}</div>
        ${p && p.peak ? `<div class="banner" style="margin-top:12px"><span class="tag red">Christmas</span><span class="small">Nabo AI sets <b>${eur(p.peak)}</b>/day for the Christmas-market weeks, until 23 Dec, automatically.</span></div>` : ''}</div>
      <div style="display:grid;gap:10px">
        <label class="fld">Your first name, shown to drivers<input id="hn" value="${esc(S.name)}" maxlength="30" autocomplete="given-name" placeholder="e.g. Luca"></label>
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
    <div class="verdict"><span class="tag ${V2[0]}">${esc(v)}</span><div><div class="h">${esc(V2[1])}</div><div class="small muted">${esc(c.label)}${r.confidence != null ? ` · confidence ${Math.round(r.confidence * 100)}%` : ''}${r.detected ? ` · Nabo AI sees: ${esc([r.detected.colour, r.detected.type, r.detected.make_model_guess].filter(Boolean).join(', '))}` : ''}</div></div></div>
    ${(r.issues || []).length ? `<ul class="issues">${r.issues.map(i => `<li><span class="tag ${i.severity === 'high' ? 'red' : ''}" style="padding:2px 8px">${esc(i.severity || 'low')}</span><span><b>${esc(({ plate: 'Licence plate visible', damage: 'Damage', lighting: 'Lighting', blur: 'Blurry photo', mismatch: 'Mismatch', people: 'Person in photo' }[i.kind]) || 'Note')}</b>: ${esc(i.note)}</span></li>`).join('')}</ul>` : '<p class="muted">No issues found.</p>'}
    ${r.suggested_title || r.suggested_description ? `<div class="aibox"><b class="h" style="font-size:17px">Nabo AI wrote this for you</b><div><b>${esc(r.suggested_title || '')}</b></div><div class="small">${esc(r.suggested_description || '')}</div><div class="ctrls"><button class="btn sm ink" id="use">Use it</button>${v === 'mismatch' && r.detected ? '<button class="btn sm line" id="fix">Update details to what AI saw</button>' : ''}</div></div>` : ''}
  </div>`;
}
function bindAdd() {
  const A = S.add;
  if (A.step === 1) {
    const addFiles = fs => { for (const f of fs) A.photos.push({ file: f, url: URL.createObjectURL(f) }); A.check = null; render(); };
    $('#phBtn').onclick = () => $('#ph').click();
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
  OV.load('Checking your photos…', 'Nabo AI compares the photos with your description');
  try {
    const shr = await Promise.all(A.photos.slice(0, 4).map(p => shrink(p.file, 1024)));
    await AI.init();
    if (AI.provider === 'offline' || !AI.images) {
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
  const C = { seg: d.seg, year: +d.year || 2018, area: d.area };
  const base = dayPrice(C), xm = D.events.find(e => e.id === 'xmarkets');
  A.price = { base, peak: Math.round(base * xm.mult * ((xm.boost && xm.boost[d.seg]) || 1)), note: `Baseline for a ${SEG_LABEL[d.seg].toLowerCase()} car in ${d.area}, below SIXT for the same class.` };
  render();
  try {
    S.calc = Object.assign(S.calc, C); await tuneCalcSilent(C);
    const ai = S.calcAI; if (ai && S.add.step === 4) { A.price = { base: ai.base, peak: ai.events.xmarkets || A.price.peak, note: ai.insight || A.price.note }; render(); }
  } catch (e) { /* keep baseline */ }
}
async function tuneCalcSilent(C) {
  const base = dayPrice(C), evs = D.events.map(e => ({ id: e.id, name: e.name, baseline_price: Math.round(base * e.mult * ((e.boost && e.boost[C.seg]) || 1)) }));
  const r = await AI.askJSON(`You are Nabo's pricing analyst for peer-to-peer car rental in Munich. Neighbour cars stay clearly cheaper than SIXT for the same class.
Car: ${JSON.stringify({ type: SEG_LABEL[C.seg], year: C.year, parked_in: C.area })}. Baseline €${base}/day. Peaks: ${JSON.stringify(evs)}. Stay within ±30% of each baseline.
Return JSON {"base_price":number,"events":[{"id":"xmarkets","price":number}],"insight":"one short sentence for the host"}`, { tier: 'quick' });
  const clamp = (v, b) => Math.round(Math.min(b * 1.3, Math.max(b * 0.7, +v || b)));
  const ov = {}; (r.events || []).forEach(e => { const b = evs.find(x => x.id === e.id); if (b) ov[e.id] = clamp(e.price, b.baseline_price); });
  S.calcAI = { key: calcKey(C), base: clamp(r.base_price, base), events: ov, insight: r.insight, label: AI.label() };
}
async function publish() {
  const A = S.add, d = A.details; const price = +$('#pp').value || 45;
  OV.load('Publishing…', `Putting your ${d.title.toLowerCase()} on the map in ${d.area}`);
  let img = 'img/host-estate.jpg';
  try { const s = await shrink(A.photos[0].file, 640); img = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(s.blob); }); } catch (e) {}
  const nm = ($('#hn') ? $('#hn').value : S.name).trim(); if (nm) { S.name = nm; store.set('name', nm); }
  let id = 'm' + Date.now().toString(36);
  const car = { id, title: d.title, seg: d.seg, img, color: d.colour, year: d.year, seats: d.seats, fuel: d.fuel, gear: d.gear, area: d.area, walk: 2 + Math.floor(Math.random() * 8), price, host: S.name || 'Host', pickup: ['keyless'], delivery: A.opts.delivery, handsOff: A.opts.handsOff, blurb: d.desc, feats: [], booked: [] };
  car.pos = carPos(car);
  let saved = null;
  if (DB.on) { try { saved = (await DB.call('publish', { car })).car; } catch (e) { toast('Saved on this device only: the server did not answer.'); } }
  if (saved) { id = saved.id; S.mine.unshift({ ...saved, mine: true, hostName: saved.host, host: 'You' }); DB.sync(); }
  else { S.mine.unshift({ ...car, mine: true, hostName: car.host, host: 'You', local: true }); store.set('mine', S.mine.slice(0, 5)); }
  setTimeout(() => {
    OV.hide(); S.add = { step: 1, photos: [], details: { ...A.details }, check: null, price: null, opts: A.opts };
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
  ({ find: bindFind, car: () => bindCar(id), trip: bindTrip, radar: bindRadar, host: bindHost, add: bindAdd }[r] || (() => {}))();
}
let lastRoute = '';
window.addEventListener('hashchange', () => { render(); const r = location.hash; if (r !== lastRoute) { window.scrollTo(0, 0); $('#view').focus({ preventScroll: true }); } lastRoute = r; });

/* ---------- boot ---------- */
$('#logoSlot').innerHTML = '<img src="img/nabo-wordmark.svg" alt="nabo" height="30" style="height:30px;width:auto;display:block">';
OV.init();
AI.on(p => { const el = $('#aiPill'); el.dataset.p = p; el.querySelector('span').textContent = AI.label(); });
AI.init().then(() => { DB.on = AI.db; if (DB.on) DB.sync(); if ((location.hash || '').startsWith('#find') && AI.sixtLive) loadSixtLive(); });
setInterval(() => { if (DB.on && !document.hidden) DB.sync(); }, 8000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && DB.on) DB.sync(); });
$('#bell').onclick = () => { const u = upcoming(1)[0]; if (u) push(`${u.name} · ${whenTxt(u)}`, `${u.why} Tap to see what your car earns.`, 6500, 'radar'); };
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
