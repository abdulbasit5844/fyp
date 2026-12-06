const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');

const ObjectId = mongoose.Schema.Types.ObjectId;

const COMMAND_TYPES = [
  'suspend_user', 'unsuspend_user', 'reset_password', 'delete_user',
  'unlink_device', 'rename_device', 'set_detection', 'update_settings', 'resolve_event',
];

// An admin action waiting for a unit: handed over on its next sync, done when
// the unit reports the result.
const commandSchema = new mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true },
    type: { type: String, enum: COMMAND_TYPES, required: true },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    summary: String, // human readable, for the queue page
    account: { type: ObjectId, ref: 'Account', default: null },
    device: { type: ObjectId, ref: 'Device', default: null },
    event: { type: ObjectId, ref: 'Event', default: null },
    status: { type: String, enum: ['pending', 'sent', 'done', 'failed', 'cancelled'], default: 'pending' },
    attempts: { type: Number, default: 0 },
    sentAt: Date,
    doneAt: Date,
    error: String,
    result: mongoose.Schema.Types.Mixed,
    createdBy: { type: ObjectId, ref: 'Admin', default: null }, // null: the dashboard itself (enforcing a suspension)
    createdByName: String,
  },
  { timestamps: true, minimize: false }
);

commandSchema.plugin(toJSON);
commandSchema.index({ site: 1, status: 1, createdAt: 1 });
commandSchema.index({ createdAt: -1 });
commandSchema.statics.TYPES = COMMAND_TYPES;
module.exports = mongoose.model('Command', commandSchema);
