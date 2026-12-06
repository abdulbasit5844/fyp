const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');
const { syncedFields, addSyncedIndexes } = require('./synced');

const driverSchema = new mongoose.Schema(
  {
    ...syncedFields,
    displayName: String,
    isPrimary: Boolean,
    isAuthorized: Boolean,
    enrolled: Boolean,
    photo: { type: String, select: false },
    lastVerifiedAt: Date,
  },
  { timestamps: true }
);

driverSchema.plugin(toJSON);
addSyncedIndexes(driverSchema);
module.exports = mongoose.model('Driver', driverSchema);
