import mongoose from 'mongoose';

/**
 * Single settings document (singleton) that controls how incoming leads are
 * distributed to agents.
 */
const assignmentRuleSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default', unique: true },

    autoAssignEnabled: { type: Boolean, default: true },

    strategy: {
      type: String,
      enum: ['round_robin', 'load_balanced', 'by_locality', 'manual_only'],
      default: 'round_robin',
    },

    // Only these agents take part in auto-assignment (empty = every active agent)
    eligibleAgents: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],

    // Cursor for round-robin
    lastAssignedIndex: { type: Number, default: -1 },

    // Cap on the number of open leads one agent can hold (0 = no cap)
    maxActiveLeadsPerAgent: { type: Number, default: 0, min: 0 },

    // strategy = by_locality -> map a locality/city to a specific agent
    localityMap: [
      {
        locality: { type: String, trim: true },
        agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      },
    ],

    // Agents must post a daily update on active leads
    dailyUpdateRequired: { type: Boolean, default: true },
    dailyUpdateCutoffHour: { type: Number, default: 19, min: 0, max: 23 },

    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

// Always work with one shared settings document
assignmentRuleSchema.statics.getSettings = async function () {
  let settings = await this.findOne({ key: 'default' });
  if (!settings) settings = await this.create({ key: 'default' });
  return settings;
};

export default mongoose.model('AssignmentRule', assignmentRuleSchema);
