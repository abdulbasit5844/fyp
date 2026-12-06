const express = require('express');
const users = require('../controllers/users.controller');
const { requireEditor } = require('../middleware/auth');

const router = express.Router();
router.get('/', users.list);
router.get('/:id', users.get);
router.post('/:id/suspend', requireEditor, users.suspend);
router.post('/:id/unsuspend', requireEditor, users.unsuspend);
router.post('/:id/reset-password', requireEditor, users.resetPassword);
router.delete('/:id', requireEditor, users.remove);
module.exports = router;
