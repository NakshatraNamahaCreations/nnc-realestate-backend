import mongoose from 'mongoose';
import Project from '../models/Project.js';
import Property from '../models/Property.js';
import Unit, { TAKEN_STATUSES } from '../models/Unit.js';
import User from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';

const buildFilter = (req) => {
  const q = req.query;
  const filter = {};

  if (q.status) filter.status = q.status;
  if (q.projectType) filter.projectType = q.projectType;
  if (q.builderName) filter.builderName = new RegExp(q.builderName, 'i');
  if (q.city) filter['address.city'] = new RegExp(q.city, 'i');
  if (q.locality) filter['address.locality'] = new RegExp(q.locality, 'i');
  if (q.assignedTo) filter.assignedTo = q.assignedTo;
  if (q.manager) filter.manager = q.manager;
  if (q.unmanaged === 'true') filter.manager = null;
  if (q.code) filter.code = new RegExp(`^${q.code}`, 'i');
  if (q.isFeatured === 'true') filter.isFeatured = true;
  if (q.isActive === 'false') filter.isActive = false;
  else if (q.isActive !== 'all') filter.isActive = true;

  if (q.minPrice || q.maxPrice) {
    filter.priceMin = {};
    if (q.maxPrice) filter.priceMin.$lte = Number(q.maxPrice);
    if (q.minPrice) filter.priceMax = { $gte: Number(q.minPrice) };
    if (!Object.keys(filter.priceMin).length) delete filter.priceMin;
  }

  if (q.search) {
    const rx = new RegExp(q.search.trim(), 'i');
    filter.$or = [{ name: rx }, { legalName: rx }, { code: rx }, { builderName: rx },
                  { 'address.locality': rx }, { reraNumber: rx }];
  }
  return filter;
};

