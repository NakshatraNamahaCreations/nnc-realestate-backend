import Task from '../models/Task.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d; };

const buildFilter = (req) => {
  const q = req.query;
  // Agents only ever see their own tasks
  const filter = req.user.role === 'agent' ? { assignedTo: req.user._id } : {};

  if (q.status) filter.status = q.status;
  if (q.priority) filter.priority = q.priority;
  if (q.category) filter.category = q.category;
  if (q.assignedTo) filter.assignedTo = q.assignedTo;
  if (q.lead) filter.lead = q.lead;

  if (q.view === 'today') {
    filter.dueDate = { $gte: startOfToday(), $lte: endOfToday() };
    filter.status = { $in: ['open', 'in_progress'] };
  }
  if (q.view === 'overdue') {
    filter.dueDate = { $lt: startOfToday() };
    filter.status = { $in: ['open', 'in_progress'] };
  }
  if (q.view === 'upcoming') {
    filter.dueDate = { $gt: endOfToday() };
    filter.status = { $in: ['open', 'in_progress'] };
  }
  if (q.view === 'pending') {
    filter.status = { $in: ['open', 'in_progress'] };
  }

  return filter;
};

// @route  GET /api/tasks
export const getTasks = asyncHandler(async (req, res) => {
  const filter = buildFilter(req);
  const limit = Math.min(200, Number(req.query.limit) || 100);

  const tasks = await Task.find(filter)
    .populate('lead', 'name phone status')
    .populate('property', 'title')
    .populate('assignedTo', 'name avatar')
    .populate('assignedBy', 'name')
    .sort(req.query.sort || 'dueDate')
    .limit(limit);

  res.json({ success: true, count: tasks.length, data: tasks });
});

// @route  GET /api/tasks/summary — counts for the task page tabs
export const getTaskSummary = asyncHandler(async (req, res) => {
  const base = req.user.role === 'agent' ? { assignedTo: req.user._id } : {};
  const openish = { $in: ['open', 'in_progress'] };

  const [today, overdue, upcoming, completed, total] = await Promise.all([
    Task.countDocuments({ ...base, status: openish, dueDate: { $gte: startOfToday(), $lte: endOfToday() } }),
    Task.countDocuments({ ...base, status: openish, dueDate: { $lt: startOfToday() } }),
    Task.countDocuments({ ...base, status: openish, dueDate: { $gt: endOfToday() } }),
    Task.countDocuments({ ...base, status: 'completed' }),
    Task.countDocuments(base),
  ]);

  res.json({ success: true, data: { today, overdue, upcoming, completed, total } });
});

// @route  POST /api/tasks
export const createTask = asyncHandler(async (req, res) => {
  const { title, dueDate } = req.body;
  if (!title || !dueDate) throw new ApiError(400, 'Task title and due date are required');

  // An agent can only create tasks for themselves
  let assignedTo = req.body.assignedTo || req.user._id;
  if (req.user.role === 'agent') assignedTo = req.user._id;

  const task = await Task.create({
    ...req.body,
    assignedTo,
    assignedBy: req.user._id,
    createdBy: req.user._id,
  });

  const populated = await Task.findById(task._id)
    .populate('assignedTo', 'name')
    .populate('lead', 'name phone');

  res.status(201).json({ success: true, data: populated });
});

// @route  PUT /api/tasks/:id
export const updateTask = asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) throw new ApiError(404, 'Task not found');

  if (req.user.role === 'agent' && String(task.assignedTo) !== String(req.user._id)) {
    throw new ApiError(403, 'You can only update tasks assigned to you');
  }
  // Reassigning is a manager action
  if (req.body.assignedTo && String(req.body.assignedTo) !== String(task.assignedTo) && req.user.role === 'agent') {
    throw new ApiError(403, 'Only a manager or admin can reassign tasks');
  }

  Object.assign(task, req.body);

  if (req.body.status === 'completed' && !task.completedAt) task.completedAt = new Date();
  if (req.body.status && req.body.status !== 'completed') task.completedAt = undefined;

  await task.save();

  const populated = await Task.findById(task._id)
    .populate('assignedTo', 'name')
    .populate('lead', 'name phone');

  res.json({ success: true, data: populated });
});

// @route  DELETE /api/tasks/:id
export const deleteTask = asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) throw new ApiError(404, 'Task not found');

  if (req.user.role === 'agent' && String(task.createdBy) !== String(req.user._id)) {
    throw new ApiError(403, 'You can only delete tasks you created');
  }

  await task.deleteOne();
  res.json({ success: true, message: 'Task deleted' });
});
