const express = require('express');
const config = require('../config');
const { requireAdmin, requireSite } = require('../middleware/auth');
const stats = require('../controllers/stats.controller');
const events = require('../controllers/events.controller');
const search = require('../controllers/search.controller');
const sync = require('../controllers/sync.controller');
const live = require('../services/live');

const router = express.Router();

router.get('/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// Vehicle units. Checked before the (large) body is read.
router.post('/sync', requireSite, express.json({ limit: config.syncBodyLimit }), sync.push);

router.use(express.json({ limit: '200kb' }));
router.use('/auth', require('./auth.routes'));

// Everything below needs a signed-in admin.
router.use(requireAdmin);
router.get('/stream', live.subscribe);
router.get('/stats/overview', stats.overview);
router.get('/search', search.search);
router.get('/alerts', events.alerts);
router.use('/users', require('./users.routes'));
router.use('/devices', require('./devices.routes'));
router.use('/events', require('./events.routes'));
router.use('/admin', require('./admin.routes'));

module.exports = router;
