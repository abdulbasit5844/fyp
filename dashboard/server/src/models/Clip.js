const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');
const { syncedFields, addSyncedIndexes } = require('./synced');

// Metadata only: the video stays on the unit.
const clipSchema = new mongoose.Schema(
  {
    ...syncedFields,
    eventRemoteId: String,
    status: String,
    sizeBytes: Number,
    durationSec: Number,
  },
  { timestamps: true }
);

clipSchema.plugin(toJSON);
addSyncedIndexes(clipSchema);
clipSchema.index({ site: 1, eventRemoteId: 1 });
module.exports = mongoose.model('Clip', clipSchema);
