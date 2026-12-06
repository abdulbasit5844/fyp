const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');

// Who did what on the dashboard.
const auditSchema = new mongoose.Schema(
  {
    admin: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    adminName: String,
    action: { type: String, required: true },
    targetType: String,
    targetId: String,
    summary: String,
    ip: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditSchema.plugin(toJSON);
auditSchema.index({ createdAt: -1 });
module.exports = mongoose.model('AuditLog', auditSchema);
