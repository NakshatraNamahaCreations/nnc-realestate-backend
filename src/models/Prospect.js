import mongoose from 'mongoose';

/**
 * A raw enquiry that has not been qualified yet. Prospects are deliberately
 * light — just enough to call someone back. Once the requirement is understood
 * the prospect is converted into a Lead and marked `converted`.
 */
const prospectSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required'], trim: true },
    phone: { type: String, required: [true, 'Phone number is required'], trim: true, index: true },
    email: { type: String, trim: true, lowercase: true },

    source: {
      type: String,
      enum: ['website', 'walk_in', 'referral', 'portal_99acres', 'portal_magicbricks',
             'portal_housing', 'portal_nobroker', 'social_media', 'google_ads',
             'cold_call', 'newspaper', 'hoarding', 'exhibition', 'bulk_import', 'other'],
      default: 'website',
      index: true,
    },
    sourceDetail: { type: String, trim: true },
    campaign: { type: String, trim: true },

    // Loose free-text interest — no structured requirement until qualification
    enquiryFor: {
      type: String,
      enum: ['buy', 'rent', 'sell', 'lease', 'investment', 'not_sure', ''],
      default: '',
    },
    interestedIn: { type: String, trim: true },        // "2 BHK near Velachery"
    budgetText: { type: String, trim: true },          // "around 70-80 lakhs"
    city: { type: String, trim: true },
    message: { type: String, trim: true },             // what they actually wrote

    status: {
      type: String,
      enum: ['new', 'attempted', 'contacted', 'qualified', 'converted', 'junk', 'dropped'],
      default: 'new',
      index: true,
    },
    dropReason: { type: String, trim: true },

    // Starred by hand — the enquiries worth coming back to first.
    shortlisted: { type: Boolean, default: false, index: true },

    callAttempts: { type: Number, default: 0, min: 0 },
    lastAttemptAt: { type: Date },
    nextFollowUp: { type: Date, index: true },

    // Set when the prospect becomes a real lead
    convertedToLead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead' },
    convertedAt: { type: Date },
    convertedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

prospectSchema.index({ name: 'text', phone: 'text', email: 'text' });

export default mongoose.model('Prospect', prospectSchema);
