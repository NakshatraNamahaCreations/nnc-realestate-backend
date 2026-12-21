import mongoose from 'mongoose';
import Unit, { UNIT_STATUSES, OPEN_STATUSES, TAKEN_STATUSES } from '../models/Unit.js';
import Project from '../models/Project.js';
import Contact from '../models/Contact.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';

/** The saved views behind the Inventory menu. */
export const UNIT_VIEWS = ['all', 'available', 'held', 'booked', 'sold', 'unsold', 'taken'];

const viewFilter = (view) => {
  switch (view) {
    case 'available': return { status: 'available' };
    case 'held':      return { status: { $in: ['held', 'blocked'] } };
    case 'booked':    return { status: { $in: ['booked', 'agreement'] } };
    case 'sold':      return { status: { $in: ['registered', 'sold'] } };
    case 'unsold':    return { status: { $in: OPEN_STATUSES } };
    case 'taken':     return { status: { $in: TAKEN_STATUSES } };
    default:          return {};
  }
};

const SORTABLE = ['unitNumber', 'floor', 'totalPrice', 'builtUpArea', 'createdAt', 'updatedAt', 'status', 'bedrooms'];

const buildSort = (q) => {
  const field = SORTABLE.includes(q.sortBy) ? q.sortBy : 'unitNumber';
  const dir = q.order === 'desc' ? '-' : '';
  // Inside a tower, block then floor then number is the order people read.
  if (field === 'unitNumber') return { block: 1, floor: dir === '-' ? -1 : 1, unitNumber: dir === '-' ? -1 : 1 };
  return `${dir}${field}`;
};

