const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    collectionName: {
      type: String,
      required: true,
      trim: true,
    },
    recordId: {
      type: String,
      required: true,
      trim: true,
    },
    businessId: {
      type: String,
      default: null,
      trim: true,
    },
    action: {
      type: String,
      enum: ['CREATE', 'UPDATE', 'DELETE'],
      required: true,
    },
    oldValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    newValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: 'auditlogs',
    versionKey: false,
  }
);

auditLogSchema.index({ recordId: 1, timestamp: -1 });
auditLogSchema.index({ businessId: 1, timestamp: -1 });
auditLogSchema.index({ collectionName: 1, timestamp: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
