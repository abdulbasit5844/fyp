const express = require('express');
const events = require('../controllers/events.controller');
const { requireEditor } = require('../middleware/auth');

const router = express.Router();
router.get('/', events.list);
router.get('/:id', events.get);
router.post('/:id/resolve', requireEditor, events.resolve);
router.patch('/:id/review', requireEditor, events.review);
module.exports = router;