const buildFilter = (req) => {
  const q = req.query;
  const filter = {};
  const and = [];

  const view = viewFilter(q.view);
  if (Object.keys(view).length) and.push(view);

  if (q.project) filter.project = q.project;
  if (q.block) filter.block = q.block;
  if (q.floor !== undefined && q.floor !== '') filter.floor = Number(q.floor);
  if (q.unitType) filter.unitType = q.unitType;
  if (q.bedrooms) filter.bedrooms = Number(q.bedrooms);
  if (q.unitClass) filter.unitClass = q.unitClass;
  if (q.facing) filter.facing = q.facing;
  // An explicit status wins over the view, so a tab plus a dropdown behaves.
  if (q.status) filter.status = q.status;
  if (q.client) filter.client = q.client;
  if (q.unassigned === 'true') filter.client = null;

  if (q.minPrice || q.maxPrice) {
    filter.totalPrice = {};
    if (q.minPrice) filter.totalPrice.$gte = Number(q.minPrice);
    if (q.maxPrice) filter.totalPrice.$lte = Number(q.maxPrice);
  }

  if (q.search) {
    const rx = new RegExp(q.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    and.push({ $or: [{ unitNumber: rx }, { block: rx }, { unitType: rx }, { notes: rx }] });
  }

  if (and.length) filter.$and = and;
  return filter;
};

// @route  GET /api/units
export const getUnits = asyncHandler(async (req, res) => {
  const filter = buildFilter(req);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(500, Number(req.query.limit) || 50);

  const [units, total] = await Promise.all([
    Unit.find(filter)
      .populate('project', 'name code address logoUrl')
      .populate('client', 'name phone email contactType')
      .populate('bookedBy', 'name avatar')
      .sort(buildSort(req.query))
      .skip((page - 1) * limit)
      .limit(limit),
    Unit.countDocuments(filter),
  ]);

  res.json({
    success: true,
    count: units.length,
    total,
    page,
    pages: Math.ceil(total / limit) || 1,
    data: units,
  });
});

// @route  GET /api/units/summary
// Counts for the tiles and the menu badges. A `project` narrows all of it.
export const getUnitSummary = asyncHandler(async (req, res) => {
  const base = req.query.project ? { project: new mongoose.Types.ObjectId(req.query.project) } : {};

  const [byStatus, byType, byProject, money] = await Promise.all([
    Unit.aggregate([{ $match: base }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Unit.aggregate([
      { $match: base },
      {
        $group: {
          _id: '$unitType',
          total: { $sum: 1 },
          available: { $sum: { $cond: [{ $eq: ['$status', 'available'] }, 1, 0] } },
          taken: { $sum: { $cond: [{ $in: ['$status', TAKEN_STATUSES] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Unit.aggregate([
      { $match: base },
      {
        $group: {
          _id: '$project',
          total: { $sum: 1 },
          available: { $sum: { $cond: [{ $eq: ['$status', 'available'] }, 1, 0] } },
          taken: { $sum: { $cond: [{ $in: ['$status', TAKEN_STATUSES] }, 1, 0] } },
        },
      },
    ]),
    Unit.aggregate([
      { $match: base },
      {
        $group: {
          _id: null,
          valueTaken: { $sum: { $cond: [{ $in: ['$status', TAKEN_STATUSES] }, '$totalPrice', 0] } },
          valueAvailable: { $sum: { $cond: [{ $eq: ['$status', 'available'] }, '$totalPrice', 0] } },
          tokenCollected: { $sum: '$tokenAmount' },
        },
      },
    ]),
  ]);

  const counts = Object.fromEntries(UNIT_STATUSES.map((s) => [s, 0]));
  let total = 0;
  byStatus.forEach((r) => { counts[r._id] = r.count; total += r.count; });

  const sum = (list) => list.reduce((n, s) => n + (counts[s] || 0), 0);

  res.json({
    success: true,
    data: {
      total,
      ...counts,
      unsold: sum(OPEN_STATUSES),
      taken: sum(TAKEN_STATUSES),
      // The two the menu shows as badges
      availableCount: counts.available,
      bookedCount: counts.booked + counts.agreement,
      valueTaken: money[0]?.valueTaken || 0,
      valueAvailable: money[0]?.valueAvailable || 0,
      tokenCollected: money[0]?.tokenCollected || 0,
      byType: byType.map((t) => ({ unitType: t._id || 'Unspecified', total: t.total, available: t.available, taken: t.taken })),
      byProject: byProject.map((p) => ({ project: p._id, total: p.total, available: p.available, taken: p.taken })),
    },
  });
});

// @route  GET /api/units/clients
// Client-wise rollup: who holds what, across every project.
export const getUnitsByClient = asyncHandler(async (req, res) => {
  const match = { client: { $ne: null }, status: { $in: TAKEN_STATUSES } };
  if (req.query.project) match.project = new mongoose.Types.ObjectId(req.query.project);

  const rows = await Unit.aggregate([
    { $match: match },
    {
      $group: {
        _id: '$client',
        units: { $sum: 1 },
        value: { $sum: '$totalPrice' },
        tokenPaid: { $sum: '$tokenAmount' },
        projects: { $addToSet: '$project' },
        unitNumbers: { $push: { _id: '$_id', unitNumber: '$unitNumber', unitType: '$unitType', status: '$status', totalPrice: '$totalPrice', project: '$project' } },
        lastBookedAt: { $max: '$bookedAt' },
      },
    },
    { $sort: { value: -1 } },
    { $limit: 200 },
  ]);

  // Populate by hand: an aggregate cannot use .populate().
  const [contacts, projects] = await Promise.all([
    Contact.find({ _id: { $in: rows.map((r) => r._id) } }).select('name phone email contactType assignedTo'),
    Project.find({ _id: { $in: rows.flatMap((r) => r.projects) } }).select('name code'),
  ]);
  const contactById = new Map(contacts.map((c) => [String(c._id), c]));
  const projectById = new Map(projects.map((p) => [String(p._id), p]));

  const data = rows.map((r) => ({
    client: contactById.get(String(r._id)) || { _id: r._id, name: 'Unknown client' },
    units: r.units,
    value: r.value,
    tokenPaid: r.tokenPaid,
    lastBookedAt: r.lastBookedAt,
    projects: r.projects.map((p) => projectById.get(String(p))).filter(Boolean),
    unitList: r.unitNumbers.map((u) => ({ ...u, project: projectById.get(String(u.project)) || null })),
  }));

  res.json({ success: true, count: data.length, data });
});

// @route  GET /api/units/:id
export const getUnit = asyncHandler(async (req, res) => {
  const unit = await Unit.findById(req.params.id)
    .populate('project', 'name code address logoUrl unitTypes blocks unitClasses')
    .populate('client', 'name phone email contactType panNumber')
    .populate('lead', 'name phone stage')
    .populate('bookedBy', 'name avatar')
    .populate('history.by', 'name avatar')
    .populate('history.client', 'name phone');

  if (!unit) throw new ApiError(404, 'Unit not found');
  res.json({ success: true, data: unit });
});

const assertProject = async (id) => {
  if (!id) throw new ApiError(400, 'A unit must belong to a project');
  const project = await Project.findById(id).select('_id name code');
  if (!project) throw new ApiError(404, 'Project not found');
  return project;
};

// @route  POST /api/units
export const createUnit = asyncHandler(async (req, res) => {
  await assertProject(req.body.project);

  const exists = await Unit.findOne({ project: req.body.project, unitNumber: String(req.body.unitNumber || '').trim() });
  if (exists) throw new ApiError(409, `Unit ${req.body.unitNumber} already exists in this project`);

  const unit = await Unit.create({
    ...req.body,
    createdBy: req.user._id,
    history: [{ by: req.user._id, to: req.body.status || 'available', note: 'Unit added' }],
  });
  res.status(201).json({ success: true, data: unit });
});

/**
 * @route POST /api/units/bulk
 * Generate a block's worth of inventory in one go: floors × units per floor,
 * numbered "<prefix><floor><nn>". Units that already exist are skipped rather
 * than failing the whole run, and the response says how many of each.
 */
export const bulkCreateUnits = asyncHandler(async (req, res) => {
  const {
    project, block = '', fromFloor = 1, toFloor = 1, unitsPerFloor = 1,
    prefix = '', startNumber = 1, padTo = 2,
    unitType = '', bedrooms = 0, bathrooms = 0, unitClass = '',
    carpetArea = 0, builtUpArea = 0, superBuiltUpArea = 0,
    ratePerSqft = 0, basePrice = 0, parkingSlots = 0, status = 'available',
  } = req.body;

  await assertProject(project);

  const from = Number(fromFloor);
  const to = Number(toFloor);
  const perFloor = Number(unitsPerFloor);

  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) {
    throw new ApiError(400, 'The last floor cannot be below the first');
  }
  if (!Number.isFinite(perFloor) || perFloor < 1) throw new ApiError(400, 'Units per floor must be at least 1');

  const planned = (to - from + 1) * perFloor;
  if (planned > 500) throw new ApiError(400, `That would create ${planned} units. Generate at most 500 at a time.`);

  const docs = [];
  for (let floor = from; floor <= to; floor += 1) {
    for (let i = 0; i < perFloor; i += 1) {
      const seq = String(Number(startNumber) + i).padStart(Number(padTo) || 2, '0');
      docs.push({
        project, block, floor,
        unitNumber: `${prefix}${floor}${seq}`,
        unitType, bedrooms, bathrooms, unitClass,
        carpetArea, builtUpArea, superBuiltUpArea,
        ratePerSqft, basePrice, parkingSlots, status,
        createdBy: req.user._id,
        history: [{ by: req.user._id, to: status, note: 'Generated in bulk' }],
      });
    }
  }

  const wanted = docs.map((d) => d.unitNumber);
  const taken = await Unit.find({ project, unitNumber: { $in: wanted } }).select('unitNumber');
  const takenSet = new Set(taken.map((t) => t.unitNumber));
  const fresh = docs.filter((d) => !takenSet.has(d.unitNumber));

  // insertMany would skip the pre-save hook that prices a unit, so save each.
  const created = [];
  for (const doc of fresh) created.push(await new Unit(doc).save());

  res.status(201).json({
    success: true,
    data: created,
    created: created.length,
    skipped: takenSet.size,
    message: `${created.length} units created${takenSet.size ? `, ${takenSet.size} already existed` : ''}`,
  });
});

// @route  PUT /api/units/:id
export const updateUnit = asyncHandler(async (req, res) => {
  const unit = await Unit.findById(req.params.id);
  if (!unit) throw new ApiError(404, 'Unit not found');

  if (req.body.unitNumber && req.body.unitNumber !== unit.unitNumber) {
    const clash = await Unit.findOne({
      project: unit.project, unitNumber: String(req.body.unitNumber).trim(), _id: { $ne: unit._id },
    });
    if (clash) throw new ApiError(409, `Unit ${req.body.unitNumber} already exists in this project`);
  }

  const before = unit.status;
  // Booking goes through /book, so these are not accepted here.
  const { client, lead, bookedBy, bookedAt, history, project, ...safe } = req.body;
  Object.assign(unit, safe);

  if (safe.status && safe.status !== before) {
    unit.history.push({ by: req.user._id, from: before, to: safe.status, note: safe.statusNote || 'Status changed' });
  }
  await unit.save();
  res.json({ success: true, data: unit });
});

/**
 * @route PUT /api/units/:id/book
 * Hand a unit to a client. The same endpoint moves it along the ladder —
 * blocked → booked → agreement → registered — because each step is the same
 * record change plus a history line.
 */
export const bookUnit = asyncHandler(async (req, res) => {
  const { client, lead, status = 'booked', tokenAmount, agreementValue, note, bookedAt } = req.body;

  const unit = await Unit.findById(req.params.id);
  if (!unit) throw new ApiError(404, 'Unit not found');

  if (!TAKEN_STATUSES.includes(status)) {
    throw new ApiError(400, `Booking needs one of: ${TAKEN_STATUSES.join(', ')}`);
  }
  if (!client) throw new ApiError(400, 'Choose the client this unit goes to');

  const buyer = await Contact.findById(client).select('_id name');
  if (!buyer) throw new ApiError(404, 'Client not found');

  // Someone else's unit may only be moved by a manager.
  const heldByOther = unit.client && String(unit.client) !== String(client);
  if (heldByOther && !['admin', 'manager'].includes(req.user.role)) {
    throw new ApiError(403, 'This unit is already with another client. Ask a manager to move it.');
  }

  const before = unit.status;
  unit.client = buyer._id;
  unit.lead = lead || unit.lead;
  unit.status = status;
  unit.bookedAt = bookedAt ? new Date(bookedAt) : unit.bookedAt || new Date();
  unit.bookedBy = unit.bookedBy || req.user._id;
  if (tokenAmount != null) unit.tokenAmount = Number(tokenAmount) || 0;
  if (agreementValue != null) unit.agreementValue = Number(agreementValue) || 0;
  unit.history.push({
    by: req.user._id, from: before, to: status, client: buyer._id,
    note: note || `${status === before ? 'Updated' : 'Moved to ' + status} for ${buyer.name}`,
  });

  await unit.save();
  const saved = await unit.populate([
    { path: 'client', select: 'name phone email contactType' },
    { path: 'bookedBy', select: 'name avatar' },
  ]);
  res.json({ success: true, data: saved, message: `${unit.unitNumber} is now ${status} for ${buyer.name}` });
});

/**
 * @route PUT /api/units/:id/release
 * Put a unit back on the market. The pre-save hook clears the buyer, so this
 * only has to set the status and leave a note saying who let it go.
 */
export const releaseUnit = asyncHandler(async (req, res) => {
  const unit = await Unit.findById(req.params.id);
  if (!unit) throw new ApiError(404, 'Unit not found');

  const isOwnBooking = unit.bookedBy && String(unit.bookedBy) === String(req.user._id);
  if (!isOwnBooking && !['admin', 'manager'].includes(req.user.role)) {
    throw new ApiError(403, 'Only the agent who booked this unit, or a manager, can release it');
  }

  const before = unit.status;
  const previousClient = unit.client;
  unit.status = req.body.status && OPEN_STATUSES.includes(req.body.status) ? req.body.status : 'available';
  unit.bookedBy = undefined;
  unit.agreementValue = 0;
  unit.history.push({
    by: req.user._id, from: before, to: unit.status, client: previousClient,
    note: req.body.note || 'Released back to inventory',
  });

  await unit.save();
  res.json({ success: true, data: unit, message: `${unit.unitNumber} is back on the market` });
});

// @route  DELETE /api/units/:id
export const deleteUnit = asyncHandler(async (req, res) => {
  const unit = await Unit.findById(req.params.id);
  if (!unit) throw new ApiError(404, 'Unit not found');

  if (TAKEN_STATUSES.includes(unit.status)) {
    throw new ApiError(400, 'Release this unit from its client before deleting it');
  }
  await unit.deleteOne();
  res.json({ success: true, message: 'Unit deleted' });
});
