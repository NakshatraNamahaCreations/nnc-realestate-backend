import Lead from '../models/Lead.js';
import Activity from '../models/Activity.js';
import DailyUpdate from '../models/DailyUpdate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { scopeToUser, canWorkOnLead } from '../middleware/auth.js';
import AssignmentRule from '../models/AssignmentRule.js';
import { pickAgentForLead, assignLead, autoAssignUnassigned } from '../services/assignmentService.js';

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

const buildFilter = (req) => {
  const q = req.query;
  const filter = {};
  // Every $or group goes in here. Two groups on one filter would overwrite each
  // other (scope vs. search vs. update-pending), so each becomes an $and member.
  const and = [];

  // What counts as one person's own leads: the ones they hold, plus the ones
  // they entered themselves that nobody owns yet. A lead typed in the field is
  // created without an owner, so without the second clause it would vanish from
  // the app of the person who just captured it. Once a manager assigns it, it
  // leaves their plate — which is exactly what canWorkOnLead() permits too.
  const ownLeads = {
    $or: [
      { assignedTo: req.user._id },
      { assignedTo: null, createdBy: req.user._id },
    ],
  };

  if (req.user.role === 'agent') and.push(ownLeads);   // agents never see the whole book
  if (q.mine === 'true') and.push(ownLeads);           // ?mine=true — the field app's list

  if (q.status) filter.status = q.status;
  if (q.priority) filter.priority = q.priority;
  if (q.source) filter.source = q.source;
  if (q.assignedTo) filter.assignedTo = q.assignedTo;
  if (q.city) filter['requirement.city'] = new RegExp(q.city, 'i');
  if (q.propertyType) filter['requirement.propertyType'] = q.propertyType;

  if (q.unassigned === 'true') {
    filter.assignedTo = null;
    filter.status = { $nin: ['won', 'lost'] };
  }

  // Follow-ups due today or already overdue
  if (q.dueToday === 'true') {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    filter.nextFollowUp = { $lte: end };
    filter.status = { $nin: ['won', 'lost'] };
  }

  if (q.overdue === 'true') {
    filter.nextFollowUp = { $lt: startOfToday() };
    filter.status = { $nin: ['won', 'lost'] };
  }

  // Active leads with no update posted today
  if (q.updatePending === 'true') {
    filter.status = { $nin: ['won', 'lost'] };
    and.push({
      $or: [
        { lastDailyUpdateAt: { $lt: startOfToday() } },
        { lastDailyUpdateAt: null },
        { lastDailyUpdateAt: { $exists: false } },
      ],
    });
  }

  if (q.search) {
    const rx = new RegExp(q.search, 'i');
    and.push({ $or: [{ name: rx }, { phone: rx }, { email: rx }, { 'contactPersons.phone': rx }] });
  }

  if (and.length) filter.$and = and;
  return filter;
};

// @route  GET /api/leads
export const getLeads = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Number(req.query.limit) || 15);
  const sort = req.query.sort || '-createdAt';
  const filter = buildFilter(req);

  const [items, total] = await Promise.all([
    Lead.find(filter)
      .populate('assignedTo', 'name email avatar')
      .populate('interestedProperties', 'title price address.locality')
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit),
    Lead.countDocuments(filter),
  ]);

  res.json({
    success: true,
    count: items.length,
    total,
    page,
    pages: Math.ceil(total / limit) || 1,
    data: items,
  });
});

// @route  GET /api/leads/pipeline  — kanban board data
export const getPipeline = asyncHandler(async (req, res) => {
  const filter = { ...scopeToUser(req) };
  if (req.query.assignedTo) filter.assignedTo = req.query.assignedTo;

  const leads = await Lead.find(filter)
    .populate('assignedTo', 'name avatar')
    .sort('-updatedAt')
    .limit(500);

  const stages = ['new', 'contacted', 'qualified', 'site_visit', 'negotiation', 'won', 'lost'];
  const grouped = Object.fromEntries(stages.map((s) => [s, []]));
  leads.forEach((l) => grouped[l.status]?.push(l));

  res.json({ success: true, data: grouped });
});

// @route  GET /api/leads/:id
export const getLead = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id)
    .populate('assignedTo', 'name email phone avatar')
    .populate('createdBy', 'name')
    .populate('assignmentHistory.agent', 'name')
    .populate('assignmentHistory.assignedBy', 'name')
    .populate('interestedProperties', 'title price propertyType address images status')
    .populate('shortlistedProperties', 'title price propertyType address images status');

  if (!lead) throw new ApiError(404, 'Lead not found');

  const [activities, dailyUpdates] = await Promise.all([
    Activity.find({ lead: lead._id }).populate('assignedTo', 'name').sort('-createdAt'),
    DailyUpdate.find({ lead: lead._id }).populate('agent', 'name').sort('-date').limit(30),
  ]);

  res.json({ success: true, data: { lead, activities, dailyUpdates } });
});

