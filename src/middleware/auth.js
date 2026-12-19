import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';

// Verify JWT and attach the user to req
export const protect = asyncHandler(async (req, res, next) => {
  let token;
  const header = req.headers.authorization;

  if (header && header.startsWith('Bearer ')) {
    token = header.split(' ')[1];
  }
  if (!token) throw new ApiError(401, 'Not authorized — no token provided');

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    throw new ApiError(401, 'Not authorized — token invalid or expired');
  }

  const user = await User.findById(decoded.id);
  if (!user) throw new ApiError(401, 'User belonging to this token no longer exists');
  if (!user.isActive) throw new ApiError(403, 'This account has been deactivated');

  req.user = user;
  next();
});

// Restrict a route to specific roles: authorize('admin', 'manager')
export const authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    throw new ApiError(403, `Role '${req.user.role}' is not allowed to perform this action`);
  }
  next();
};

// Agents only see their own records; managers/admins see everything.
// Call this to build the base filter for list endpoints.
export const scopeToUser = (req) =>
  req.user.role === 'agent' ? { assignedTo: req.user._id } : {};

/**
 * May this user work on this lead?
 *
 * Managers and admins always may. An agent may when the lead is theirs, and
 * also when they entered it themselves and nobody owns it yet — a lead
 * captured in the field stays workable until a manager assigns it. Once it is
 * assigned to someone else, the person who captured it loses write access.
 */
export const canWorkOnLead = (user, lead) => {
  if (user.role !== 'agent') return true;
  if (String(lead.assignedTo) === String(user._id)) return true;
  return !lead.assignedTo && String(lead.createdBy) === String(user._id);
};
