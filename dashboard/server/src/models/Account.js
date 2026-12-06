const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');

const ObjectId = mongoose.Schema.Types.ObjectId;

// The same app account on one unit. An email used on two units (two cars)
// is one Account with two links.
const linkSchema = new mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true },
    remoteId: { type: String, required: true }, // the user's id in that unit's database
    role: String,
    ownerRemoteId: String, // family / guest: whose vehicle
    isActive: { type: Boolean, default: true }, // the owner can switch a family member off in the app
    suspended: { type: Boolean, default: false }, // as the unit last reported it
    lastLoginAt: Date,
    createdAt: Date,
    syncedAt: Date,
  },
  { _id: false }
);

const accountSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, trim: true, default: '' },
    role: { type: String, default: 'owner' }, // owner beats family beats guest across links
    owner: { type: ObjectId, ref: 'Account', default: null }, // family / guest
    links: { type: [linkSchema], default: [] },

    // Set by an admin; enforced on every unit the account is on.
    suspended: { type: Boolean, default: false },
    suspendedAt: Date,
    suspendReason: { type: String, maxlength: 300 },
    pendingDelete: { type: Boolean, default: false },
    deleteRequestedAt: Date,

    lastLoginAt: Date,
    joinedAt: Date,
  },
  { timestamps: true }
);

accountSchema.plugin(toJSON);
accountSchema.index({ 'links.site': 1, 'links.remoteId': 1 });
accountSchema.index({ name: 1 });
accountSchema.index({ joinedAt: -1 });

module.exports = mongoose.model('Account', accountSchema);
