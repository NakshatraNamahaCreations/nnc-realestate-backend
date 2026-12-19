import SiteVisit from '../models/SiteVisit.js';
import Lead from '../models/Lead.js';
import Activity from '../models/Activity.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d; };
const OPEN_STATUSES = ['scheduled', 'confirmed', 'rescheduled'];

/** Activity.outcome has its own vocabulary — translate the visit's interest level. */
const INTEREST_TO_OUTCOME = {
  very_interested: 'interested',
  interested: 'interested',
  neutral: 'visit_done',
  not_interested: 'not_interested',
};

const buildFilter = (req) => {
  const q = req.query;
  const filter = req.user.role === 'agent' ? { assignedTo: req.user._id } : {};

  if (q.visitStatus) filter.visitStatus = q.visitStatus;
  if (q.assignedTo) filter.assignedTo = q.assignedTo;
  if (q.lead) filter.lead = q.lead;
  if (q.property) filter.property = q.property;
  if (q.project) filter.project = q.project;
  if (q.contact) filter.contact = q.contact;

  if (q.view === 'today') {
    filter.visitDate = { $gte: startOfToday(), $lte: endOfToday() };
  }
  if (q.view === 'upcoming') {
    filter.visitDate = { $gt: endOfToday() };
    filter.visitStatus = { $in: OPEN_STATUSES };
  }
  if (q.view === 'overdue') {
    filter.visitDate = { $lt: startOfToday() };
    filter.visitStatus = { $in: OPEN_STATUSES };
  }
  if (q.view === 'completed') filter.visitStatus = 'completed';

  if (q.from || q.to) {
    filter.visitDate = {};
    if (q.from) filter.visitDate.$gte = new Date(q.from);
    if (q.to) filter.visitDate.$lte = new Date(q.to);
  }
  return filter;
};

// @route  GET /api/site-visits
export const getSiteVisits = asyncHandler(async (req, res) => {
  const filter = buildFilter(req);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Number(req.query.limit) || 50);

  const [visits, total] = await Promise.all([
    SiteVisit.find(filter)
      .populate('lead', 'name phone status')
      .populate('contact', 'name phone')
      .populate('property', 'title price address.locality')
      .populate('project', 'name builderName')
      .populate('assignedTo', 'name avatar')
      .sort(req.query.sort || '-visitDate')
      .skip((page - 1) * limit)
      .limit(limit),
    SiteVisit.countDocuments(filter),
  ]);

  res.json({ success: true, count: visits.length, total, page, pages: Math.ceil(total / limit) || 1, data: visits });
});

// @route  GET /api/site-visits/summary
export const getSiteVisitSummary = asyncHandler(async (req, res) => {
  const base = req.user.role === 'agent' ? { assignedTo: req.user._id } : {};

  const [today, upcoming, overdue, completed, total, byStatus] = await Promise.all([
    SiteVisit.countDocuments({ ...base, visitDate: { $gte: startOfToday(), $lte: endOfToday() } }),
    SiteVisit.countDocuments({ ...base, visitDate: { $gt: endOfToday() }, visitStatus: { $in: OPEN_STATUSES } }),
    SiteVisit.countDocuments({ ...base, visitDate: { $lt: startOfToday() }, visitStatus: { $in: OPEN_STATUSES } }),
    SiteVisit.countDocuments({ ...base, visitStatus: 'completed' }),
    SiteVisit.countDocuments(base),
    SiteVisit.aggregate([
      { $match: base },
      { $group: { _id: '$visitStatus', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
  ]);

  res.json({
    success: true,
    data: {
      today, upcoming, overdue, completed, total,
      byStatus: byStatus.map((s) => ({ status: s._id, count: s.count })),
    },
  });
});

// @route  GET /api/site-visits/:id
export const getSiteVisit = asyncHandler(async (req, res) => {
  const visit = await SiteVisit.findById(req.params.id)
    .populate('lead', 'name phone email status requirement')
    .populate('contact', 'name phone email')
    .populate('property', 'title price address status')
    .populate('project', 'name builderName address')
    .populate('assignedTo', 'name email avatar')
    .populate('accompaniedBy', 'name avatar')
    .populate('createdBy', 'name');

  if (!visit) throw new ApiError(404, 'Site visit not found');
  res.json({ success: true, data: visit });
});

// @route  POST /api/site-visits
export const createSiteVisit = asyncHandler(async (req, res) => {
  const payload = { ...req.body, createdBy: req.user._id };
  if (!payload.assignedTo) payload.assignedTo = req.user._id;

  const visit = await SiteVisit.create(payload);

  // A visit is a real touch on the lead — put it on the timeline
  if (visit.lead) {
    await Activity.create({
      type: 'site_visit',
      subject: `Site visit ${visit.visitStatus === 'completed' ? 'completed' : 'scheduled'}`,
      notes: visit.remark || visit.visitNotes || '',
      lead: visit.lead,
      property: visit.property || undefined,
      scheduledAt: visit.visitDate,
      completedAt: visit.visitStatus === 'completed' ? visit.visitDate : undefined,
      status: visit.visitStatus === 'completed' ? 'completed' : 'pending',
      assignedTo: visit.assignedTo,
      createdBy: req.user._id,
    });

    // Scheduling a visit means the lead is at least in the visit stage
    const lead = await Lead.findById(visit.lead);
    if (lead && ['new', 'contacted', 'qualified'].includes(lead.status)) {
      lead.status = 'site_visit';
      lead.lastContactedAt = new Date();
      await lead.save();
    }
  }

  await visit.populate([
    { path: 'lead', select: 'name phone status' },
    { path: 'property', select: 'title' },
    { path: 'assignedTo', select: 'name avatar' },
  ]);

  res.status(201).json({ success: true, data: visit });
});

// @route  PUT /api/site-visits/:id
export const updateSiteVisit = asyncHandler(async (req, res) => {
  const visit = await SiteVisit.findById(req.params.id);
  if (!visit) throw new ApiError(404, 'Site visit not found');

  if (req.user.role === 'agent' && String(visit.assignedTo) !== String(req.user._id)) {
    throw new ApiError(403, 'You can only edit your own site visits');
  }

  const wasCompleted = visit.visitStatus === 'completed';
  Object.assign(visit, req.body);
  await visit.save();

  // Log the completion once, when it actually happens
  if (!wasCompleted && visit.visitStatus === 'completed' && visit.lead) {
    await Activity.create({
      type: 'site_visit',
      subject: 'Site visit completed',
      notes: visit.feedback || visit.remark || '',
      lead: visit.lead,
      property: visit.property || undefined,
      completedAt: new Date(),
      status: 'completed',
      outcome: INTEREST_TO_OUTCOME[visit.interestLevel] || 'visit_done',
      assignedTo: visit.assignedTo,
      createdBy: req.user._id,
    });
    await Lead.findByIdAndUpdate(visit.lead, { lastContactedAt: new Date() });
  }

  await visit.populate([
    { path: 'lead', select: 'name phone status' },
    { path: 'property', select: 'title' },
    { path: 'assignedTo', select: 'name avatar' },
  ]);

  res.json({ success: true, data: visit });
});

// @route  DELETE /api/site-visits/:id
export const deleteSiteVisit = asyncHandler(async (req, res) => {
  const visit = await SiteVisit.findById(req.params.id);
  if (!visit) throw new ApiError(404, 'Site visit not found');
  await visit.deleteOne();
  res.json({ success: true, message: 'Site visit deleted' });
});