/** One inventory rollup per project id, keyed by id as a string. */
const inventoryByProject = async (ids) => {
  if (!ids.length) return new Map();
  const rows = await Unit.aggregate([
    { $match: { project: { $in: ids.map((id) => new mongoose.Types.ObjectId(String(id))) } } },
    {
      $group: {
        _id: '$project',
        total: { $sum: 1 },
        available: { $sum: { $cond: [{ $eq: ['$status', 'available'] }, 1, 0] } },
        taken: { $sum: { $cond: [{ $in: ['$status', TAKEN_STATUSES] }, 1, 0] } },
        value: { $sum: { $cond: [{ $in: ['$status', TAKEN_STATUSES] }, '$totalPrice', 0] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), {
    total: r.total, available: r.available, taken: r.taken, value: r.value,
  }]));
};

// @route  GET /api/projects
export const getProjects = asyncHandler(async (req, res) => {
  const filter = buildFilter(req);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Number(req.query.limit) || 50);

  const [projects, total] = await Promise.all([
    Project.find(filter)
      .populate('assignedTo', 'name avatar')
      .populate('manager', 'name avatar role')
      .sort(req.query.sort || '-createdAt')
      .skip((page - 1) * limit)
      .limit(limit),
    Project.countDocuments(filter),
  ]);

  // Inventory counts come from the Unit records, not the hand-typed unit-type
  // totals, so the list can never claim a flat is free after it was booked.
  const live = await inventoryByProject(projects.map((p) => p._id));
  const data = projects.map((p) => ({
    ...p.toObject({ virtuals: true }),
    inventory: live.get(String(p._id)) || { total: 0, available: 0, taken: 0, value: 0 },
  }));

  res.json({ success: true, count: data.length, total, page, pages: Math.ceil(total / limit) || 1, data });
});

// @route  GET /api/projects/summary
export const getProjectSummary = asyncHandler(async (req, res) => {
  const [byStatus, total, units] = await Promise.all([
    Project.aggregate([
      { $match: { isActive: true } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    Project.countDocuments({ isActive: true }),
    Project.aggregate([
      { $match: { isActive: true } },
      { $group: { _id: null, totalUnits: { $sum: '$totalUnits' }, availableUnits: { $sum: '$availableUnits' } } },
    ]),
  ]);

  const { totalUnits = 0, availableUnits = 0 } = units[0] || {};

  // What the Unit collection actually holds, which is what Inventory shows.
  const inv = await Unit.aggregate([
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        available: { $sum: { $cond: [{ $eq: ['$status', 'available'] }, 1, 0] } },
        taken: { $sum: { $cond: [{ $in: ['$status', TAKEN_STATUSES] }, 1, 0] } },
        value: { $sum: { $cond: [{ $in: ['$status', TAKEN_STATUSES] }, '$totalPrice', 0] } },
      },
    },
  ]);
  const inventory = inv[0] || { total: 0, available: 0, taken: 0, value: 0 };
  delete inventory._id;

  res.json({
    success: true,
    data: {
      total,
      totalUnits,
      availableUnits,
      inventory,
      byStatus: byStatus.map((s) => ({ status: s._id, count: s.count })),
    },
  });
});

// @route  GET /api/projects/:id
export const getProject = asyncHandler(async (req, res) => {
  const project = await Project.findById(req.params.id)
    .populate('assignedTo', 'name email avatar')
    .populate('manager', 'name email avatar role')
    .populate('salesTeam', 'name avatar role')
    .populate('createdBy', 'name');

  if (!project) throw new ApiError(404, 'Project not found');

  // Listings that sit inside this project, matched on locality + title
  const properties = await Property.find({
    $or: [
      { title: new RegExp(project.name, 'i') },
      { 'address.locality': project.address?.locality || '__none__' },
    ],
  })
    .select('title propertyType price status area areaUnit bedrooms')
    .limit(20);

  // Inventory, split the two ways the detail page shows it
  const pid = new mongoose.Types.ObjectId(String(project._id));
  const [byStatus, byType, byBlock] = await Promise.all([
    Unit.aggregate([{ $match: { project: pid } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Unit.aggregate([
      { $match: { project: pid } },
      {
        $group: {
          _id: '$unitType',
          total: { $sum: 1 },
          available: { $sum: { $cond: [{ $eq: ['$status', 'available'] }, 1, 0] } },
          taken: { $sum: { $cond: [{ $in: ['$status', TAKEN_STATUSES] }, 1, 0] } },
          minPrice: { $min: '$totalPrice' },
          maxPrice: { $max: '$totalPrice' },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Unit.aggregate([
      { $match: { project: pid } },
      {
        $group: {
          _id: '$block',
          total: { $sum: 1 },
          available: { $sum: { $cond: [{ $eq: ['$status', 'available'] }, 1, 0] } },
          taken: { $sum: { $cond: [{ $in: ['$status', TAKEN_STATUSES] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const statusCounts = Object.fromEntries(byStatus.map((r) => [r._id, r.count]));
  const total = byStatus.reduce((n, r) => n + r.count, 0);
  const taken = byType.reduce((n, r) => n + r.taken, 0);

  res.json({
    success: true,
    data: project,
    properties,
    inventory: {
      total,
      available: statusCounts.available || 0,
      taken,
      byStatus: statusCounts,
      byType: byType.map((t) => ({ unitType: t._id || 'Unspecified', ...t, _id: undefined })),
      byBlock: byBlock.map((b) => ({ block: b._id || 'Unassigned', total: b.total, available: b.available, taken: b.taken })),
    },
  });
});

// @route  POST /api/projects
export const createProject = asyncHandler(async (req, res) => {
  const project = await Project.create({ ...req.body, createdBy: req.user._id });
  res.status(201).json({ success: true, data: project });
});

// @route  PUT /api/projects/:id
export const updateProject = asyncHandler(async (req, res) => {
  const project = await Project.findById(req.params.id);
  if (!project) throw new ApiError(404, 'Project not found');

  Object.assign(project, req.body);
  await project.save();
  res.json({ success: true, data: project });
});

// @route  DELETE /api/projects/:id
export const deleteProject = asyncHandler(async (req, res) => {
  const project = await Project.findById(req.params.id);
  if (!project) throw new ApiError(404, 'Project not found');
  await project.deleteOne();
  res.json({ success: true, message: 'Project deleted' });
});

/**
 * @route PUT /api/projects/:id/manager
 * Put someone in charge of a project, and optionally name the sales team that
 * may work its inventory. Passing an empty manager clears it.
 */
export const assignProjectManager = asyncHandler(async (req, res) => {
  const project = await Project.findById(req.params.id);
  if (!project) throw new ApiError(404, 'Project not found');

  const { manager, salesTeam } = req.body;

  if (manager) {
    const user = await User.findById(manager).select('_id name isActive');
    if (!user) throw new ApiError(404, 'That team member does not exist');
    if (user.isActive === false) throw new ApiError(400, `${user.name} is no longer active`);
    project.manager = user._id;
  } else if (manager === null || manager === '') {
    project.manager = undefined;
  }

  if (Array.isArray(salesTeam)) {
    const found = await User.find({ _id: { $in: salesTeam }, isActive: { $ne: false } }).select('_id');
    project.salesTeam = found.map((u) => u._id);
  }

  await project.save();
  const saved = await project.populate([
    { path: 'manager', select: 'name email avatar role' },
    { path: 'salesTeam', select: 'name avatar role' },
  ]);
  res.json({ success: true, data: saved, message: 'Project team updated' });
});
