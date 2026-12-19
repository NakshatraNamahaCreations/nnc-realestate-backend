import Lead from '../models/Lead.js';
import Property from '../models/Property.js';
import Deal from '../models/Deal.js';
import Activity from '../models/Activity.js';
import Task from '../models/Task.js';
import DailyUpdate from '../models/DailyUpdate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { scopeToUser } from '../middleware/auth.js';

// @route  GET /api/dashboard/stats
// @desc   Headline numbers + chart data for the dashboard
const ACTIVE_STATUSES = ['new', 'contacted', 'qualified', 'site_visit', 'negotiation'];

export const getStats = asyncHandler(async (req, res) => {
  const scope = scopeToUser(req);
  const agentScope = req.user.role === 'agent' ? { assignedTo: req.user._id } : {};

  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);

  const [
    totalLeads,
    newLeadsThisMonth,
    activeLeads,
    wonLeads,
    totalProperties,
    availableProperties,
    leadsByStatus,
    leadsBySource,
    propertiesByType,
    dealStats,
    monthlyTrend,
    overdueFollowUps,
    todayActivities,
    unassignedLeads,
    tasksToday,
    tasksOverdue,
    activeAssignedLeads,
    updatesPostedToday,
  ] = await Promise.all([
    Lead.countDocuments(scope),
    Lead.countDocuments({ ...scope, createdAt: { $gte: startOfMonth } }),
    Lead.countDocuments({ ...scope, status: { $nin: ['won', 'lost'] } }),
    Lead.countDocuments({ ...scope, status: 'won' }),

    Property.countDocuments({}),
    Property.countDocuments({ status: 'available' }),

    Lead.aggregate([
      { $match: scope },
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),

    Lead.aggregate([
      { $match: scope },
      { $group: { _id: '$source', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 8 },
    ]),

    Property.aggregate([
      { $group: { _id: '$propertyType', count: { $sum: 1 }, avgPrice: { $avg: '$price' } } },
      { $sort: { count: -1 } },
    ]),

    Deal.aggregate([
      { $match: scope },
      {
        $group: {
          _id: null,
          totalDeals: { $sum: 1 },
          wonDeals: { $sum: { $cond: [{ $eq: ['$stage', 'closed_won'] }, 1, 0] } },
          pipelineValue: {
            $sum: { $cond: [{ $in: ['$stage', ['proposal', 'negotiation', 'agreement', 'registration']] }, '$dealValue', 0] },
          },
          closedValue: { $sum: { $cond: [{ $eq: ['$stage', 'closed_won'] }, '$dealValue', 0] } },
          commissionEarned: { $sum: { $cond: [{ $eq: ['$stage', 'closed_won'] }, '$commissionAmount', 0] } },
        },
      },
    ]),

    // Leads created per month over the last 6 months
    Lead.aggregate([
      {
        $match: {
          ...scope,
          createdAt: { $gte: new Date(now.getFullYear(), now.getMonth() - 5, 1) },
        },
      },
      {
        $group: {
          _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
          leads: { $sum: 1 },
          won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
    ]),

    Lead.countDocuments({
      ...scope,
      nextFollowUp: { $lt: startOfDay },
      status: { $nin: ['won', 'lost'] },
    }),

    Activity.countDocuments({
      ...scope,
      scheduledAt: { $lte: endOfToday },
      status: 'pending',
    }),

    Lead.countDocuments({ assignedTo: null, status: { $nin: ['won', 'lost'] } }),

    Task.countDocuments({
      ...agentScope,
      status: { $in: ['open', 'in_progress'] },
      dueDate: { $gte: startOfDay, $lte: endOfToday },
    }),

    Task.countDocuments({
      ...agentScope,
      status: { $in: ['open', 'in_progress'] },
      dueDate: { $lt: startOfDay },
    }),

    Lead.countDocuments({ ...scope, status: { $in: ACTIVE_STATUSES }, assignedTo: { $ne: null } }),

    DailyUpdate.countDocuments({
      ...(req.user.role === 'agent' ? { agent: req.user._id } : {}),
      date: startOfDay,
    }),
  ]);

  // Drop the aggregation's `_id: null` so it does not leak into the response
  const { _id: _ignored, ...deals } = dealStats[0] || {
    totalDeals: 0, wonDeals: 0, pipelineValue: 0, closedValue: 0, commissionEarned: 0,
  };

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  res.json({
    success: true,
    data: {
      cards: {
        totalLeads,
        newLeadsThisMonth,
        activeLeads,
        wonLeads,
        conversionRate: totalLeads ? Number(((wonLeads / totalLeads) * 100).toFixed(1)) : 0,
        totalProperties,
        availableProperties,
        overdueFollowUps,
        todayActivities,
        unassignedLeads,
        tasksToday,
        tasksOverdue,
        activeAssignedLeads,
        updatesPostedToday,
        updatesPendingToday: Math.max(0, activeAssignedLeads - updatesPostedToday),
        updateCompliance: activeAssignedLeads
          ? Number(((updatesPostedToday / activeAssignedLeads) * 100).toFixed(1))
          : 100,
        ...deals,
      },
      charts: {
        leadsByStatus: leadsByStatus.map((d) => ({ name: d._id, value: d.count })),
        leadsBySource: leadsBySource.map((d) => ({ name: d._id, value: d.count })),
        propertiesByType: propertiesByType.map((d) => ({
          name: d._id,
          value: d.count,
          avgPrice: Math.round(d.avgPrice || 0),
        })),
        monthlyTrend: monthlyTrend.map((d) => ({
          name: `${monthNames[d._id.month - 1]} ${String(d._id.year).slice(2)}`,
          leads: d.leads,
          won: d.won,
        })),
      },
    },
  });
});

// @route  GET /api/dashboard/agent-performance
// @access admin, manager
export const getAgentPerformance = asyncHandler(async (req, res) => {
  const performance = await Lead.aggregate([
    { $match: { assignedTo: { $ne: null } } },
    {
      $group: {
        _id: '$assignedTo',
        totalLeads: { $sum: 1 },
        won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
        lost: { $sum: { $cond: [{ $eq: ['$status', 'lost'] }, 1, 0] } },
        active: { $sum: { $cond: [{ $in: ['$status', ['new', 'contacted', 'qualified', 'site_visit', 'negotiation']] }, 1, 0] } },
      },
    },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'agent' } },
    { $unwind: '$agent' },
    {
      $project: {
        name: '$agent.name',
        role: '$agent.role',
        totalLeads: 1,
        won: 1,
        lost: 1,
        active: 1,
        conversionRate: {
          $cond: [{ $gt: ['$totalLeads', 0] }, { $round: [{ $multiply: [{ $divide: ['$won', '$totalLeads'] }, 100] }, 1] }, 0],
        },
      },
    },
    { $sort: { won: -1, totalLeads: -1 } },
  ]);

  res.json({ success: true, count: performance.length, data: performance });
});
