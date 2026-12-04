const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');
const { LIMITS } = require('./constants');

const crypto = require('crypto');

// A topic name nobody can guess: whoever knows it can read the notifications.
const newPhoneTopic = () => `dms-${crypto.randomBytes(15).toString('base64url')}`;

const range = ({ min, max, default: def }) => ({ type: Number, min, max, default: def });

// Per-owner monitoring settings, edited from the app's Settings screen and
// pushed to the edge device (must apply within 5 s, FR7.3).
const systemConfigSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },

    // Drowsiness, FR1.2
    earThreshold: range(LIMITS.earThreshold),
    earSustainSec: range({ ...LIMITS.sustainSec, default: 2 }),
    // Inattention, FR1.4
    headPoseThresholdDeg: range(LIMITS.headPoseDeg), // left / right
    headPitchThresholdDeg: range(LIMITS.headPitchDeg), // up / down
    headPoseSustainSec: range({ ...LIMITS.sustainSec, default: 2 }),
    // Emotion, FR1.3
    emotionSustainSec: range({ ...LIMITS.sustainSec, default: 3 }),
    // Acknowledgment window before escalation, FR3.2
    ackWindowSec: range(LIMITS.ackWindowSec),
    // 1 = least sensitive, 5 = most; scales the fusion module's thresholds.
    alertSensitivity: range(LIMITS.alertSensitivity),

    videoRecordingEnabled: { type: Boolean, default: true },
    // Owner's own WhatsApp number: gets the unknown-driver alert with a photo.
    ownerWhatsApp: {
      type: String,
      default: null,
      set: (v) => (v ? String(v).trim() : null),
      validate: {
        validator: (v) => v == null || /^\+[1-9]\d{7,14}$/.test(v),
        message: 'Use international format, e.g. +923001234567',
      },
    },
    notifications: {
      push: { type: Boolean, default: true },
      sound: { type: Boolean, default: true },
      smsFallback: { type: Boolean, default: false },
      whatsapp: { type: Boolean, default: true }, // escalations to every contact by WhatsApp
      escalationPush: { type: Boolean, default: true }, // escalations on the owner's and family's phones
    },
    // ntfy topic the household's phones subscribe to for notifications.
    phoneTopic: { type: String, default: newPhoneTopic },

    // Bumped on every change so the edge can tell whether it has the latest.
    revision: { type: Number, default: 1 },
  },
  { timestamps: true }
);

systemConfigSchema.plugin(toJSON);

systemConfigSchema.pre('save', function bumpRevision() {
  if (!this.isNew && this.isModified()) this.revision += 1;
});

systemConfigSchema.statics.newPhoneTopic = newPhoneTopic;

module.exports = mongoose.model('SystemConfig', systemConfigSchema);
