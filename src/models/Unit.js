import mongoose from 'mongoose';

/**
 * One sellable flat, villa or plot inside a project — the inventory record.
 *
 * A Property is a listing the agency markets; a Unit is a numbered box in a
 * builder's stack that is either free or spoken for. Which client holds it is
 * the whole point of the model, so `client` and `status` move together and
 * every move is written into `history`.
 */

/** The ladder a unit climbs from free to registered. Order matters: the UI
 *  reads it to decide what counts as "still sellable". */
export const UNIT_STATUSES = [
  'available',    // on the market
  'held',         // verbally held for someone, no money yet
  'blocked',      // token taken, paperwork pending
  'booked',       // booking amount received
  'agreement',    // sale agreement signed
  'registered',   // registered in the buyer's name
  'sold',         // closed and handed over
  'not_for_sale', // builder's own, mortgaged, or withheld
];

/** Statuses that still leave the unit sellable to someone else. */
export const OPEN_STATUSES = ['available', 'held'];

/** Statuses that mean a client is attached to the unit. */
export const TAKEN_STATUSES = ['blocked', 'booked', 'agreement', 'registered', 'sold'];

const chargeSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true },     // "Car park", "Corpus fund", "Legal"
    amount: { type: Number, min: 0, default: 0 },
  },
  { _id: false }
);

const historySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    from: { type: String },
    to: { type: String },
    client: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact' },
    note: { type: String, trim: true },
  },
  { _id: true }
);

const unitSchema = new mongoose.Schema(
  {
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },

    // Where it sits
    block: { type: String, trim: true, index: true },      // "Block A"
    floor: { type: Number, default: 0, index: true },      // 0 = ground
    unitNumber: { type: String, required: [true, 'Unit number is required'], trim: true },

    // What it is. `unitType` is the label buyers use — "2 BHK" — and
    // `bedrooms` is the same thing as a number, so lists can sort on it.
    unitType: { type: String, trim: true, index: true },
    bedrooms: { type: Number, min: 0, default: 0, index: true },
    bathrooms: { type: Number, min: 0, default: 0 },
    unitClass: { type: String, trim: true, index: true },  // Premium / Standard / Corner
    facing: {
      type: String,
      enum: ['east', 'west', 'north', 'south', 'north_east', 'north_west',
             'south_east', 'south_west', ''],
      default: '',
    },

    carpetArea: { type: Number, min: 0, default: 0 },
    builtUpArea: { type: Number, min: 0, default: 0 },
    superBuiltUpArea: { type: Number, min: 0, default: 0 },
    areaUnit: { type: String, enum: ['sqft', 'sqyd'], default: 'sqft' },

    parkingSlots: { type: Number, min: 0, default: 0 },
    isCorner: { type: Boolean, default: false },

    // Money. `totalPrice` is derived in the pre-save hook, never trusted from
    // the client, so a cost sheet and the list can never disagree.
    ratePerSqft: { type: Number, min: 0, default: 0 },
    basePrice: { type: Number, min: 0, default: 0 },
    otherCharges: [chargeSchema],
    totalPrice: { type: Number, min: 0, default: 0 },

    status: { type: String, enum: UNIT_STATUSES, default: 'available', index: true },

    // Who has it
    client: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', index: true },
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead' },
    bookedAt: { type: Date },
    bookedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    tokenAmount: { type: Number, min: 0, default: 0 },
    agreementValue: { type: Number, min: 0, default: 0 },
    possessionDate: { type: Date },

    notes: { type: String, trim: true },
    history: [historySchema],

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

// One project cannot hold the same unit number twice.
unitSchema.index({ project: 1, unitNumber: 1 }, { unique: true });
// The inventory grid always filters by project first, then narrows.
unitSchema.index({ project: 1, status: 1, unitType: 1 });
unitSchema.index({ unitNumber: 'text' });

/** Area the price is worked out on: super built-up if given, else built-up. */
unitSchema.methods.chargeableArea = function () {
  return this.superBuiltUpArea || this.builtUpArea || this.carpetArea || 0;
};

unitSchema.pre('save', function (next) {
  // Base price follows the rate whenever a rate is given, so changing the rate
  // on a floor updates the sheet rather than leaving two numbers to drift.
  const area = this.superBuiltUpArea || this.builtUpArea || this.carpetArea || 0;
  if (this.ratePerSqft > 0 && area > 0) {
    this.basePrice = Math.round(this.ratePerSqft * area);
  }
  const extras = (this.otherCharges || []).reduce((sum, c) => sum + (c.amount || 0), 0);
  this.totalPrice = Math.round((this.basePrice || 0) + extras);

  // A unit nobody holds must not keep a stale buyer on it.
  if (!TAKEN_STATUSES.includes(this.status)) {
    this.client = undefined;
    this.lead = undefined;
    this.bookedAt = undefined;
    this.tokenAmount = 0;
  }
  next();
});

export default mongoose.model('Unit', unitSchema);
