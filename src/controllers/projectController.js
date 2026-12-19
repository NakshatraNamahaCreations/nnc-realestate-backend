import Project from '../models/Project.js';
import Property from '../models/Property.js';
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
    filter.$or = [{ name: rx }, { builderName: rx }, { 'address.locality': rx }, { reraNumber: rx }];
  }
  return filter;
};

// @route  GET /api/projects
export const getProjects = asyncHandler(async (req, res) => {
  const filter = buildFilter(req);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Number(req.query.limit) || 50);

  const [projects, total] = await Promise.all([
    Project.find(filter)
      .populate('assignedTo', 'name avatar')
      .sort(req.query.sort || '-createdAt')
      .skip((page - 1) * limit)
      .limit(limit),
    Project.countDocuments(filter),
  ]);

  res.json({ success: true, count: projects.length, total, page, pages: Math.ceil(total / limit) || 1, data: projects });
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

  res.json({
    success: true,
    data: {
      total,
      totalUnits,
      availableUnits,
      byStatus: byStatus.map((s) => ({ status: s._id, count: s.count })),
    },
  });
});

// @route  GET /api/projects/:id
export const getProject = asyncHandler(async (req, res) => {
  const project = await Project.findById(req.params.id)
    .populate('assignedTo', 'name email avatar')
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

  res.json({ success: true, data: project, properties });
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
