// Dashboard settings: units and their sync keys, admins, the command queue
// and the audit log.
const express = require('express');
const sites = require('../controllers/sites.controller');
const admins = require('../controllers/admins.controller');
const { requireEditor } = require('../middleware/auth');

const router = express.Router();
router.get('/sites', sites.list);
router.post('/sites', requireEditor, sites.create);
router.patch('/sites/:id', requireEditor, sites.update);
router.post('/sites/:id/rotate-key', requireEditor, sites.rotate);

router.get('/admins', admins.list);
router.post('/admins', requireEditor, admins.create);
router.post('/admins/:id/reset-password', requireEditor, admins.resetPassword);
router.delete('/admins/:id', requireEditor, admins.remove);

router.get('/commands', admins.commands);
router.post('/commands/:id/cancel', requireEditor, admins.cancelCommand);
router.get('/audit', admins.auditLog);
module.exports = router;
