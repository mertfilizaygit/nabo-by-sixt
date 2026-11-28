const { sixtOffers } = require('../../lib/core');
module.exports = async (req, res) => {
  const q = req.query || {};
  try { const r = await sixtOffers({ q: q.q || 'München Hauptbahnhof', from: q.from, to: q.to, debug: q.debug === '1' }); res.status(200).json(Array.isArray(r) ? { offers: r } : r); }
  catch (e) { console.error('/api/sixt/offers', e.message); res.status(502).json({ error: e.message }); }
};
