import User from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';

// @route  GET /api/users
// @access admin, manager  (agents need the list for assignment dropdowns)
export const getUsers = asyncHandler(async (req, res) => {
  const users = await User.find({ isActive: true }).sort('name');
  res.json({ success: true, count: users.length, data: users });
});

// @route  POST /api/users
// @access admin
export const createUser = asyncHandler(async (req, res) => {
  const { name, email, password, phone, role } = req.body;
  if (!name || !email || !password) throw new ApiError(400, 'Name, email and password are required');

  const exists = await User.findOne({ email: email.toLowerCase() });
  if (exists) throw new ApiError(400, 'An account with this email already exists');

  const user = await User.create({ name, email, password, phone, role: role || 'agent' });
  res.status(201).json({ success: true, data: user });
});

// @route  PUT /api/users/:id
// @access admin
export const updateUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new ApiError(404, 'User not found');

  const { name, phone, role, isActive, password } = req.body;
  if (name) user.name = name;
  if (phone !== undefined) user.phone = phone;
  if (role) user.role = role;
  if (isActive !== undefined) user.isActive = isActive;
  if (password) user.password = password;

  await user.save();
  res.json({ success: true, data: user });
});

// @route  DELETE /api/users/:id  (soft delete)
// @access admin
export const deleteUser = asyncHandler(async (req, res) => {
  if (req.params.id === String(req.user._id)) {
    throw new ApiError(400, 'You cannot deactivate your own account');
  }
  const user = await User.findById(req.params.id);
  if (!user) throw new ApiError(404, 'User not found');

  user.isActive = false;
  await user.save();
  res.json({ success: true, message: 'User deactivated' });
});
