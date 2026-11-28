const { ask } = require('../lib/core');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    res.status(200).json({ text: await ask(b) });
  } catch (e) { console.error('/api/ai', e.message); res.status(502).json({ error: e.message }); }
};
