const express = require('express');
const { requireRole } = require('../middleware/auth');
const power = require('../services/systemPower');
const ws = require('../realtime/wsHub');
const ApiError = require('../utils/ApiError');

const router = express.Router();

// Turn off or restart the vehicle unit safely. Owner only: it stops monitoring
// until someone switches the unit on again.
router.post('/power', requireRole('owner'), async (req, res) => {
  const { action } = req.body || {};
  if (!power.isAction(action)) throw ApiError.badRequest('action must be "poweroff" or "reboot"');
  const r = await power.request(action);
  if (!r.ok) return res.status(503).json({ error: r.error });
  ws.broadcast(req.ownerId, 'system_power', { action, by: req.user.name });
  return res.status(202).json({
    message: action === 'poweroff'
      ? 'Shutting down. Wait about 20 seconds, until the green light on the unit stops blinking, then unplug it.'
      : 'Restarting. The unit is back in about a minute.',
  });
});

module.exports = router;
