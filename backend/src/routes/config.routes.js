const express = require('express');
const { requireRole } = require('../middleware/auth');
const config = require('../controllers/config.controller');

const router = express.Router();

router.get('/', config.get);
router.patch('/', requireRole('owner'), config.update);
router.post('/phone-topic', requireRole('owner'), config.newPhoneTopic);
router.post('/phone-test', config.testPhone);

module.exports = router;
