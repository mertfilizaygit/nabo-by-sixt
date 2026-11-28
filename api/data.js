// Shared data (listings, bookings, chats) in Upstash Redis. POST { op, uid, ... }
const { handle } = require('../lib/db');
module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    res.status(200).json(await handle(b));
  } catch (e) { if (!e.status) console.error('/api/data', e.message); res.status(e.status || 500).json({ error: e.message, code: e.code }); }
};
