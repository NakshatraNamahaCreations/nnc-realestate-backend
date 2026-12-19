import Property from '../models/Property.js';
import User from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';

/** Move a listing to an agent and keep the trail. Shared by the assign
 *  endpoint and by an ordinary edit that happens to change the owner. */
const moveOwner = (property, agentId, { by, reason = '' }) => {
  property.assignedTo = agentId;
  property.assignedAt = new Date();
  property.assignmentHistory.push({ agent: agentId, assignedBy: by, assignedAt: new Date(), reason });
};

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d; };

/**
 * The saved views behind the Properties menu. Each one is just a filter, so a
 * view composes with the ordinary status / type / search filters on top.
 *
 *   mine      — listings this user owns
 *   available — still on the market
 *   today     — owner follow-up due today
 *   followups — a follow-up is booked for today or later
 *   backlog   — the follow-up date has gone by and nobody has acted
 *   all       — no view filter at all
 */
export const PROPERTY_VIEWS = ['all', 'mine', 'available', 'today', 'followups', 'backlog'];

const viewFilter = (view, user) => {
  switch (view) {
    case 'mine':      return { assignedTo: user._id };
    case 'available': return { status: 'available' };
    case 'today':     return { nextFollowUp: { $gte: startOfToday(), $lte: endOfToday() } };
    case 'followups': return { nextFollowUp: { $gte: startOfToday() } };
    case 'backlog':   return { nextFollowUp: { $lt: startOfToday() } };
    default:          return {};
  }
};

// Build a Mongo filter from query params
const buildFilter = (q, user) => {
  const filter = { ...viewFilter(q.view, user) };

  // An explicit status filter wins over the one a view implies
  if (q.status) filter.status = q.status;
  if (q.propertyType) filter.propertyType = q.propertyType;
  if (q.listingType) filter.listingType = q.listingType;
  if (q.city) filter['address.city'] = new RegExp(q.city, 'i');
  if (q.locality) filter['address.locality'] = new RegExp(q.locality, 'i');
  if (q.assignedTo) filter.assignedTo = q.assignedTo;
  if (q.bedrooms) filter.bedrooms = Number(q.bedrooms);

  if (q.minPrice || q.maxPrice) {
    filter.price = {};
    if (q.minPrice) filter.price.$gte = Number(q.minPrice);
    if (q.maxPrice) filter.price.$lte = Number(q.maxPrice);
  }

  if (q.search) {
    const rx = new RegExp(q.search, 'i');
    filter.$or = [
      { title: rx },
      { description: rx },
      { 'address.locality': rx },
      { 'address.city': rx },
      { 'owner.name': rx },
    ];
  }

  return filter;
};

