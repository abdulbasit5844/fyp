const mongoose = require('mongoose');

// How far this unit has synced each kind of record to the admin dashboard
// (last updatedAt and _id sent), so it carries on after being offline.
const syncStateSchema = new mongoose.Schema(
  {
    _id: { type: String }, // 'dashboard'
    cursors: { type: mongoose.Schema.Types.Mixed, default: {} },
    lastFullAt: Date,
    lastOkAt: Date,
    lastError: String,
  },
  { timestamps: true, minimize: false }
);

module.exports = mongoose.model('SyncState', syncStateSchema);
