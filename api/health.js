const { health } = require('../lib/core');
module.exports = (req, res) => { res.setHeader('cache-control', 'no-store'); res.status(200).json(health()); };
