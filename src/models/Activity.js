import mongoose from 'mongoose';

const activitySchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['call', 'whatsapp', 'email', 'meeting', 'site_visit', 'note', 'task'],
      required: true,
      index: true,
    },
    subject: { type: String, required: [true, 'Subject is required'], trim: true },
    notes: { type: String, trim: true },

    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property' },
    deal: { type: mongoose.Schema.Types.ObjectId, ref: 'Deal' },

    // Scheduling / follow-up
    scheduledAt: { type: Date, index: true },
    completedAt: { type: Date },
    status: {
      type: String,
      enum: ['pending', 'completed', 'cancelled'],
      default: 'pending',
      index: true,
    },
    outcome: {
      type: String,
      enum: ['interested', 'not_interested', 'no_answer', 'callback_later', 'visit_done', 'other', ''],
      default: '',
    },

    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

export default mongoose.model('Activity', activitySchema);
