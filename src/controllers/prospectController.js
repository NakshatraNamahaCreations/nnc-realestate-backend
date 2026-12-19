import Prospect from '../models/Prospect.js';
import Lead from '../models/Lead.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { pickAgentForLead, assignLead } from '../services/assignmentService.js';

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d; };

/** Statuses that still need somebody to do something. */
const OPEN = ['new', 'attempted', 'contacted', 'qualified'];

/**
 * The saved views behind the Prospects menu. Each one is only a filter, so a
 * view composes with the ordinary status / source / search filters on top.
 *
 *   new         — nobody has touched the enquiry yet
 *   working     — someone has tried or spoken
 *   today       — a call-back is booked for today
 *   backlog     — the call-back date went by with nothing logged
 *   due         — today's and the backlog together
 *   shortlisted — starred by hand
 *   all         — no view filter at all
 */
export const PROSPECT_VIEWS = [
  'all', 'new', 'working', 'today', 'backlog', 'due',
  'shortlisted', 'qualified', 'converted', 'junk',
];

const viewFilter = (view) => {
  switch (view) {
    case 'new':         return { status: 'new' };
    case 'working':     return { status: { $in: ['attempted', 'contacted'] } };
    case 'qualified':   return { status: 'qualified' };
    case 'converted':   return { status: 'converted' };
    case 'junk':        return { status: { $in: ['junk', 'dropped'] } };
    case 'shortlisted': return { shortlisted: true };
    case 'today':       return { status: { $in: OPEN }, nextFollowUp: { $gte: startOfToday(), $lte: endOfToday() } };
    case 'backlog':     return { status: { $in: OPEN }, nextFollowUp: { $lt: startOfToday() } };
    case 'due':         return { status: { $in: OPEN }, nextFollowUp: { $lte: endOfToday() } };
    default:            return {};
  }
};

/** Agents only ever see their own enquiries. */
const scope = (user) => (user.role === 'agent' ? { assignedTo: user._id } : {});

const buildFilter = (req) => {
  const q = req.query;
  const filter = { ...scope(req.user), ...viewFilter(q.view) };

  // An explicit status filter wins over the one a view implies
  if (q.status) filter.status = q.status;
  if (q.source) filter.source = q.source;
  if (q.enquiryFor) filter.enquiryFor = q.enquiryFor;
  if (q.assignedTo) filter.assignedTo = q.assignedTo;
  if (q.unassigned === 'true') filter.assignedTo = null;
  if (q.shortlisted === 'true') filter.shortlisted = true;
  if (q.city) filter.city = new RegExp(q.city, 'i');

  if (q.from || q.to) {
    filter.createdAt = {};
    if (q.from) filter.createdAt.$gte = new Date(q.from);
    if (q.to) {
      const end = new Date(q.to);
      end.setHours(23, 59, 59, 999);
      filter.createdAt.$lte = end;
    }
  }

  if (q.search) {
    const rx = new RegExp(q.search.trim(), 'i');
    filter.$or = [{ name: rx }, { phone: rx }, { email: rx }, { interestedIn: rx }];
  }
  return filter;
};

/**
 * Sort By / Order By, as two separate controls. Only known fields are
 * accepted, so a bad query string cannot reach Mongo.
 */
const SORTABLE = ['createdAt', 'updatedAt', 'name', 'nextFollowUp', 'callAttempts', 'status'];

const buildSort = (q) => {
  const field = SORTABLE.includes(q.sortBy) ? q.sortBy : 'createdAt';
  const dir = q.order === 'asc' ? '' : '-';
  return q.sort || `${dir}${field}`;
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
      .sort(buildSort(req.query))
      .skip((page - 1) * limit)
      .limit(limit),
    Prospect.countDocuments(filter),
  ]);

  res.json({ success: true, count: prospects.length, total, page, pages: Math.ceil(total / limit) || 1, data: prospects });
});

/**
 * @route  GET /api/prospects/summary
 *
 * One count per saved view, so the menu badges, the tabs and the tiles all
 * read the same numbers rather than each working them out differently.
 */
export const getProspectSummary = asyncHandler(async (req, res) => {
  const base = scope(req.user);
  const count = (extra) => Prospect.countDocuments({ ...base, ...extra });

  const [counts, addedToday, bySource] = await Promise.all([
    Promise.all(PROSPECT_VIEWS.map((v) => count(viewFilter(v)))),
    count({ createdAt: { $gte: startOfToday(), $lte: endOfToday() } }),
    Prospect.aggregate([
      { $match: base },
      { $group: { _id: '$source', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
  ]);

  res.json({
    success: true,
    data: {
      ...Object.fromEntries(PROSPECT_VIEWS.map((v, i) => [v, counts[i]])),
      total: counts[PROSPECT_VIEWS.indexOf('all')],
      addedToday,
      bySource: bySource.map((s) => ({ source: s._id, count: s.count })),
    },
  });
});

/**
 * @route  PUT /api/prospects/:id/shortlist
 *
 * Star or unstar an enquiry. Body { shortlisted } sets it outright; with no
 * body it toggles, which is what the star button in the list sends.
 */
export const toggleShortlist = asyncHandler(async (req, res) => {
  const prospect = await Prospect.findById(req.params.id);
  if (!prospect) throw new ApiError(404, 'Prospect not found');

  if (req.user.role === 'agent' && String(prospect.assignedTo) !== String(req.user._id)) {
    throw new ApiError(403, 'You can only shortlist enquiries assigned to you');
  }

  prospect.shortlisted = typeof req.body?.shortlisted === 'boolean'
    ? req.body.shortlisted
    : !prospect.shortlisted;
  await prospect.save();

  res.json({ success: true, data: prospect });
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
