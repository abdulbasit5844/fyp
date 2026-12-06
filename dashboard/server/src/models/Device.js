const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');
const { syncedFields, addSyncedIndexes } = require('./synced');

// A vehicle unit (one car). An account can have several.
const deviceSchema = new mongoose.Schema(
  {
    ...syncedFields,
    deviceId: { type: String, required: true },
    name: String,
    online: Boolean, // as the unit's backend last saw it
    lastSeenAt: Date,
    currentState: String,
    stateUpdatedAt: Date,
    monitoring: Boolean,
    identity: String,
    driverPresent: Boolean,
    detectionEnabled: Boolean,
    activeDriverName: String,
    lastLocation: { lat: Number, lng: Number },
    pipelineVersion: String,
  },
  { timestamps: true }
);

deviceSchema.plugin(toJSON);
addSyncedIndexes(deviceSchema);
deviceSchema.index({ deviceId: 1 });
deviceSchema.index({ name: 1 });

module.exports = mongoose.model('Device', deviceSchema);
