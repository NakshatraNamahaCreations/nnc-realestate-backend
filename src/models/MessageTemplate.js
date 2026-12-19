import mongoose from 'mongoose';

/**
 * Reusable email / WhatsApp / SMS copy. Placeholders use {{token}} and are
 * filled from the lead or contact when the template is applied.
 */
const messageTemplateSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Template name is required'], trim: true },
    channel: {
      type: String,
      enum: ['email', 'whatsapp', 'sms', 'internal'],
      default: 'email',
      index: true,
    },
    category: {
      type: String,
      enum: ['intro', 'follow_up', 'site_visit', 'price_quote', 'documents',
             'festive', 'reminder', 'closing', 'other'],
      default: 'follow_up',
    },
    subject: { type: String, trim: true },
    body: { type: String, required: [true, 'Template body is required'], trim: true },
    // Tokens found in the body, e.g. ['leadName', 'agentName']
    placeholders: [{ type: String, trim: true }],
    isActive: { type: Boolean, default: true },
    usageCount: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

// Keep the placeholder list in step with the copy
messageTemplateSchema.pre('save', function (next) {
  if (this.isModified('body') || this.isModified('subject')) {
    const found = new Set();
    const scan = (text) => {
      const re = /\{\{\s*([\w.]+)\s*\}\}/g;
      let m;
      while ((m = re.exec(text || '')) !== null) found.add(m[1]);
    };
    scan(this.body);
    scan(this.subject);
    this.placeholders = [...found];
  }
  next();
});

export default mongoose.model('MessageTemplate', messageTemplateSchema);
