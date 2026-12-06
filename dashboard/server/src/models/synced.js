// Fields every document copied from a unit carries.
const mongoose = require('mongoose');

const ObjectId = mongoose.Schema.Types.ObjectId;

const syncedFields = {
  site: { type: ObjectId, ref: 'Site', required: true },
  remoteId: { type: String, required: true },
  ownerRemoteId: String,
  owner: { type: ObjectId, ref: 'Account', default: null },
  remoteCreatedAt: Date,
  remoteUpdatedAt: Date,
};

function addSyncedIndexes(schema) {
  schema.index({ site: 1, remoteId: 1 }, { unique: true });
  schema.index({ site: 1, ownerRemoteId: 1 });
  schema.index({ owner: 1 });
}

module.exports = { syncedFields, addSyncedIndexes, ObjectId };