// @route  POST /api/leads
export const createLead = asyncHandler(async (req, res) => {
  const duplicate = await Lead.findOne({ phone: req.body.phone });

  const lead = new Lead({
    ...req.body,
    assignedTo: undefined,          // set below through the assignment flow
    assignmentHistory: [],
    createdBy: req.user._id,
  });
  await lead.save();

  let assignmentNote = null;

  if (req.body.assignedTo) {
    // Explicit manual assignment from the form
    await assignLead(lead, req.body.assignedTo, {
      by: req.user._id,
      mode: 'manual',
      reason: 'Assigned while creating the lead',
    });
    assignmentNote = 'Assigned manually';
  } else {
    // Fall back to the auto-assignment rule
    const { agent, strategy, reason } = await pickAgentForLead(lead);
    if (agent) {
      await assignLead(lead, agent._id, { by: req.user._id, mode: 'auto', reason: `Auto (${strategy})` });
      assignmentNote = `Auto-assigned to ${agent.name} via ${strategy}`;
    } else {
      assignmentNote = `Left unassigned — ${reason}`;
    }
  }

  const populated = await Lead.findById(lead._id).populate('assignedTo', 'name email');

  res.status(201).json({
    success: true,
    data: populated,
    assignmentNote,
    ...(duplicate && {
      warning: `A lead with phone ${req.body.phone} already exists (${duplicate.name})`,
    }),
  });
});

// @route  PUT /api/leads/:id
export const updateLead = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id);
  if (!lead) throw new ApiError(404, 'Lead not found');

  if (!canWorkOnLead(req.user, lead)) {
    throw new ApiError(403, 'You can only edit leads assigned to you');
  }

  const previousStatus = lead.status;

  // Assignment changes go through assignLead so history stays correct
  const { assignedTo, ...rest } = req.body;
  Object.assign(lead, rest);

  if (assignedTo && String(assignedTo) !== String(lead.assignedTo)) {
    if (req.user.role === 'agent') throw new ApiError(403, 'Only a manager or admin can reassign leads');
    await assignLead(lead, assignedTo, { by: req.user._id, mode: 'reassign', reason: req.body.assignReason || '' });
  } else {
    await lead.save();
  }

  // Log the stage change on the timeline automatically
  if (req.body.status && req.body.status !== previousStatus) {
    await Activity.create({
      type: 'note',
      subject: `Status changed: ${previousStatus} → ${req.body.status}`,
      notes: req.body.lostNote || '',
      lead: lead._id,
      status: 'completed',
      completedAt: new Date(),
      assignedTo: lead.assignedTo,
      createdBy: req.user._id,
    });
  }

  const populated = await Lead.findById(lead._id).populate('assignedTo', 'name email');
  res.json({ success: true, data: populated });
});

// @route  DELETE /api/leads/:id   (admin, manager)
export const deleteLead = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id);
  if (!lead) throw new ApiError(404, 'Lead not found');

  await Promise.all([
    Activity.deleteMany({ lead: lead._id }),
    DailyUpdate.deleteMany({ lead: lead._id }),
  ]);
  await lead.deleteOne();

  res.json({ success: true, message: 'Lead and its history deleted' });
});

/* ------------------------------------------------------------------ */
/*  Assignment                                                         */
/* ------------------------------------------------------------------ */

// @route  PUT /api/leads/:id/assign   (admin, manager)
export const assignLeadManually = asyncHandler(async (req, res) => {
  const { agentId, reason } = req.body;
  if (!agentId) throw new ApiError(400, 'agentId is required');

  const lead = await Lead.findById(req.params.id);
  if (!lead) throw new ApiError(404, 'Lead not found');

  await assignLead(lead, agentId, { by: req.user._id, mode: 'manual', reason });

  const populated = await Lead.findById(lead._id).populate('assignedTo', 'name email');
  res.json({ success: true, data: populated, message: `Lead assigned to ${populated.assignedTo.name}` });
});

// @route  POST /api/leads/:id/auto-assign   (admin, manager)
export const autoAssignOne = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id);
  if (!lead) throw new ApiError(404, 'Lead not found');

  const { agent, strategy, reason } = await pickAgentForLead(lead);
  if (!agent) throw new ApiError(400, reason || 'No agent could be selected');

  await assignLead(lead, agent._id, { by: req.user._id, mode: 'auto', reason: `Auto (${strategy})` });

  const populated = await Lead.findById(lead._id).populate('assignedTo', 'name email');
  res.json({ success: true, data: populated, message: `Auto-assigned to ${agent.name} (${strategy})` });
});

