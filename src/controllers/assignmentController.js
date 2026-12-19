import AssignmentRule from '../models/AssignmentRule.js';
import Lead from '../models/Lead.js';
import User from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// @route  GET /api/assignment/settings
export const getSettings = asyncHandler(async (req, res) => {
  const settings = await AssignmentRule.getSettings();
  const populated = await AssignmentRule.findById(settings._id)
    .populate('eligibleAgents', 'name email role')
    .populate('localityMap.agent', 'name');

  res.json({ success: true, data: populated });
});

// @route  PUT /api/assignment/settings   (admin, manager)
export const updateSettings = asyncHandler(async (req, res) => {
  const settings = await AssignmentRule.getSettings();

  const allowed = [
    'autoAssignEnabled', 'strategy', 'eligibleAgents', 'maxActiveLeadsPerAgent',
    'localityMap', 'dailyUpdateRequired', 'dailyUpdateCutoffHour',
  ];
  allowed.forEach((key) => {
    if (req.body[key] !== undefined) settings[key] = req.body[key];
  });

  // Changing the roster invalidates the round-robin cursor
  if (req.body.eligibleAgents !== undefined) settings.lastAssignedIndex = -1;

  settings.updatedBy = req.user._id;
  await settings.save();

  const populated = await AssignmentRule.findById(settings._id)
    .populate('eligibleAgents', 'name email role')
    .populate('localityMap.agent', 'name');

  res.json({ success: true, data: populated, message: 'Assignment rules updated' });
});

/**
 * @route GET /api/assignment/workload
 * @desc  How many leads each agent is carrying, by stage.
 */
export const getWorkload = asyncHandler(async (req, res) => {
  const agents = await User.find({ isActive: true, role: { $in: ['agent', 'manager'] } })
    .select('name email role avatar');

  const counts = await Lead.aggregate([
    { $match: { assignedTo: { $ne: null } } },
    {
      $group: {
        _id: '$assignedTo',
        total: { $sum: 1 },
        active: { $sum: { $cond: [{ $in: ['$status', ['new', 'contacted', 'qualified', 'site_visit', 'negotiation']] }, 1, 0] } },
        hot: { $sum: { $cond: [{ $eq: ['$priority', 'hot'] }, 1, 0] } },
        won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
        lost: { $sum: { $cond: [{ $eq: ['$status', 'lost'] }, 1, 0] } },
      },
    },
  ]);

  const map = Object.fromEntries(counts.map((c) => [String(c._id), c]));

  const rows = agents.map((a) => {
    const c = map[String(a._id)] || { total: 0, active: 0, hot: 0, won: 0, lost: 0 };
    return {
      _id: a._id,
      name: a.name,
      email: a.email,
      role: a.role,
      avatar: a.avatar,
      total: c.total,
      active: c.active,
      hot: c.hot,
      won: c.won,
      lost: c.lost,
      conversionRate: c.total ? Number(((c.won / c.total) * 100).toFixed(1)) : 0,
    };
  });

  const unassigned = await Lead.countDocuments({ assignedTo: null, status: { $nin: ['won', 'lost'] } });

  rows.sort((a, b) => b.active - a.active);
  res.json({ success: true, data: { agents: rows, unassignedLeads: unassigned } });
});
