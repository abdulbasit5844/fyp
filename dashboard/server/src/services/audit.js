const { AuditLog } = require('../models');

function audit(req, action, { targetType, targetId, summary } = {}) {
  return AuditLog.create({
    admin: req.admin?._id,
    adminName: req.admin?.name,
    action,
    targetType,
    targetId: targetId && String(targetId),
    summary,
    ip: String(req.ip || '').replace(/^::ffff:/, ''),
  }).catch((e) => console.warn('[audit] not saved:', e.message));
}

module.exports = audit;
