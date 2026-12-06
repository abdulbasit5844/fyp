const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');
const { syncedFields, addSyncedIndexes, ObjectId } = require('./synced');

// One notification the unit sent (or tried to) for an event.
const alertSchema = new mongoose.Schema(
  {
    ...syncedFields,
    event: { type: ObjectId, ref: 'Event', default: null },
    eventRemoteId: String,
    alertType: String,
    channel: String,
    deliveryStatus: String,
    error: String,
    attempts: Number,
    sentAt: Date,
  },
  { timestamps: true }
);

alertSchema.plugin(toJSON);
addSyncedIndexes(alertSchema);
alertSchema.index({ remoteCreatedAt: -1 });
alertSchema.index({ event: 1 });
module.exports = mongoose.model('Alert', alertSchema);
