const express = require('express');
const auth = require('../controllers/auth.controller');
const { requireAdmin } = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');

const router = express.Router();
router.post('/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: 'Too many sign-in attempts. Wait 15 minutes.' }), auth.login);
router.post('/logout', auth.logout);
router.get('/me', requireAdmin, auth.me);
router.post('/password', requireAdmin, auth.changePassword);
module.exports = router;
