import mongoose from 'mongoose';

/** One unit configuration inside a project: "2 BHK — 1150 sqft — ₹78 L". */
const unitTypeSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true },                 // "2 BHK Type A"
    bedrooms: { type: Number, min: 0, default: 0 },
    bathrooms: { type: Number, min: 0, default: 0 },
    carpetArea: { type: Number, min: 0, default: 0 },
    builtUpArea: { type: Number, min: 0, default: 0 },
    areaUnit: { type: String, enum: ['sqft', 'sqyd'], default: 'sqft' },
    price: { type: Number, min: 0, default: 0 },
    totalUnits: { type: Number, min: 0, default: 0 },
    availableUnits: { type: Number, min: 0, default: 0 },
  },
  { _id: true }
);

/** A tower or wing. Inventory unit numbers hang off these. */
const blockSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true },                 // "Block A", "Tower 1"
    totalFloors: { type: Number, min: 0, default: 0 },
    unitsPerFloor: { type: Number, min: 0, default: 0 },
    notes: { type: String, trim: true },
  },
  { _id: true }
);

/** A grading applied to units — Premium, Standard, Corner, and so on. */
const unitClassSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true },
    description: { type: String, trim: true },
    // What this class adds on top of the unit type's rate, per sq.ft.
    rateAdjustment: { type: Number, default: 0 },
  },
  { _id: true }
);

/** Revenue survey numbers the land sits on — asked for at registration. */
const surveyNumberSchema = new mongoose.Schema(
  {
    number: { type: String, trim: true },               // "123/4B"
    extent: { type: Number, min: 0, default: 0 },
    extentUnit: { type: String, enum: ['acre', 'cent', 'sqft', 'ground'], default: 'cent' },
    village: { type: String, trim: true },
    taluk: { type: String, trim: true },
  },
  { _id: true }
);

/**
 * A builder project / township that individual Property listings can belong to.
 */
const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Project name is required'], trim: true },
    // The name on the agreement, when it differs from the one on the hoarding.
    legalName: { type: String, trim: true },
    // Short handle used on unit numbers and cost sheets: ACASSA, ROSA, K2O.
    code: { type: String, trim: true, uppercase: true },   // indexed below, uniquely
    logoUrl: { type: String, trim: true },
    builderName: { type: String, trim: true, index: true },
    description: { type: String, trim: true },

    projectType: {
      type: String,
      enum: ['residential_apartment', 'villa_community', 'plotted_development',
             'commercial', 'mixed_use', 'farmland'],
      default: 'residential_apartment',
      index: true,
    },

    status: {
      type: String,
      enum: ['upcoming', 'pre_launch', 'under_construction', 'ready_to_move', 'completed', 'sold_out'],
      default: 'under_construction',
      index: true,
    },

    address: {
      line1: { type: String, trim: true },
      locality: { type: String, trim: true, index: true },
      city: { type: String, trim: true, index: true },
      state: { type: String, trim: true },
      pincode: { type: String, trim: true },
      landmark: { type: String, trim: true },
    },

    reraNumber: { type: String, trim: true },
    approvals: [{ type: String, trim: true }],          // DTCP, CMDA, Panchayat…

    launchDate: { type: Date },
    startDate: { type: Date },
    possessionDate: { type: Date },

    totalLandArea: { type: Number, min: 0, default: 0 },
    landAreaUnit: { type: String, enum: ['acre', 'cent', 'sqft'], default: 'acre' },
    totalTowers: { type: Number, min: 0, default: 0 },
    totalUnits: { type: Number, min: 0, default: 0 },
    availableUnits: { type: Number, min: 0, default: 0 },

    priceMin: { type: Number, min: 0, default: 0 },
    priceMax: { type: Number, min: 0, default: 0 },
    pricePerSqft: { type: Number, min: 0, default: 0 },

    unitTypes: [unitTypeSchema],
    blocks: [blockSchema],
    unitClasses: [unitClassSchema],
    surveyNumbers: [surveyNumberSchema],
    amenities: [{ type: String, trim: true }],
    images: [{ type: String }],
    brochureUrl: { type: String, trim: true },

    contactPerson: {
      name: { type: String, trim: true },
      phone: { type: String, trim: true },
      email: { type: String, trim: true, lowercase: true },
    },

    isFeatured: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },

    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Who runs the project. The sales team is who may be shown its inventory.
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    salesTeam: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

projectSchema.index({ name: 'text', builderName: 'text', 'address.locality': 'text' });
// Two live projects must not share a code: unit numbers are built from it.
projectSchema.index({ code: 1 }, { unique: true, sparse: true });

// Keep the headline price band in step with the unit types
projectSchema.pre('save', function (next) {
  // An empty code must not be stored, or two blank projects collide on the index.
  if (!this.code) this.code = undefined;

  if (this.unitTypes?.length) {
    const prices = this.unitTypes.map((u) => u.price).filter((p) => p > 0);
    if (prices.length) {
      this.priceMin = Math.min(...prices);
      this.priceMax = Math.max(...prices);
    }
    const total = this.unitTypes.reduce((s, u) => s + (u.totalUnits || 0), 0);
    const available = this.unitTypes.reduce((s, u) => s + (u.availableUnits || 0), 0);
    if (total) this.totalUnits = total;
    if (available || total) this.availableUnits = available;
  }
  next();
});

export default mongoose.model('Project', projectSchema);
