import mongoose from 'mongoose';

// Extra people attached to a lead (spouse, father, CA, broker who referred, etc.)
const contactPersonSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    relation: {
      type: String,
      enum: ['self', 'spouse', 'parent', 'sibling', 'friend', 'colleague',
             'referrer', 'broker', 'decision_maker', 'other'],
      default: 'other',
    },
    isPrimary: { type: Boolean, default: false },
    notes: { type: String, trim: true },
  },
  { _id: true, timestamps: true }
);

// Who held the lead, when, and why it moved
const assignmentHistorySchema = new mongoose.Schema(
  {
    agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    assignedAt: { type: Date, default: Date.now },
    mode: { type: String, enum: ['manual', 'auto', 'reassign'], default: 'manual' },
    reason: { type: String, trim: true },
  },
  { _id: false }
);

const leadSchema = new mongoose.Schema(
  {
    // ---------- Identity ----------
    name: { type: String, required: [true, 'Lead name is required'], trim: true },
    phone: { type: String, required: [true, 'Phone number is required'], trim: true, index: true },
    altPhone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    occupation: { type: String, trim: true },
    company: { type: String, trim: true },

    // ---------- Additional contacts for follow-up ----------
    contactPersons: [contactPersonSchema],

    // ---------- Where the lead came from ----------
    source: {
      type: String,
      enum: ['website', 'walk_in', 'referral', 'portal_99acres', 'portal_magicbricks',
             'portal_housing', 'portal_nobroker', 'social_media', 'google_ads',
             'cold_call', 'newspaper', 'hoarding', 'exhibition', 'other'],
      default: 'website',
      index: true,
    },
    sourceDetail: { type: String, trim: true },   // campaign name, referrer name, portal lead id
    referredBy: { type: String, trim: true },

    // ---------- What they want ----------
    requirement: {
      purpose: { type: String, enum: ['end_use', 'investment', 'rental_income', ''], default: '' },
      propertyType: {
        type: String,
        enum: ['apartment', 'villa', 'independent_house', 'plot', 'commercial', 'office', 'farmland', ''],
        default: '',
      },
      listingType: { type: String, enum: ['sale', 'rent', ''], default: 'sale' },
      bedrooms: { type: Number, min: 0, default: 0 },
      budgetMin: { type: Number, min: 0, default: 0 },
      budgetMax: { type: Number, min: 0, default: 0 },
      areaMin: { type: Number, min: 0, default: 0 },
      preferredLocalities: [{ type: String, trim: true }],
      city: { type: String, trim: true, index: true },
      possessionTimeline: {
        type: String,
        enum: ['immediate', 'within_3_months', 'within_6_months', 'within_1_year', 'flexible', ''],
        default: '',
      },
      fundingMode: { type: String, enum: ['self_funded', 'home_loan', 'partial_loan', ''], default: '' },
      loanApproved: { type: Boolean, default: false },
      notes: { type: String, trim: true },
    },

    // ---------- Pipeline ----------
    status: {
      type: String,
      enum: ['new', 'contacted', 'qualified', 'site_visit', 'negotiation', 'won', 'lost'],
      default: 'new',
      index: true,
    },
    priority: { type: String, enum: ['hot', 'warm', 'cold'], default: 'warm', index: true },
    score: { type: Number, min: 0, max: 100, default: 0 },

    lostReason: {
      type: String,
      enum: ['budget_mismatch', 'location_mismatch', 'bought_elsewhere', 'not_responding',
             'postponed', 'loan_rejected', 'duplicate', 'other', ''],
      default: '',
    },
    lostNote: { type: String, trim: true },

    interestedProperties: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Property' }],
    shortlistedProperties: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Property' }],

    // ---------- Assignment ----------
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    assignedAt: { type: Date },
    assignmentMode: { type: String, enum: ['manual', 'auto', 'unassigned'], default: 'unassigned' },
    assignmentHistory: [assignmentHistorySchema],

    // ---------- Follow-up / daily update tracking ----------
    nextFollowUp: { type: Date, index: true },
    lastContactedAt: { type: Date },
    lastDailyUpdateAt: { type: Date, index: true },
    contactAttempts: { type: Number, default: 0 },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tags: [{ type: String, trim: true }],
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

leadSchema.index({ name: 'text', phone: 'text', email: 'text' });
leadSchema.index({ assignedTo: 1, status: 1 });

// Has today's update been posted for this lead?
leadSchema.virtual('dailyUpdateDone').get(function () {
  if (!this.lastDailyUpdateAt) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return this.lastDailyUpdateAt >= today;
});

leadSchema.virtual('isFollowUpOverdue').get(function () {
  if (!this.nextFollowUp || ['won', 'lost'].includes(this.status)) return false;
  return this.nextFollowUp < new Date();
});

// Simple lead score so hot leads float to the top of a list
leadSchema.pre('save', function (next) {
  let score = 0;
  const r = this.requirement || {};

  if (r.budgetMax > 0) score += 15;
  if (r.preferredLocalities?.length) score += 10;
  if (r.propertyType) score += 10;
  if (this.email) score += 5;
  if (r.loanApproved || r.fundingMode === 'self_funded') score += 15;
  if (r.possessionTimeline === 'immediate') score += 20;
  else if (r.possessionTimeline === 'within_3_months') score += 15;
  else if (r.possessionTimeline === 'within_6_months') score += 10;

  if (['qualified', 'site_visit', 'negotiation'].includes(this.status)) score += 15;
  if (this.priority === 'hot') score += 10;
  if (this.contactPersons?.length) score += 5;

  this.score = Math.min(100, score);
  next();
});

export default mongoose.model('Lead', leadSchema);
