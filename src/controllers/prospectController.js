import Prospect from '../models/Prospect.js';
import Lead from '../models/Lead.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { pickAgentForLead, assignLead } from '../services/assignmentService.js';

const buildFilter = (req) => {
  const q = req.query;
  const filter = req.user.role === 'agent' ? { assignedTo: req.user._id } : {};

  if (q.status) filter.status = q.status;
  if (q.source) filter.source = q.source;
  if (q.enquiryFor) filter.enquiryFor = q.enquiryFor;
  if (q.assignedTo) filter.assignedTo = q.assignedTo;
  if (q.unassigned === 'true') filter.assignedTo = null;

  // Tab views
  if (q.view === 'new') filter.status = 'new';
  if (q.view === 'working') filter.status = { $in: ['attempted', 'contacted'] };
  if (q.view === 'qualified') filter.status = 'qualified';
  if (q.view === 'converted') filter.status = 'converted';
  if (q.view === 'junk') filter.status = { $in: ['junk', 'dropped'] };
  if (q.view === 'due') {
    filter.nextFollowUp = { $lte: new Date() };
    filter.status = { $in: ['new', 'attempted', 'contacted', 'qualified'] };
  }

  if (q.search) {
    const rx = new RegExp(q.search.trim(), 'i');
    filter.$or = [{ name: rx }, { phone: rx }, { email: rx }, { interestedIn: rx }];
  }
  return filter;
};

// @route  GET /api/prospects
export const getProspects = asyncHandler(async (req, res) => {
  const filter = buildFilter(req);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Number(req.query.limit) || 50);

  const [prospects, total] = await Promise.all([
    Prospect.find(filter)
      .populate('assignedTo', 'name avatar')
      .populate('convertedToLead', 'name status')
      .sort(req.query.sort || '-createdAt')
      .skip((page - 1) * limit)
      .limit(limit),
    Prospect.countDocuments(filter),
  ]);

  res.json({ success: true, count: prospects.length, total, page, pages: Math.ceil(total / limit) || 1, data: prospects });
});

