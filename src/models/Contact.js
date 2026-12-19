import mongoose from 'mongoose';

/**
 * The people directory: owners, buyers, tenants, brokers, vendors, bankers.
 * A Lead is an active sales enquiry; a Contact is simply someone on file, and
 * the same person can be both (contact.linkedLeads).
 */
const contactSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Contact name is required'], trim: true },
    phone: { type: String, required: [true, 'Phone number is required'], trim: true, index: true },
    altPhone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    whatsapp: { type: String, trim: true },

    contactType: {
      type: String,
      enum: ['owner', 'buyer', 'tenant', 'seller', 'broker', 'builder',
             'vendor', 'banker', 'advocate', 'other'],
      default: 'buyer',
      index: true,
    },

    company: { type: String, trim: true },
    designation: { type: String, trim: true },

    address: {
      line1: { type: String, trim: true },
      locality: { type: String, trim: true },
      city: { type: String, trim: true, index: true },
      state: { type: String, trim: true },
      pincode: { type: String, trim: true },
    },

    // KYC-ish details that come up constantly in Indian property deals
    panNumber: { type: String, trim: true, uppercase: true },
    aadhaarLast4: { type: String, trim: true, maxlength: 4 },

    source: {
      type: String,
      enum: ['website', 'walk_in', 'referral', 'portal', 'social_media',
             'cold_call', 'exhibition', 'imported', 'other'],
      default: 'other',
    },
    referredBy: { type: String, trim: true },

    linkedLeads: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Lead' }],
    linkedProperties: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Property' }],

    tags: [{ type: String, trim: true }],
    notes: { type: String, trim: true },

    isFavourite: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },

    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    lastContactedAt: { type: Date },
  },
  { timestamps: true }
);

contactSchema.index({ name: 'text', phone: 'text', email: 'text', company: 'text' });

export default mongoose.model('Contact', contactSchema);
