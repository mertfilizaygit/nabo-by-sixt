/* Nabo AI layer + Earnings Radar pricing model.
   Provider order: Claude (artifact `sample` capability) -> SIXT LLM Gateway via our server (/api/ai) -> offline baseline. */
(function () {
  const D = window.NABO_DATA;
  const listeners = [];
  const AI = {
    provider: 'checking', images: false, sixtLive: false, db: false, _s: null, _ready: null,
    on(fn) { listeners.push(fn); fn(this.provider); },
    label() {
      return { claude: 'Nabo AI · Claude', gateway: 'Nabo AI · SIXT LLM Gateway', offline: 'Nabo AI offline · baseline model', checking: 'Connecting Nabo AI…' }[this.provider];
    },
    init() {
      if (this._ready) return this._ready;
      this._ready = (async () => {
        // 1) server mode (SIXT LLM Gateway + SIXT MCP behind /api)
        try {
          const r = await fetch('api/health', { cache: 'no-store' });
          if (r.ok) { const j = await r.json(); this.db = !!(j && j.db); if (j && j.ai) { this.provider = 'gateway'; this.images = true; this.sixtLive = !!j.sixt; return done(); } }
        } catch (e) { /* not served by our server */ }
        // 2) Claude-hosted artifact
        if (window.claude && typeof window.claude.use === 'function') {
          try { this._s = await window.claude.use('sample'); } catch (e) { this._s = null; }
          if (this._s) {
            this.provider = 'claude';
            try { const lim = await this._s.limits(); this.images = !!(lim && lim.images); } catch (e) { this.images = false; }
            return done();
          }
        }
        this.provider = 'offline'; return done();
      })();
      const self = this;
      function done() { listeners.forEach(f => { try { f(self.provider); } catch (e) {} }); }
      return this._ready;
    },
    async ask(prompt, { images = [], tier = 'quick' } = {}) {
      await this.init();
      if (this.provider === 'claude') {
        const opts = { modelTier: tier, cache: false };
        if (images.length && this.images) opts.images = images;
        const r = await this._s(prompt, opts);
        return r.text;
      }
      if (this.provider === 'gateway') {
        const imgs = await Promise.all(images.map(blobToDataURL));
        const r = await fetch('api/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt, images: imgs, tier }) });
        if (!r.ok) throw Object.assign(new Error('Gateway error ' + r.status), { code: 'gateway' });
        const j = await r.json(); return j.text;
      }
      throw Object.assign(new Error('AI is offline in this view'), { code: 'offline' });
    },
    async askJSON(prompt, opts) {
      const text = await this.ask(prompt + '\n\nReply with one JSON object only, no prose, no code fences.', opts);
      return parseJSON(text);
    }
  };
  function parseJSON(t) {
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b < a) throw Object.assign(new Error('AI answer was not JSON'), { code: 'parse' });
    return JSON.parse(t.slice(a, b + 1));
  }
  function blobToDataURL(b) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); }); }

  // Downscale a photo before sending it to the model
  async function shrink(file, max = 1024) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      // brightness for the offline check
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let sum = 0, n = 0;
      for (let i = 0; i < d.length; i += 40) { sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; }
      const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.85));
      return { blob, w: c.width, h: c.height, brightness: sum / n };
    } finally { URL.revokeObjectURL(url); }
  }

  // ---------- Earnings Radar model ----------
  const DAY = 86400000;
  const d0 = s => new Date(s + 'T00:00:00');
  const PAYOUT = { self: 0.75, handsoff: 0.55 };
  const BASE_UTIL = 0.55;
  function monthsFrom(startKey, n) {
    const [y, m] = startKey.split('-').map(Number); const out = [];
    for (let i = 0; i < n; i++) { const dt = new Date(y, m - 1 + i, 1); out.push({ y: dt.getFullYear(), m: dt.getMonth() }); }
    return out;
  }
  function daysIn(y, m) { return new Date(y, m + 1, 0).getDate(); }
  function isWeekend(dt) { const w = dt.getDay(); return w === 0 || w === 6; }
  function eventOn(dt) { return D.events.find(e => dt >= d0(e.start) && dt <= d0(e.end)); }
  function evMult(e, seg) { return e.mult * ((e.boost && e.boost[seg]) || 1); }

  /* opts: {availability: 'weekends'|'most', handsOffEvents: ['wiesn'], overrides: {base, events:{id:price}}} */
  function radar(car, opts = {}) {
    const availability = opts.availability || 'weekends';
    const handsOff = new Set(opts.handsOffEvents || []);
    const ov = opts.overrides || {};
    const base = ov.base || car.price;
    const priceFor = e => (ov.events && ov.events[e.id]) || Math.round(base * evMult(e, car.seg));
    const months = monthsFrom('2026-12', 12).map(({ y, m }) => {
      let earn = 0, days = 0; const evs = new Set();
      for (let d = 1; d <= daysIn(y, m); d++) {
        const dt = new Date(y, m, d); const e = eventOn(dt);
        if (e && handsOff.has(e.id)) { earn += priceFor(e) * e.util * PAYOUT.handsoff; days++; evs.add(e.id); continue; }
        const avail = availability === 'most' ? 0.6 : (isWeekend(dt) ? 1 : 0);
        if (!avail) continue;
        if (e) { earn += avail * priceFor(e) * e.util * PAYOUT.self; evs.add(e.id); }
        else earn += avail * base * BASE_UTIL * (availability === 'most' ? 0.8 : 1) * PAYOUT.self;
        days += avail;
      }
      const label = new Date(y, m, 1).toLocaleString('en-GB', { month: 'short' });
      return { key: `${y}-${String(m + 1).padStart(2, '0')}`, label, year: y, earn: Math.round(earn), days: Math.round(days), events: [...evs] };
    });
    const total = months.reduce((s, x) => s + x.earn, 0);
    // headline numbers (the pitch line): weekends self-hosted per month; Wiesn left to SIXT
    let wk = 0, wkN = 0;
    monthsFrom('2026-12', 12).forEach(({ y, m }) => {
      let e = 0; for (let d = 1; d <= daysIn(y, m); d++) { const dt = new Date(y, m, d); if (isWeekend(dt)) { const ev = eventOn(dt); e += (ev ? priceFor(ev) * ev.util : base * BASE_UTIL) * PAYOUT.self; } }
      wk += e; wkN++;
    });
    const wiesn = D.events.find(e => e.id === 'wiesn');
    const wDays = Math.round((d0(wiesn.end) - d0(wiesn.start)) / DAY) + 1;
    const eventCards = D.events.map(e => {
      const n = Math.round((d0(e.end) - d0(e.start)) / DAY) + 1, p = priceFor(e);
      return { ev: e, days: n, price: p, self: Math.round(n * p * e.util * PAYOUT.self), handsoff: Math.round(n * p * e.util * PAYOUT.handsoff) };
    });
    return {
      base, months, total,
      weekendMonthly: Math.round(wk / wkN),
      wiesnHandsOff: Math.round(wDays * priceFor(wiesn) * wiesn.util * PAYOUT.handsoff),
      wiesnDays: wDays, eventCards
    };
  }

  function upcoming(n = 4) {
    const t = d0(D.today);
    return D.events.filter(e => d0(e.end) >= t).sort((a, b) => d0(a.start) - d0(b.start)).slice(0, n)
      .map(e => ({ ...e, inDays: Math.max(0, Math.round((d0(e.start) - t) / DAY)) }));
  }

  window.NaboAI = { AI, shrink, radar, upcoming, PAYOUT, d0 };
})();
