import mongoose from 'mongoose';

const dealSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },

    dealValue: { type: Number, required: true, min: 0 },
    commissionPercent: { type: Number, min: 0, max: 100, default: 2 },
    commissionAmount: { type: Number, min: 0, default: 0 },
    tokenAmount: { type: Number, min: 0, default: 0 },

    stage: {
      type: String,
      enum: ['proposal', 'negotiation', 'agreement', 'registration', 'closed_won', 'closed_lost'],
      default: 'proposal',
      index: true,
    },

    expectedCloseDate: { type: Date },
    actualCloseDate: { type: Date },
    notes: { type: String, trim: true },

    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

// Keep commission amount in sync with value + percent
dealSchema.pre('save', function (next) {
  if (this.dealValue != null && this.commissionPercent != null) {
    this.commissionAmount = Math.round((this.dealValue * this.commissionPercent) / 100);
  }
  next();
});

export default mongoose.model('Deal', dealSchema);
