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

/**
 * A builder project / township that individual Property listings can belong to.
 */
const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Project name is required'], trim: true },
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
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

projectSchema.index({ name: 'text', builderName: 'text', 'address.locality': 'text' });

// Keep the headline price band in step with the unit types
projectSchema.pre('save', function (next) {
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
