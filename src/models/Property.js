import mongoose from 'mongoose';

const propertySchema = new mongoose.Schema(
  {
    title: { type: String, required: [true, 'Property title is required'], trim: true },
    description: { type: String, trim: true },
    propertyType: {
      type: String,
      enum: ['apartment', 'villa', 'independent_house', 'plot', 'commercial', 'office', 'farmland'],
      required: true,
    },
    listingType: { type: String, enum: ['sale', 'rent'], required: true, default: 'sale' },
    price: { type: Number, required: [true, 'Price is required'], min: 0 },
    pricePerSqft: { type: Number, min: 0 },
    maintenanceCharge: { type: Number, min: 0, default: 0 },

    area: { type: Number, required: true, min: 0 },          // built-up / plot area
    areaUnit: { type: String, enum: ['sqft', 'sqyd', 'cent', 'acre'], default: 'sqft' },
    bedrooms: { type: Number, min: 0, default: 0 },           // 0 for plot/commercial
    bathrooms: { type: Number, min: 0, default: 0 },
    balconies: { type: Number, min: 0, default: 0 },
    floor: { type: Number, default: 0 },
    totalFloors: { type: Number, default: 0 },
    facing: {
      type: String,
      enum: ['north', 'south', 'east', 'west', 'north_east', 'north_west', 'south_east', 'south_west', ''],
      default: '',
    },
    furnishing: {
      type: String,
      enum: ['unfurnished', 'semi_furnished', 'fully_furnished'],
      default: 'unfurnished',
    },
    ageOfProperty: { type: Number, default: 0 },              // in years

    address: {
      line1: { type: String, trim: true },
      locality: { type: String, trim: true, index: true },
      city: { type: String, trim: true, index: true },
      state: { type: String, trim: true },
      pincode: { type: String, trim: true },
      landmark: { type: String, trim: true },
    },

    amenities: [{ type: String, trim: true }],
    images: [{ type: String }],

    status: {
      type: String,
      enum: ['available', 'under_offer', 'sold', 'rented', 'inactive'],
      default: 'available',
      index: true,
    },

    owner: {
      name: { type: String, trim: true },
      phone: { type: String, trim: true },
      email: { type: String, trim: true, lowercase: true },
    },

    // Owner follow-up. A listing needs chasing just as much as a lead does:
    // nextFollowUp drives the Today / Upcoming / Backlog views.
    nextFollowUp: { type: Date, index: true },
    lastFollowUpAt: { type: Date },
    followUpNote: { type: String, trim: true },

    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    assignedAt: { type: Date },
    // Who has held this listing, newest last — the same idea as a lead's history,
    // so a handover can always be explained.
    assignmentHistory: [
      {
        agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        assignedAt: { type: Date, default: Date.now },
        reason: { type: String, trim: true, default: '' },
      },
    ],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    isFeatured: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// Text search across the fields people actually search by
propertySchema.index({ title: 'text', description: 'text', 'address.locality': 'text', 'address.city': 'text' });

// Auto-calculate price per sqft when both values are known
propertySchema.pre('save', function (next) {
  if (this.price && this.area && this.areaUnit === 'sqft') {
    this.pricePerSqft = Math.round(this.price / this.area);
  }
  next();
});

export default mongoose.model('Property', propertySchema);
