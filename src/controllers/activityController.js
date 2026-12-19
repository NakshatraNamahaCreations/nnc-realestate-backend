import Activity from '../models/Activity.js';
import Lead from '../models/Lead.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { scopeToUser } from '../middleware/auth.js';

// @route  GET /api/activities
export const getActivities = asyncHandler(async (req, res) => {
  const q = req.query;
  const filter = { ...scopeToUser(req) };

  if (q.type) filter.type = q.type;
  if (q.status) filter.status = q.status;
  if (q.lead) filter.lead = q.lead;
  if (q.assignedTo) filter.assignedTo = q.assignedTo;

  // Everything scheduled up to the end of today that is still pending
  if (q.dueToday === 'true') {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    filter.scheduledAt = { $lte: end };
    filter.status = 'pending';
  }

  if (q.upcoming === 'true') {
    filter.scheduledAt = { $gte: new Date() };
    filter.status = 'pending';
  }

  const limit = Math.min(200, Number(q.limit) || 50);

  const activities = await Activity.find(filter)
    .populate('lead', 'name phone status')
    .populate('property', 'title')
    .populate('assignedTo', 'name')
    .sort(q.sort || 'scheduledAt')
    .limit(limit);

  res.json({ success: true, count: activities.length, data: activities });
});

// @route  POST /api/activities
export const createActivity = asyncHandler(async (req, res) => {
  const activity = await Activity.create({
    ...req.body,
    createdBy: req.user._id,
    assignedTo: req.body.assignedTo || req.user._id,
  });

  // Keep the parent lead's follow-up fields current
  if (activity.lead) {
    const update = {};
    if (activity.scheduledAt && activity.status === 'pending') update.nextFollowUp = activity.scheduledAt;
    if (['call', 'whatsapp', 'meeting', 'site_visit'].includes(activity.type) && activity.status === 'completed') {
      update.lastContactedAt = activity.completedAt || new Date();
    }
    if (Object.keys(update).length) await Lead.findByIdAndUpdate(activity.lead, update);
  }

  res.status(201).json({ success: true, data: activity });
});

// @route  PUT /api/activities/:id
export const updateActivity = asyncHandler(async (req, res) => {
  const activity = await Activity.findById(req.params.id);
  if (!activity) throw new ApiError(404, 'Activity not found');

  Object.assign(activity, req.body);

  // Stamp completion time when it is marked done
  if (req.body.status === 'completed' && !activity.completedAt) {
    activity.completedAt = new Date();
  }
  await activity.save();

  if (activity.lead && activity.status === 'completed') {
    await Lead.findByIdAndUpdate(activity.lead, { lastContactedAt: activity.completedAt });
  }

  res.json({ success: true, data: activity });
});

// @route  DELETE /api/activities/:id
export const deleteActivity = asyncHandler(async (req, res) => {
  const activity = await Activity.findById(req.params.id);
  if (!activity) throw new ApiError(404, 'Activity not found');

  await activity.deleteOne();
  res.json({ success: true, message: 'Activity deleted' });
});
