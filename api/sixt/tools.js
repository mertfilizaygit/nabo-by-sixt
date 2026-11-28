const { sixtTools } = require('../../lib/core');
module.exports = async (req, res) => {
  try { res.status(200).json({ tools: await sixtTools() }); }
  catch (e) { console.error('/api/sixt/tools', e.message); res.status(502).json({ error: e.message }); }
};