// @route  GET /api/properties
// @access Private
export const getProperties = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Number(req.query.limit) || 12);
  const sort = req.query.sort || '-createdAt';

  const filter = buildFilter(req.query, req.user);

  const [items, total] = await Promise.all([
    Property.find(filter)
      .populate('assignedTo', 'name email phone')
      .populate('createdBy', 'name')
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit),
    Property.countDocuments(filter),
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

// @route  GET /api/properties/summary
// @access Private
// Counts behind the Properties menu — one number per saved view.
export const getPropertySummary = asyncHandler(async (req, res) => {
  const count = (extra) => Property.countDocuments(extra);

  const [all, mine, available, today, followups, backlog] = await Promise.all(
    PROPERTY_VIEWS.map((v) => count(viewFilter(v, req.user)))
  );

  res.json({
    success: true,
    data: { all, mine, available, today, followups, backlog },
  });
});

// @route  GET /api/properties/:id
// @access Private
export const getProperty = asyncHandler(async (req, res) => {
  const property = await Property.findById(req.params.id)
    .populate('assignedTo', 'name email phone')
    .populate('createdBy', 'name')
    .populate('assignmentHistory.agent', 'name')
    .populate('assignmentHistory.assignedBy', 'name');

  if (!property) throw new ApiError(404, 'Property not found');
  res.json({ success: true, data: property });
});

// @route  POST /api/properties
// @access Private
export const createProperty = asyncHandler(async (req, res) => {
  const owner = req.body.assignedTo || req.user._id;
  const property = await Property.create({
    ...req.body,
    createdBy: req.user._id,
    assignedTo: owner,
    assignedAt: new Date(),
    assignmentHistory: [
      { agent: owner, assignedBy: req.user._id, assignedAt: new Date(), reason: 'Listing created' },
    ],
  });
  res.status(201).json({ success: true, data: property });
});

// @route  PUT /api/properties/:id
// @access Private (agents can edit only their own)
export const updateProperty = asyncHandler(async (req, res) => {
  const property = await Property.findById(req.params.id);
  if (!property) throw new ApiError(404, 'Property not found');

  if (req.user.role === 'agent' && String(property.assignedTo) !== String(req.user._id)) {
    throw new ApiError(403, 'You can only edit properties assigned to you');
  }

  // Ownership changes are recorded rather than silently overwritten
  const { assignedTo, assignReason, ...rest } = req.body;
  Object.assign(property, rest);

  if (assignedTo && String(assignedTo) !== String(property.assignedTo)) {
    if (req.user.role === 'agent') throw new ApiError(403, 'Only a manager or admin can reassign a listing');
    moveOwner(property, assignedTo, { by: req.user._id, reason: assignReason || '' });
  }

  await property.save();
  const populated = await Property.findById(property._id).populate('assignedTo', 'name email phone');

  res.json({ success: true, data: populated });
});

// @route  PUT /api/properties/:id/assign
// @access admin, manager
export const assignProperty = asyncHandler(async (req, res) => {
  const { agentId, reason } = req.body;
  if (!agentId) throw new ApiError(400, 'Pick an agent to assign this listing to');

  const property = await Property.findById(req.params.id);
  if (!property) throw new ApiError(404, 'Property not found');

  const agent = await User.findById(agentId);
  if (!agent || !agent.isActive) throw new ApiError(400, 'That user cannot take listings');

  if (String(property.assignedTo) === String(agentId)) {
    throw new ApiError(400, `${agent.name} already holds this listing`);
  }

  moveOwner(property, agentId, { by: req.user._id, reason });
  await property.save();

  const populated = await Property.findById(property._id)
    .populate('assignedTo', 'name email phone')
    .populate('assignmentHistory.agent', 'name')
    .populate('assignmentHistory.assignedBy', 'name');

  res.json({ success: true, message: `Listing assigned to ${agent.name}`, data: populated });
});

// @route  GET /api/properties/workload
// @access Private
// How many listings each person holds — shown beside the names when assigning.
export const getPropertyWorkload = asyncHandler(async (req, res) => {
  const [users, counts] = await Promise.all([
    User.find({ isActive: true, role: { $in: ['agent', 'manager', 'admin'] } }).select('name role').sort('name'),
    Property.aggregate([
      { $match: { status: { $in: ['available', 'under_offer'] } } },
      { $group: { _id: '$assignedTo', count: { $sum: 1 } } },
    ]),
  ]);

  const byId = new Map(counts.map((c) => [String(c._id), c.count]));

  res.json({
    success: true,
    data: {
      agents: users.map((u) => ({ _id: u._id, name: u.name, role: u.role, active: byId.get(String(u._id)) || 0 })),
    },
  });
});

// @route  DELETE /api/properties/:id
// @access admin, manager
export const deleteProperty = asyncHandler(async (req, res) => {
  const property = await Property.findById(req.params.id);
  if (!property) throw new ApiError(404, 'Property not found');

  await property.deleteOne();
  res.json({ success: true, message: 'Property deleted' });
});

// @route  GET /api/properties/:id/matches
// @desc   Leads whose requirement matches this property
// @access Private
export const getMatchingLeads = asyncHandler(async (req, res) => {
  const { default: Lead } = await import('../models/Lead.js');

  const property = await Property.findById(req.params.id);
  if (!property) throw new ApiError(404, 'Property not found');

  const leads = await Lead.find({
    status: { $nin: ['won', 'lost'] },
    'requirement.listingType': property.listingType,
    $and: [
      { $or: [{ 'requirement.propertyType': property.propertyType }, { 'requirement.propertyType': '' }] },
      { $or: [{ 'requirement.budgetMax': { $gte: property.price } }, { 'requirement.budgetMax': 0 }] },
      { $or: [{ 'requirement.budgetMin': { $lte: property.price } }, { 'requirement.budgetMin': 0 }] },
    ],
  })
    .populate('assignedTo', 'name')
    .limit(50)
    .sort('-priority -createdAt');

  res.json({ success: true, count: leads.length, data: leads });
});
