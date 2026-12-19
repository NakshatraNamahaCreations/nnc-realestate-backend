import mongoose from 'mongoose';

/**
 * One row per (lead, agent, day). Agents are expected to post a short update
 * for every active lead assigned to them each working day, so managers can see
 * who is actually working their pipeline.
 */
const dailyUpdateSchema = new mongoose.Schema(
  {
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    // Normalised to midnight so one update per lead per calendar day
    date: { type: Date, required: true, index: true },

    contactMade: { type: Boolean, default: false },
    contactMode: {
      type: String,
      enum: ['call', 'whatsapp', 'email', 'meeting', 'site_visit', 'none', ''],
      default: '',
    },

    leadStatus: {
      type: String,
      enum: ['new', 'contacted', 'qualified', 'site_visit', 'negotiation', 'won', 'lost'],
      required: true,
    },

    sentiment: { type: String, enum: ['positive', 'neutral', 'negative'], default: 'neutral' },

    update: { type: String, required: [true, 'Update note is required'], trim: true },
    nextAction: { type: String, trim: true },
    nextActionDate: { type: Date },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

// Enforce one update per lead per day
dailyUpdateSchema.index({ lead: 1, date: 1 }, { unique: true });

export default mongoose.model('DailyUpdate', dailyUpdateSchema);
