const mongoose = require('mongoose');
const toJSON = require('./plugins/toJSON');
const { syncedFields, addSyncedIndexes } = require('./synced');

const contactSchema = new mongoose.Schema(
  {
    ...syncedFields,
    name: String,
    phone: String,
    email: String,
    relationship: String,
    priority: Number,
  },
  { timestamps: true }
);

contactSchema.plugin(toJSON);
addSyncedIndexes(contactSchema);
module.exports = mongoose.model('Contact', contactSchema);
