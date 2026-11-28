const { sixtOffers } = require('../../lib/core');
module.exports = async (req, res) => {
  const q = req.query || {};
  try { res.status(200).json({ offers: await sixtOffers({ q: q.q || 'München Hauptbahnhof', from: q.from, to: q.to }) }); }
  catch (e) { console.error('/api/sixt/offers', e.message); res.status(502).json({ error: e.message }); }
};