// @route  POST /api/leads/auto-assign-all   (admin, manager)
export const autoAssignAll = asyncHandler(async (req, res) => {
  // The master switch governs this too — refuse plainly instead of
  // looping over every lead and reporting '0 of N distributed'.
  const settings = await AssignmentRule.getSettings();
  if (!settings.autoAssignEnabled) {
    throw new ApiError(400, 'Auto-assignment is turned off. Turn it on in Lead assignment, or assign these leads by hand.');
  }

  const results = await autoAssignUnassigned(req.user._id);
  const assigned = results.filter((r) => r.assigned).length;

  res.json({
    success: true,
    message: `${assigned} of ${results.length} unassigned leads were distributed`,
    data: results,
  });
});

// @route  POST /api/leads/bulk-assign   (admin, manager)
export const bulkAssign = asyncHandler(async (req, res) => {
  const { leadIds, agentId, reason } = req.body;
  if (!Array.isArray(leadIds) || !leadIds.length) throw new ApiError(400, 'leadIds array is required');
  if (!agentId) throw new ApiError(400, 'agentId is required');

  const leads = await Lead.find({ _id: { $in: leadIds } });
  for (const lead of leads) {
    await assignLead(lead, agentId, { by: req.user._id, mode: 'manual', reason: reason || 'Bulk assignment' });
  }

  res.json({ success: true, message: `${leads.length} leads assigned`, count: leads.length });
});

/* ------------------------------------------------------------------ */
/*  Contact persons                                                    */
/* ------------------------------------------------------------------ */

// @route  POST /api/leads/:id/contacts
export const addContactPerson = asyncHandler(async (req, res) => {
  const { name, phone } = req.body;
  if (!name || !phone) throw new ApiError(400, 'Contact name and phone are required');

  const lead = await Lead.findById(req.params.id);
  if (!lead) throw new ApiError(404, 'Lead not found');

  // Only one primary contact at a time
  if (req.body.isPrimary) lead.contactPersons.forEach((c) => { c.isPrimary = false; });

  lead.contactPersons.push(req.body);
  await lead.save();

  res.status(201).json({ success: true, data: lead.contactPersons });
});

// @route  PUT /api/leads/:id/contacts/:contactId
export const updateContactPerson = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id);
  if (!lead) throw new ApiError(404, 'Lead not found');

  const contact = lead.contactPersons.id(req.params.contactId);
  if (!contact) throw new ApiError(404, 'Contact person not found');

  if (req.body.isPrimary) lead.contactPersons.forEach((c) => { c.isPrimary = false; });
  Object.assign(contact, req.body);
  await lead.save();

  res.json({ success: true, data: lead.contactPersons });
});

// @route  DELETE /api/leads/:id/contacts/:contactId
export const deleteContactPerson = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id);
  if (!lead) throw new ApiError(404, 'Lead not found');

  const contact = lead.contactPersons.id(req.params.contactId);
  if (!contact) throw new ApiError(404, 'Contact person not found');

  contact.deleteOne();
  await lead.save();

  res.json({ success: true, data: lead.contactPersons });
});

/* ------------------------------------------------------------------ */
/*  Property matching                                                  */
/* ------------------------------------------------------------------ */

// @route  GET /api/leads/:id/matches
export const getMatchingProperties = asyncHandler(async (req, res) => {
  const { default: Property } = await import('../models/Property.js');

  const lead = await Lead.findById(req.params.id);
  if (!lead) throw new ApiError(404, 'Lead not found');

  const r = lead.requirement || {};
  const filter = { status: 'available' };

  if (r.listingType) filter.listingType = r.listingType;
  if (r.propertyType) filter.propertyType = r.propertyType;
  if (r.bedrooms) filter.bedrooms = { $gte: r.bedrooms };
  if (r.areaMin) filter.area = { $gte: r.areaMin };
  if (r.budgetMin || r.budgetMax) {
    filter.price = {};
    if (r.budgetMin) filter.price.$gte = r.budgetMin;
    if (r.budgetMax) filter.price.$lte = r.budgetMax;
  }
  if (r.preferredLocalities?.length) {
    filter['address.locality'] = { $in: r.preferredLocalities.map((l) => new RegExp(l, 'i')) };
  }

  const properties = await Property.find(filter).limit(50).sort('-isFeatured -createdAt');
  res.json({ success: true, count: properties.length, data: properties });
});
