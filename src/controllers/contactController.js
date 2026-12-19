import Contact from '../models/Contact.js';
import Lead from '../models/Lead.js';
import AssignmentRule from '../models/AssignmentRule.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';

/** Contact.source and Lead.source use different vocabularies. */
const CONTACT_SOURCE_TO_LEAD = {
  website: 'website', walk_in: 'walk_in', referral: 'referral', portal: 'portal_99acres',
  social_media: 'social_media', cold_call: 'cold_call', exhibition: 'exhibition',
  imported: 'other', other: 'other',
};

const buildFilter = (req) => {
  const q = req.query;
  // Agents only see the contacts assigned to them
  const filter = req.user.role === 'agent' ? { assignedTo: req.user._id } : {};

  if (q.contactType) filter.contactType = q.contactType;
  if (q.assignedTo) filter.assignedTo = q.assignedTo;
  if (q.city) filter['address.city'] = new RegExp(q.city, 'i');
  if (q.isFavourite === 'true') filter.isFavourite = true;
  if (q.isActive === 'false') filter.isActive = false;
  else if (q.isActive !== 'all') filter.isActive = true;

  if (q.search) {
    const rx = new RegExp(q.search.trim(), 'i');
    filter.$or = [{ name: rx }, { phone: rx }, { email: rx }, { company: rx }];
  }
  return filter;
};

// @route  GET /api/contacts
export const getContacts = asyncHandler(async (req, res) => {
  const filter = buildFilter(req);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Number(req.query.limit) || 50);

  const [contacts, total] = await Promise.all([
    Contact.find(filter)
      .populate('assignedTo', 'name avatar')
      .populate('linkedLeads', 'name status')
      .populate('linkedProperties', 'title')
      .sort(req.query.sort || '-createdAt')
      .skip((page - 1) * limit)
      .limit(limit),
    Contact.countDocuments(filter),
  ]);

  res.json({ success: true, count: contacts.length, total, page, pages: Math.ceil(total / limit) || 1, data: contacts });
});

// @route  GET /api/contacts/summary — counts per type, for the page tabs
export const getContactSummary = asyncHandler(async (req, res) => {
  const base = req.user.role === 'agent' ? { assignedTo: req.user._id, isActive: true } : { isActive: true };

  const [byType, total, favourites] = await Promise.all([
    Contact.aggregate([{ $match: base }, { $group: { _id: '$contactType', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    Contact.countDocuments(base),
    Contact.countDocuments({ ...base, isFavourite: true }),
  ]);

  res.json({
    success: true,
    data: {
      total,
      favourites,
      byType: byType.map((t) => ({ type: t._id, count: t.count })),
    },
  });
});

// @route  GET /api/contacts/:id
export const getContact = asyncHandler(async (req, res) => {
  const contact = await Contact.findById(req.params.id)
    .populate('assignedTo', 'name email avatar')
    .populate('createdBy', 'name')
    .populate('linkedLeads', 'name phone status priority')
    .populate('linkedProperties', 'title price status');

  if (!contact) throw new ApiError(404, 'Contact not found');
  res.json({ success: true, data: contact });
});

// @route  POST /api/contacts
export const createContact = asyncHandler(async (req, res) => {
  const payload = { ...req.body, createdBy: req.user._id };
  if (!payload.assignedTo) payload.assignedTo = req.user._id;

  let duplicateNote;
  if (payload.phone) {
    const existing = await Contact.findOne({ phone: payload.phone.trim() });
    if (existing) duplicateNote = `A contact with phone ${payload.phone} already exists (${existing.name}).`;
  }

  const contact = await Contact.create(payload);
  res.status(201).json({ success: true, data: contact, duplicateNote });
});

// @route  PUT /api/contacts/:id
export const updateContact = asyncHandler(async (req, res) => {
  const contact = await Contact.findById(req.params.id);
  if (!contact) throw new ApiError(404, 'Contact not found');

  if (req.user.role === 'agent' && String(contact.assignedTo) !== String(req.user._id)) {
    throw new ApiError(403, 'You can only edit contacts assigned to you');
  }

  Object.assign(contact, req.body);
  await contact.save();
  res.json({ success: true, data: contact });
});

// @route  DELETE /api/contacts/:id
export const deleteContact = asyncHandler(async (req, res) => {
  const contact = await Contact.findById(req.params.id);
  if (!contact) throw new ApiError(404, 'Contact not found');
  await contact.deleteOne();
  res.json({ success: true, message: 'Contact deleted' });
});

// @route  POST /api/contacts/:id/convert — spin a lead out of a contact
export const convertToLead = asyncHandler(async (req, res) => {
  const contact = await Contact.findById(req.params.id);
  if (!contact) throw new ApiError(404, 'Contact not found');

  // An explicit owner always wins. Otherwise the contact's own owner carries
  // over — but only while auto-assignment is on. With the master switch off
  // nothing picks an owner for you, so the lead lands unassigned.
  const settings = await AssignmentRule.getSettings();
  const owner = req.body.assignedTo
    || (settings.autoAssignEnabled ? contact.assignedTo : null);

  const lead = await Lead.create({
    name: contact.name,
    phone: contact.phone,
    email: contact.email,
    source: CONTACT_SOURCE_TO_LEAD[contact.source] || 'referral',
    requirement: req.body.requirement || {},
    ...(owner && {
      assignedTo: owner,
      assignedAt: new Date(),
      assignmentMode: 'manual',
      assignmentHistory: [{
        agent: owner,
        assignedBy: req.user._id,
        assignedAt: new Date(),
        mode: 'manual',
        reason: 'Created from contact',
      }],
    }),
    createdBy: req.user._id,
    tags: ['from-contact'],
  });

  contact.linkedLeads.push(lead._id);
  await contact.save();

  res.status(201).json({
    success: true,
    data: lead,
    message: owner
      ? `Lead created from ${contact.name}`
      : `Lead created from ${contact.name} — left unassigned, auto-assignment is off`,
  });
});
