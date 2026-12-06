const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');
const { syncedFields, addSyncedIndexes, ObjectId } = require('./synced');

const eventSchema = new mongoose.Schema(
  {
    ...syncedFields,
    device: { type: ObjectId, ref: 'Device', default: null },
    deviceRemoteId: String,
    driverRemoteId: String,
    driverName: String,
    eventType: String,
    severity: String,
    status: String,
    description: String,
    signals: { type: mongoose.Schema.Types.Mixed },
    photo: { type: String, select: false }, // base64 JPEG (unknown driver)
    hasPhoto: { type: Boolean, default: false },
    location: {
      lat: Number, lng: Number, accuracyM: Number, source: String, area: String,
    },
    detectedAt: Date,
    acknowledgedAt: Date,
    acknowledgedVia: String,
    escalatedAt: Date,
    resolvedAt: Date,

    // Admin review: only on the dashboard.
    review: {
      verdict: { type: String, enum: ['confirmed', 'false_alarm', null], default: null },
      note: { type: String, maxlength: 1000 },
      by: { type: ObjectId, ref: 'Admin' },
      byName: String,
      at: Date,
    },
  },
  { timestamps: true }
);

eventSchema.plugin(toJSON);
addSyncedIndexes(eventSchema);
eventSchema.index({ detectedAt: -1 });
eventSchema.index({ owner: 1, detectedAt: -1 });
eventSchema.index({ device: 1, detectedAt: -1 });
eventSchema.index({ eventType: 1, detectedAt: -1 });
module.exports = mongoose.model('Event', eventSchema);
