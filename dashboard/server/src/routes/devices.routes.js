const express = require('express');
const devices = require('../controllers/devices.controller');
const { requireEditor } = require('../middleware/auth');

const router = express.Router();
router.get('/', devices.list);
router.get('/:id', devices.get);
router.patch('/:id', requireEditor, devices.rename);
router.post('/:id/detection', requireEditor, devices.setDetection);
router.patch('/:id/settings', requireEditor, devices.updateSettings);
router.delete('/:id', requireEditor, devices.unlink);
module.exports = router;
