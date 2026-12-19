import mongoose from 'mongoose';

/** A person on a message — either a CRM user or an outside party. */
const partySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    name: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
  },
  { _id: false }
);

/**
 * One record behind both screens:
 *   Mailbox   -> channel 'email'
 *   Messages  -> channel 'internal' | 'whatsapp' | 'sms'
 *
 * Nothing here actually transmits. Outbound items are composed and recorded;
 * `deliveryStatus` stays 'logged' until a real provider is wired in.
 */
const messageSchema = new mongoose.Schema(
  {
    channel: {
      type: String,
      enum: ['email', 'internal', 'whatsapp', 'sms'],
      default: 'email',
      index: true,
    },
    direction: {
      type: String,
      enum: ['inbound', 'outbound'],
      default: 'outbound',
      index: true,
    },
    folder: {
      type: String,
      enum: ['inbox', 'sent', 'draft', 'archive', 'trash'],
      default: 'draft',
      index: true,
    },

    subject: { type: String, trim: true },
    body: { type: String, trim: true, required: [true, 'Message body is required'] },

    from: partySchema,
    to: { type: [partySchema], default: [] },
    cc: { type: [partySchema], default: [] },

    // --- threading --------------------------------------------------------
    thread: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', index: true },
    replyTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Message' },

    // --- CRM links --------------------------------------------------------
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', index: true },
    contact: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property' },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project' },

    // --- state ------------------------------------------------------------
    isRead: { type: Boolean, default: false, index: true },
    isStarred: { type: Boolean, default: false },
    readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    labels: [{ type: String, trim: true }],

    sentAt: { type: Date },
    deliveryStatus: {
      type: String,
      enum: ['logged', 'queued', 'sent', 'delivered', 'failed'],
      default: 'logged',
    },
    deliveryNote: { type: String, trim: true },

    // Participants who should see this in their Messages / Mailbox list
    participants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true }],

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

messageSchema.index({ subject: 'text', body: 'text' });
messageSchema.index({ folder: 1, createdAt: -1 });

/** First line of the body, for list rows. */
messageSchema.virtual('preview').get(function () {
  if (!this.body) return '';
  const flat = this.body.replace(/\s+/g, ' ').trim();
  return flat.length > 120 ? `${flat.slice(0, 117)}...` : flat;
});

// A message is its own thread root until it is a reply.
messageSchema.pre('save', function (next) {
  if (!this.thread) this.thread = this._id;
  if (this.folder === 'sent' && !this.sentAt) this.sentAt = new Date();
  next();
});

export default mongoose.model('Message', messageSchema);