// @route  GET /api/prospects/summary
export const getProspectSummary = asyncHandler(async (req, res) => {
  const base = req.user.role === 'agent' ? { assignedTo: req.user._id } : {};
  const open = { $in: ['new', 'attempted', 'contacted', 'qualified'] };

  const [newCount, working, qualified, converted, junk, due, bySource] = await Promise.all([
    Prospect.countDocuments({ ...base, status: 'new' }),
    Prospect.countDocuments({ ...base, status: { $in: ['attempted', 'contacted'] } }),
    Prospect.countDocuments({ ...base, status: 'qualified' }),
    Prospect.countDocuments({ ...base, status: 'converted' }),
    Prospect.countDocuments({ ...base, status: { $in: ['junk', 'dropped'] } }),
    Prospect.countDocuments({ ...base, status: open, nextFollowUp: { $lte: new Date() } }),
    Prospect.aggregate([{ $match: base }, { $group: { _id: '$source', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
  ]);

  res.json({
    success: true,
    data: {
      new: newCount, working, qualified, converted, junk, due,
      bySource: bySource.map((s) => ({ source: s._id, count: s.count })),
    },
  });
});

// @route  GET /api/prospects/:id
export const getProspect = asyncHandler(async (req, res) => {
  const prospect = await Prospect.findById(req.params.id)
    .populate('assignedTo', 'name email avatar')
    .populate('createdBy', 'name')
    .populate('convertedToLead', 'name phone status')
    .populate('convertedBy', 'name');

  if (!prospect) throw new ApiError(404, 'Prospect not found');
  res.json({ success: true, data: prospect });
});

// @route  POST /api/prospects
export const createProspect = asyncHandler(async (req, res) => {
  const payload = { ...req.body, createdBy: req.user._id };
  if (!payload.assignedTo) payload.assignedTo = req.user._id;

  const prospect = await Prospect.create(payload);
  res.status(201).json({ success: true, data: prospect });
});

// @route  PUT /api/prospects/:id
export const updateProspect = asyncHandler(async (req, res) => {
  const prospect = await Prospect.findById(req.params.id);
  if (!prospect) throw new ApiError(404, 'Prospect not found');

  if (req.user.role === 'agent' && String(prospect.assignedTo) !== String(req.user._id)) {
    throw new ApiError(403, 'You can only edit prospects assigned to you');
  }

  Object.assign(prospect, req.body);
  await prospect.save();
  res.json({ success: true, data: prospect });
});

// @route  POST /api/prospects/:id/attempt — log a call attempt in one click
export const logAttempt = asyncHandler(async (req, res) => {
  const prospect = await Prospect.findById(req.params.id);
  if (!prospect) throw new ApiError(404, 'Prospect not found');

  prospect.callAttempts = (prospect.callAttempts || 0) + 1;
  prospect.lastAttemptAt = new Date();
  // 'new' only survives until somebody actually tries
  if (req.body.reached) prospect.status = 'contacted';
  else if (prospect.status === 'new') prospect.status = 'attempted';

  if (req.body.nextFollowUp) prospect.nextFollowUp = req.body.nextFollowUp;
  if (req.body.message) prospect.message = req.body.message;

  await prospect.save();
  res.json({ success: true, data: prospect });
});

// @route  DELETE /api/prospects/:id
export const deleteProspect = asyncHandler(async (req, res) => {
  const prospect = await Prospect.findById(req.params.id);
  if (!prospect) throw new ApiError(404, 'Prospect not found');
  await prospect.deleteOne();
  res.json({ success: true, message: 'Prospect deleted' });
});

// @route  POST /api/prospects/:id/convert — promote a qualified enquiry to a lead
export const convertProspect = asyncHandler(async (req, res) => {
  const prospect = await Prospect.findById(req.params.id);
  if (!prospect) throw new ApiError(404, 'Prospect not found');
  if (prospect.convertedToLead) throw new ApiError(400, 'This prospect was already converted');

  // Prospect.enquiryFor is what they asked for; Lead.requirement is how the CRM models it
  const purposeMap = {
    buy: 'end_use', rent: 'end_use', lease: 'end_use',
    investment: 'investment', sell: '', not_sure: '',
  };
  const listingMap = { buy: 'sale', sell: 'sale', investment: 'sale', rent: 'rent', lease: 'rent', not_sure: '' };

  const lead = new Lead({
    name: prospect.name,
    phone: prospect.phone,
    email: prospect.email,
    source: prospect.source === 'bulk_import' ? 'other' : prospect.source,
    sourceDetail: prospect.sourceDetail || prospect.campaign,
    requirement: {
      purpose: purposeMap[prospect.enquiryFor] ?? '',
      listingType: listingMap[prospect.enquiryFor] ?? 'sale',
      city: prospect.city,
      notes: prospect.interestedIn || prospect.message,
      ...(req.body.requirement || {}),
    },
    createdBy: req.user._id,
    tags: ['from-prospect'],
  });

  // Honour an explicit agent, otherwise run the normal auto-assignment rule
  let assignmentNote;
  if (req.body.assignedTo) {
    await assignLead(lead, req.body.assignedTo, {
      by: req.user._id, mode: 'manual', reason: 'Converted from prospect',
    });
    assignmentNote = 'Assigned manually on conversion';
  } else {
    // pickAgentForLead returns { agent, strategy, reason } — not a bare id
    const { agent, strategy, reason } = await pickAgentForLead(lead);
    if (agent) {
      await assignLead(lead, agent._id, {
        by: req.user._id, mode: 'auto', reason: `Converted from prospect — auto (${strategy})`,
      });
      assignmentNote = `Auto-assigned to ${agent.name} via ${strategy}`;
    } else {
      await lead.save();   // assignLead() does the saving when an agent was found
      assignmentNote = `Left unassigned — ${reason}`;
    }
  }

  prospect.status = 'converted';
  prospect.convertedToLead = lead._id;
  prospect.convertedAt = new Date();
  prospect.convertedBy = req.user._id;
  await prospect.save();

  res.status(201).json({ success: true, data: lead, prospect, assignmentNote });
});
