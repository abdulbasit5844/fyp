const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');
const { syncedFields, addSyncedIndexes } = require('./synced');

// An owner's alert settings on one unit (thresholds, notifications).
const settingsSchema = new mongoose.Schema(
  {
    ...syncedFields,
    values: { type: mongoose.Schema.Types.Mixed, default: {} },
    revision: Number,
  },
  { timestamps: true, minimize: false }
);

settingsSchema.plugin(toJSON);
addSyncedIndexes(settingsSchema);
module.exports = mongoose.model('Settings', settingsSchema);
