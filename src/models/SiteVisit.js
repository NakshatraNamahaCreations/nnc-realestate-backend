import mongoose from 'mongoose';

/**
 * A site visit / inspection — the field activity that moves a lead forward.
 * Mirrors the classic inspection form: visit date, status, time in/out, remark.
 */
const siteVisitSchema = new mongoose.Schema(
  {
    // --- who / what is being visited -------------------------------------
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', index: true },
    contact: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', index: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', index: true },

    // Free-text fallback when the site is not yet a listing in the system
    siteName: { type: String, trim: true },
    siteAddress: { type: String, trim: true },

    // --- the form fields --------------------------------------------------
    visitDate: {
      type: Date,
      required: [true, 'Visit date is required'],
      index: true,
    },
    visitStatus: {
      type: String,
      enum: ['scheduled', 'confirmed', 'completed', 'no_show', 'cancelled', 'rescheduled'],
      default: 'scheduled',
      index: true,
    },
    timeIn: { type: String, trim: true },    // "10:30" — kept as HH:mm, paired with visitDate
    timeOut: { type: String, trim: true },
    visitNotes: { type: String, trim: true },
    remark: { type: String, trim: true },

    // --- outcome ----------------------------------------------------------
    interestLevel: {
      type: String,
      enum: ['very_interested', 'interested', 'neutral', 'not_interested'],
    },
    feedback: { type: String, trim: true },
    rating: { type: Number, min: 1, max: 5 },
    objections: [{ type: String, trim: true }],
    nextAction: { type: String, trim: true },
    nextActionDate: { type: Date },

    accompaniedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    visitorCount: { type: Number, min: 1, default: 1 },

    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

siteVisitSchema.index({ visitDate: -1, visitStatus: 1 });

/** Minutes spent on site, when both times were recorded. */
siteVisitSchema.virtual('durationMinutes').get(function () {
  if (!this.timeIn || !this.timeOut) return null;
  const toMin = (t) => {
    const [h, m] = String(t).split(':').map(Number);
    if (Number.isNaN(h)) return null;
    return h * 60 + (m || 0);
  };
  const a = toMin(this.timeIn);
  const b = toMin(this.timeOut);
  if (a == null || b == null) return null;
  return b >= a ? b - a : null;     // overnight visits are not a real case here
});

siteVisitSchema.virtual('isUpcoming').get(function () {
  return ['scheduled', 'confirmed', 'rescheduled'].includes(this.visitStatus)
    && this.visitDate
    && this.visitDate.getTime() >= Date.now();
});

export default mongoose.model('SiteVisit', siteVisitSchema);
