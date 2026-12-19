import mongoose from 'mongoose';

const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: [true, 'Task title is required'], trim: true },
    description: { type: String, trim: true },

    category: {
      type: String,
      enum: ['follow_up', 'site_visit', 'documentation', 'payment_collection',
             'owner_meeting', 'listing_update', 'general'],
      default: 'follow_up',
      index: true,
    },

    priority: { type: String, enum: ['high', 'medium', 'low'], default: 'medium', index: true },

    status: {
      type: String,
      enum: ['open', 'in_progress', 'completed', 'cancelled'],
      default: 'open',
      index: true,
    },

    dueDate: { type: Date, required: [true, 'Due date is required'], index: true },
    completedAt: { type: Date },
    completionNote: { type: String, trim: true },

    // What the task is about (all optional - a task can stand alone)
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property' },

    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

// Virtual: is this task past its due date and still not done?
taskSchema.virtual('isOverdue').get(function () {
  return this.status !== 'completed' && this.status !== 'cancelled' && this.dueDate < new Date();
});

taskSchema.set('toJSON', { virtuals: true });
taskSchema.set('toObject', { virtuals: true });

export default mongoose.model('Task', taskSchema);
