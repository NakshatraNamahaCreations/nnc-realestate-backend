import DailyUpdate from '../models/DailyUpdate.js';
import Lead from '../models/Lead.js';
import Activity from '../models/Activity.js';
import User from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { canWorkOnLead } from '../middleware/auth.js';

const normaliseDay = (value) => {
  const d = value ? new Date(value) : new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

const ACTIVE = ['new', 'contacted', 'qualified', 'site_visit', 'negotiation'];

// @route  GET /api/daily-updates
export const getDailyUpdates = asyncHandler(async (req, res) => {
  const q = req.query;
  const filter = req.user.role === 'agent' ? { agent: req.user._id } : {};

  if (q.agent) filter.agent = q.agent;
  if (q.lead) filter.lead = q.lead;

  if (q.date) {
    const day = normaliseDay(q.date);
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    filter.date = { $gte: day, $lt: next };
  } else if (q.from || q.to) {
    filter.date = {};
    if (q.from) filter.date.$gte = normaliseDay(q.from);
    if (q.to) filter.date.$lte = normaliseDay(q.to);
  }

  const updates = await DailyUpdate.find(filter)
    .populate('lead', 'name phone status priority')
    .populate('agent', 'name avatar')
    .sort('-date -createdAt')
    .limit(Math.min(300, Number(q.limit) || 100));

  res.json({ success: true, count: updates.length, data: updates });
});

/**
 * @route GET /api/daily-updates/pending
 * @desc  Active leads assigned to the user (or everyone, for a manager) that
 *        still have no update posted for today. This is the agent's daily to-do.
 */
export const getPendingUpdates = asyncHandler(async (req, res) => {
  const today = normaliseDay();
  const agentId = req.user.role === 'agent' ? req.user._id : req.query.agent;

  const leadFilter = { status: { $in: ACTIVE }, assignedTo: { $ne: null } };
  if (agentId) leadFilter.assignedTo = agentId;

  const leads = await Lead.find(leadFilter)
    .populate('assignedTo', 'name avatar')
    .sort('-priority -score');

  // Which of those leads already have today's update?
  const doneIds = await DailyUpdate.find({
    lead: { $in: leads.map((l) => l._id) },
    date: today,
  }).distinct('lead');

  const doneSet = new Set(doneIds.map(String));
  const pending = leads.filter((l) => !doneSet.has(String(l._id)));

  res.json({
    success: true,
    data: {
      date: today,
      totalActiveLeads: leads.length,
      updated: leads.length - pending.length,
      pendingCount: pending.length,
      compliance: leads.length ? Number((((leads.length - pending.length) / leads.length) * 100).toFixed(1)) : 100,
      pending,
    },
  });
});

/**
 * @route GET /api/daily-updates/compliance
 * @desc  Per-agent view of who posted their updates today. Manager/admin only.
 */
export const getCompliance = asyncHandler(async (req, res) => {
  const day = normaliseDay(req.query.date);
  const next = new Date(day);
  next.setDate(next.getDate() + 1);

  const agents = await User.find({ isActive: true, role: { $in: ['agent', 'manager'] } })
    .select('name role avatar');

  const [leadCounts, updateCounts] = await Promise.all([
    Lead.aggregate([
      { $match: { status: { $in: ACTIVE }, assignedTo: { $ne: null } } },
      { $group: { _id: '$assignedTo', count: { $sum: 1 } } },
    ]),
    DailyUpdate.aggregate([
      { $match: { date: { $gte: day, $lt: next } } },
      { $group: { _id: '$agent', count: { $sum: 1 }, contacted: { $sum: { $cond: ['$contactMade', 1, 0] } } } },
    ]),
  ]);

  const leadMap = Object.fromEntries(leadCounts.map((c) => [String(c._id), c.count]));
  const updateMap = Object.fromEntries(updateCounts.map((c) => [String(c._id), c]));

  const rows = agents.map((a) => {
    const activeLeads = leadMap[String(a._id)] || 0;
    const stats = updateMap[String(a._id)] || { count: 0, contacted: 0 };
    return {
      _id: a._id,
      name: a.name,
      role: a.role,
      avatar: a.avatar,
      activeLeads,
      updatesPosted: stats.count,
      contactsMade: stats.contacted,
      pending: Math.max(0, activeLeads - stats.count),
      compliance: activeLeads ? Number(((stats.count / activeLeads) * 100).toFixed(1)) : 100,
    };
  });

  rows.sort((a, b) => a.compliance - b.compliance);

  res.json({ success: true, date: day, count: rows.length, data: rows });
});

// @route  POST /api/daily-updates
export const createDailyUpdate = asyncHandler(async (req, res) => {
  const { lead: leadId, update, leadStatus } = req.body;
  if (!leadId || !update) throw new ApiError(400, 'Lead and update note are required');

  const lead = await Lead.findById(leadId);
  if (!lead) throw new ApiError(404, 'Lead not found');

  if (!canWorkOnLead(req.user, lead)) {
    throw new ApiError(403, 'You can only post updates for leads assigned to you');
  }

  const day = normaliseDay(req.body.date);

  // One update per lead per day — a second post updates the existing row
  const existing = await DailyUpdate.findOne({ lead: leadId, date: day });

  let doc;
  if (existing) {
    Object.assign(existing, req.body, { date: day });
    doc = await existing.save();
  } else {
    doc = await DailyUpdate.create({
      ...req.body,
      date: day,
      leadStatus: leadStatus || lead.status,
      agent: lead.assignedTo || req.user._id,
      createdBy: req.user._id,
    });
  }

  // Push the summary back onto the lead
  const leadPatch = { lastDailyUpdateAt: new Date() };
  if (req.body.contactMade) {
    leadPatch.lastContactedAt = new Date();
    leadPatch.$inc = { contactAttempts: 1 };
  }
  if (req.body.nextActionDate) leadPatch.nextFollowUp = req.body.nextActionDate;
  if (leadStatus && leadStatus !== lead.status) leadPatch.status = leadStatus;

  const { $inc, ...setFields } = leadPatch;
  await Lead.findByIdAndUpdate(leadId, { $set: setFields, ...($inc && { $inc }) });

  // Mirror a real contact onto the activity timeline
  if (req.body.contactMade && req.body.contactMode && req.body.contactMode !== 'none') {
    await Activity.create({
      type: req.body.contactMode,
      subject: `Daily update — ${req.body.contactMode.replace('_', ' ')}`,
      notes: update,
      lead: leadId,
      status: 'completed',
      completedAt: new Date(),
      assignedTo: lead.assignedTo || req.user._id,
      createdBy: req.user._id,
    });
  }

  const populated = await DailyUpdate.findById(doc._id)
    .populate('lead', 'name phone status')
    .populate('agent', 'name');

  res.status(existing ? 200 : 201).json({
    success: true,
    data: populated,
    message: existing ? "Today's update was revised" : 'Daily update posted',
  });
});

// @route  PUT /api/daily-updates/:id
export const updateDailyUpdate = asyncHandler(async (req, res) => {
  const doc = await DailyUpdate.findById(req.params.id);
  if (!doc) throw new ApiError(404, 'Daily update not found');

  if (req.user.role === 'agent' && String(doc.agent) !== String(req.user._id)) {
    throw new ApiError(403, 'You can only edit your own updates');
  }

  Object.assign(doc, req.body);
  await doc.save();

  res.json({ success: true, data: doc });
});

// @route  DELETE /api/daily-updates/:id  (admin, manager)
export const deleteDailyUpdate = asyncHandler(async (req, res) => {
  const doc = await DailyUpdate.findById(req.params.id);
  if (!doc) throw new ApiError(404, 'Daily update not found');

  await doc.deleteOne();
  res.json({ success: true, message: 'Daily update deleted' });
});
