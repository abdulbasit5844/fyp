const syncService = require('../services/syncService');

// POST /api/sync from a vehicle unit (see backend/src/services/dashboardSync.js).
async function push(req, res) {
  res.json(await syncService.ingest(req.site, req.body, { ip: String(req.ip || '').replace(/^::ffff:/, '') }));
}

module.exports = { push };
