const express = require('express');
const events = require('../controllers/events.controller');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/', events.list);
router.get('/active', events.active);
router.get('/storage', events.storage);
router.post('/delete', requireRole('owner'), events.remove);
router.get('/:id', events.get);
router.post('/:id/acknowledge', events.acknowledge);

module.exports = router;
