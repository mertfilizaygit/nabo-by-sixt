// Shared data for Nabo: listings, bookings and chats in Upstash Redis (REST API, no dependencies).
// Vercel's Upstash integration sets KV_REST_API_URL + KV_REST_API_TOKEN; plain Upstash uses UPSTASH_REDIS_REST_*.
// There are no accounts: each device has a random id (uid) that it sends with every call.
const { ask } = require('./core');

// accept any prefix the integration was given (KV_, STORAGE_, ...): <PREFIX>_REST_API_URL + <PREFIX>_REST_API_TOKEN
function creds() {
  const E = process.env;
  if (E.UPSTASH_REDIS_REST_URL && E.UPSTASH_REDIS_REST_TOKEN) return [E.UPSTASH_REDIS_REST_URL, E.UPSTASH_REDIS_REST_TOKEN];
  const k = Object.keys(E).find(k => /REST_API_URL$/.test(k) && E[k.replace(/URL$/, 'TOKEN')]);
  return k ? [E[k], E[k.replace(/URL$/, 'TOKEN')]] : ['', ''];
}
const [RAW_URL, TOKEN] = creds();
const URL_ = RAW_URL.replace(/\/$/, '');
const ready = () => !!(URL_ && TOKEN);
const K = { listings: 'nabo:listings', bookings: 'nabo:bookings', chat: c => 'nabo:chat:' + c, lock: id => 'nabo:lock:' + id };

