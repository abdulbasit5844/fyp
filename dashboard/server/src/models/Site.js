const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');

// One Raspberry Pi backend that syncs to the dashboard. It signs its sync
// requests with a key the dashboard issued ("<siteId>.<secret>"); only a hash
// of the secret is stored.
const siteSchema = new mongoose.Schema(
  {
    siteId: { type: String, required: true, unique: true, trim: true, match: /^[a-z0-9][a-z0-9._-]{1,62}$/i },
    name: { type: String, trim: true, maxlength: 100, default: '' },
    keyHash: { type: String, required: true, select: false, private: true },
    keyHint: String, // last 4 characters, to tell keys apart
    enabled: { type: Boolean, default: true },
    lastSyncAt: Date,
    lastFullSyncAt: Date,
    lastIp: String,
    version: String,
    syncCount: { type: Number, default: 0 },
    lastError: String,
  },
  { timestamps: true }
);

siteSchema.plugin(toJSON);
module.exports = mongoose.model('Site', siteSchema);