async function redis(cmds) {
  const r = await fetch(URL_ + '/pipeline', { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(cmds), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`DB ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()).map(x => { if (x.error) throw new Error('DB: ' + x.error); return x.result; });
}
const one = async c => (await redis([c]))[0];
const parseHash = a => { const o = {}; for (let i = 0; i < (a || []).length; i += 2) { try { o[a[i]] = JSON.parse(a[i + 1]); } catch (e) {} } return o; };
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const str = (v, n) => String(v ?? '').slice(0, n);
const d0 = s => new Date(s + 'T00:00:00').getTime();
const overlap = (a, b) => d0(a.from) <= d0(b.to) && d0(a.to) >= d0(b.from);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s));
const newCode = p => p + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();

async function getBooking(code) { const v = await one(['HGET', K.bookings, code]); if (!v) throw fail(404, 'Booking not found'); return JSON.parse(v); }
const saveBooking = b => one(['HSET', K.bookings, b.code, JSON.stringify(b)]);

const ops = {
  // everything a device needs in one call
  async state({ uid }) {
    const [L, B] = await redis([['HGETALL', K.listings], ['HGETALL', K.bookings]]);
    const listings = Object.values(parseHash(L)).filter(l => !l.removed);
    const bookings = Object.values(parseHash(B));
    const booked = {};
    bookings.filter(b => b.type !== 'sixt' && b.status === 'confirmed').forEach(b => (booked[b.carId] = booked[b.carId] || []).push([b.from, b.to]));
    const trips = bookings.filter(b => b.uid === uid).sort((a, b) => b.createdAt - a.createdAt).slice(0, 20);
    const host = bookings.filter(b => b.owner === uid && b.status !== 'cancelled').sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
    // unread messages per booking, seen from this device's side
    const mine = [...trips.filter(b => b.type !== 'sixt').map(b => [b, 'driver']), ...host.map(b => [b, 'host'])].slice(0, 40);
    const chats = mine.length ? await redis(mine.map(([b]) => ['LRANGE', K.chat(b.code), -30, -1])) : [];
    const unread = {}, last = {};
    mine.forEach(([b, role], i) => {
      const msgs = (chats[i] || []).map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean);
      const seen = (b.seen && b.seen[role]) || 0;
      const n = msgs.filter(m => m.from !== role && m.at > seen).length;
      if (n) unread[role + ':' + b.code] = n;
      const m = msgs.filter(m => m.from !== role).pop(); if (m) last[role + ':' + b.code] = m;
    });
    return { listings, booked, trips, host, unread, last, now: Date.now() };
  },
  async publish({ uid, car }) {
    if (!car || !car.title) throw fail(400, 'Missing car');
    if (String(car.img || '').length > 400000) throw fail(413, 'Photo too large');
    const c = {
      id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), owner: uid, title: str(car.title, 40), seg: str(car.seg, 20), img: str(car.img, 400000),
      color: str(car.color, 30), year: +car.year || 2018, seats: Math.min(9, Math.max(1, +car.seats || 5)), fuel: str(car.fuel, 30), gear: str(car.gear, 20), area: str(car.area, 30),
      pos: Array.isArray(car.pos) ? car.pos.slice(0, 2).map(Number) : null, walk: Math.min(15, Math.max(1, +car.walk || 5)), price: Math.min(400, Math.max(10, +car.price || 45)),
      host: str(car.host || 'Host', 30), pickup: ['keyless'], delivery: !!car.delivery, handsOff: !!car.handsOff, blurb: str(car.blurb, 400), feats: [], booked: [], createdAt: Date.now()
    };
    await one(['HSET', K.listings, c.id, JSON.stringify(c)]);
    return { car: c };
  },
  async listing({ uid, id, paused, remove }) {
    const v = await one(['HGET', K.listings, id]); if (!v) throw fail(404, 'Listing not found');
    const c = JSON.parse(v); if (c.owner !== uid) throw fail(403, 'Not your car');
    if (remove) c.removed = true; if (paused !== undefined) c.paused = !!paused;
    await one(['HSET', K.listings, id, JSON.stringify(c)]);
    return { car: c };
  },
  async book({ uid, name, booking: x }) {
    if (!x || !isDate(x.from) || !isDate(x.to) || d0(x.to) < d0(x.from)) throw fail(400, 'Bad dates');
    const b = {
      code: newCode(x.type === 'sixt' ? 'SX' : 'NB'), type: x.type === 'sixt' ? 'sixt' : 'nabo', carId: str(x.carId, 40), offerId: str(x.offerId, 10), uid, driverName: str(name || 'A Nabo driver', 30),
      from: x.from, to: x.to, pickup: str(x.pickup, 10), total: Math.max(0, Math.round(+x.total || 0)), title: str(x.title, 60), hostName: str(x.hostName, 30),
      owner: null, status: 'confirmed', stage: 'booked', createdAt: Date.now(), seen: {}
    };
    if (b.type === 'nabo') {
      const lock = K.lock(b.carId);
      if (!(await one(['SET', lock, uid, 'NX', 'PX', 5000]))) throw fail(409, 'Someone is booking this car right now. Try again in a few seconds.', 'busy');
      try {
        const [L, B] = await redis([['HGET', K.listings, b.carId], ['HGETALL', K.bookings]]);
        if (L) { const c = JSON.parse(L); if (c.removed || c.paused) throw fail(409, 'This car is not available any more.', 'gone'); b.owner = c.owner; b.hostName = c.host; b.title = c.title; }
        const clash = Object.values(parseHash(B)).find(o => o.type === 'nabo' && o.carId === b.carId && o.status === 'confirmed' && overlap(o, b));
        if (clash) throw fail(409, 'Someone just booked this car for these dates.', 'taken');
        await saveBooking(b);
      } finally { await one(['DEL', lock]).catch(() => {}); }
    } else await saveBooking(b);
    return { booking: b };
  },
  async booking({ uid, code, patch = {} }) {
    const b = await getBooking(code);
    if (b.uid !== uid) throw fail(403, 'Not your booking');
    if (['booked', 'driving'].includes(patch.stage)) b.stage = patch.stage;
    if (['cancelled', 'done'].includes(patch.status) && b.status === 'confirmed') { b.status = patch.status; b.endedAt = Date.now(); }
    for (const k of ['pickupLog', 'returnLog']) if (patch[k] && typeof patch[k] === 'object') b[k] = JSON.parse(JSON.stringify(patch[k]).slice(0, 6000));
    if (patch.rating >= 1 && patch.rating <= 5) b.rating = Math.round(patch.rating);
    b.updatedAt = Date.now(); await saveBooking(b);
    return { booking: b };
  },
  async chat({ uid, code, as }) {
    const b = await getBooking(code), role = roleOf(b, uid, as);
    const msgs = (await one(['LRANGE', K.chat(code), 0, -1]) || []).map(x => JSON.parse(x));
    b.seen = b.seen || {}; b.seen[role] = Date.now(); await saveBooking(b);
    return { messages: msgs, role };
  },
  async send({ uid, code, as, text, car = {} }) {
    const b = await getBooking(code), role = roleOf(b, uid, as);
    text = str(text, 600).trim(); if (!text) throw fail(400, 'Empty message');
    await one(['RPUSH', K.chat(code), JSON.stringify({ from: role, text, at: Date.now() })]);
    // demo listings have no real host on Nabo: the AI answers as the host so the flow still works
    if (role === 'driver' && !b.owner) {
      const hist = (await one(['LRANGE', K.chat(code), -8, -1]) || []).map(x => JSON.parse(x));
      let reply;
      try {
        reply = await ask({ tier: 'quick', prompt: `You are ${str(car.host, 30)}, a private person in Munich's ${str(car.area, 30)} who rents out a ${str(car.color, 30).toLowerCase()} ${str(car.title, 40).toLowerCase()} on Nabo (peer-to-peer car rental by SIXT). The driver ${b.driverName} booked it for ${b.from} to ${b.to}, pickup: ${b.pickup === 'meet' ? 'you meet them at the car' : 'keyless with their phone'}. The car is parked ${+car.walk || 5} minutes' walk from them in ${str(car.area, 30)}.
Chat so far: ${JSON.stringify(hist.map(m => (m.from === 'driver' ? 'Driver: ' : 'You: ') + m.text))}
Reply as ${str(car.host, 30)} in one or two short, friendly sentences, in the language of the driver's last message. Be concrete and helpful. Do not invent prices, fees or street names: the exact spot is in the app under Directions. Reply with the message text only.` });
        reply = String(reply || '').trim().replace(/^["']|["']$/g, '').slice(0, 400);
      } catch (e) { reply = 'Thanks for the message! I\'ll get back to you shortly.'; }
      await one(['RPUSH', K.chat(code), JSON.stringify({ from: 'host', text: reply || 'See you soon!', at: Date.now() + 1, ai: true })]);
    }
    return ops.chat({ uid, code, as: role });
  }
};
function roleOf(b, uid, as) {
  if (as === 'host' && b.owner === uid) return 'host';
  if (b.uid === uid) return 'driver';
  if (b.owner === uid) return 'host';
  throw fail(403, 'Not your booking');
}

async function handle(body = {}) {
  if (!ready()) throw fail(503, 'Database is not connected', 'nodb');
  const op = ops[body.op]; if (!op) throw fail(400, 'Unknown op');
  const uid = str(body.uid, 64); if (!/^[a-z0-9]{16,64}$/i.test(uid)) throw fail(400, 'Bad device id');
  return op({ ...body, uid });
}

module.exports = { handle, ready };
