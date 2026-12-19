import Message from '../models/Message.js';
import MessageTemplate from '../models/MessageTemplate.js';
import Lead from '../models/Lead.js';
import Contact from '../models/Contact.js';
import Activity from '../models/Activity.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';

/** Everyone sees what they wrote or were sent; managers/admins see the lot. */
const visibilityFilter = (req) => {
  if (req.user.role !== 'agent') return {};
  return {
    $or: [
      { createdBy: req.user._id },
      { participants: req.user._id },
      { 'to.user': req.user._id },
    ],
  };
};

const buildFilter = (req) => {
  const q = req.query;
  const filter = { ...visibilityFilter(req) };

  filter.channel = q.channel || 'email';            // Mailbox is the default view
  if (q.channel === 'all') delete filter.channel;

  if (q.folder) filter.folder = q.folder;
  if (q.direction) filter.direction = q.direction;
  if (q.lead) filter.lead = q.lead;
  if (q.contact) filter.contact = q.contact;
  if (q.isStarred === 'true') filter.isStarred = true;
  if (q.isRead === 'false') filter.isRead = false;

  if (q.search) {
    const rx = new RegExp(q.search.trim(), 'i');
    const text = [{ subject: rx }, { body: rx }, { 'to.name': rx }, { 'to.email': rx }, { 'from.name': rx }];
    // Keep the visibility clause intact while adding the search clause
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, { $or: text }];
      delete filter.$or;
    } else {
      filter.$or = text;
    }
  }
  return filter;
};

// @route  GET /api/messages
export const getMessages = asyncHandler(async (req, res) => {
  const filter = buildFilter(req);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Number(req.query.limit) || 50);

  const [messages, total] = await Promise.all([
    Message.find(filter)
      .populate('lead', 'name phone status')
      .populate('contact', 'name phone')
      .populate('createdBy', 'name avatar')
      .populate('from.user', 'name avatar')
      .sort(req.query.sort || '-createdAt')
      .skip((page - 1) * limit)
      .limit(limit),
    Message.countDocuments(filter),
  ]);

  res.json({ success: true, count: messages.length, total, page, pages: Math.ceil(total / limit) || 1, data: messages });
});

// @route  GET /api/messages/summary — folder counts for the mailbox rail
export const getMessageSummary = asyncHandler(async (req, res) => {
  const channel = req.query.channel || 'email';
  const base = { ...visibilityFilter(req), ...(channel === 'all' ? {} : { channel }) };

  const [inbox, sent, draft, archive, unread, starred] = await Promise.all([
    Message.countDocuments({ ...base, folder: 'inbox' }),
    Message.countDocuments({ ...base, folder: 'sent' }),
    Message.countDocuments({ ...base, folder: 'draft' }),
    Message.countDocuments({ ...base, folder: 'archive' }),
    Message.countDocuments({ ...base, folder: 'inbox', isRead: false }),
    Message.countDocuments({ ...base, isStarred: true }),
  ]);

  res.json({ success: true, data: { inbox, sent, draft, archive, unread, starred } });
});

// @route  GET /api/messages/:id — the message plus the rest of its thread
export const getMessage = asyncHandler(async (req, res) => {
  const message = await Message.findById(req.params.id)
    .populate('lead', 'name phone email status')
    .populate('contact', 'name phone email')
    .populate('createdBy', 'name avatar')
    .populate('from.user', 'name avatar');

  if (!message) throw new ApiError(404, 'Message not found');

  const thread = await Message.find({ thread: message.thread, _id: { $ne: message._id } })
    .populate('createdBy', 'name avatar')
    .sort('createdAt');

  // Opening it in the inbox marks it read
  if (!message.isRead && message.folder === 'inbox') {
    message.isRead = true;
    if (!message.readBy.some((u) => String(u) === String(req.user._id))) {
      message.readBy.push(req.user._id);
    }
    await message.save();
  }

  res.json({ success: true, data: message, thread });
});

/** Resolve the recipient list from an explicit `to`, or from a linked lead/contact. */
const resolveRecipients = async (body) => {
  if (Array.isArray(body.to) && body.to.length) return body.to;

  if (body.lead) {
    const lead = await Lead.findById(body.lead).select('name email phone');
    if (lead) return [{ name: lead.name, email: lead.email, phone: lead.phone }];
  }
  if (body.contact) {
    const contact = await Contact.findById(body.contact).select('name email phone');
    if (contact) return [{ name: contact.name, email: contact.email, phone: contact.phone }];
  }
  return [];
};

// @route  POST /api/messages
export const createMessage = asyncHandler(async (req, res) => {
  const to = await resolveRecipients(req.body);
  const folder = req.body.folder || (req.body.send === false ? 'draft' : 'sent');

  const message = await Message.create({
    ...req.body,
    to,
    folder,
    direction: req.body.direction || 'outbound',
    from: req.body.from || { user: req.user._id, name: req.user.name, email: req.user.email },
    participants: [req.user._id, ...(req.body.participants || [])],
    createdBy: req.user._id,
    // Nothing is transmitted yet — the record is the deliverable
    deliveryStatus: 'logged',
    deliveryNote: folder === 'sent'
      ? 'Recorded in the CRM. Connect an email/WhatsApp provider to transmit.'
      : undefined,
  });

  // An outbound message to a lead is a real touch — mirror it onto the timeline
  if (message.lead && folder === 'sent') {
    const typeMap = { email: 'email', whatsapp: 'whatsapp', sms: 'whatsapp', internal: 'note' };
    await Activity.create({
      type: typeMap[message.channel] || 'note',
      subject: message.subject || `${message.channel} sent`,
      notes: message.body,
      lead: message.lead,
      completedAt: new Date(),
      status: 'completed',
      assignedTo: req.user._id,
      createdBy: req.user._id,
    });
    await Lead.findByIdAndUpdate(message.lead, { lastContactedAt: new Date() });
  }

  if (req.body.templateId) {
    await MessageTemplate.findByIdAndUpdate(req.body.templateId, { $inc: { usageCount: 1 } });
  }

  await message.populate([
    { path: 'lead', select: 'name phone status' },
    { path: 'createdBy', select: 'name avatar' },
  ]);

  res.status(201).json({ success: true, data: message });
});

// @route  PUT /api/messages/:id — edit a draft, or flip read/star/folder
export const updateMessage = asyncHandler(async (req, res) => {
  const message = await Message.findById(req.params.id);
  if (!message) throw new ApiError(404, 'Message not found');

  const allowed = ['subject', 'body', 'to', 'cc', 'folder', 'isRead', 'isStarred', 'labels', 'lead', 'contact'];
  allowed.forEach((k) => {
    if (req.body[k] !== undefined) message[k] = req.body[k];
  });

  if (req.body.folder === 'sent' && !message.sentAt) message.sentAt = new Date();

  await message.save();
  res.json({ success: true, data: message });
});

// @route  POST /api/messages/:id/reply
export const replyToMessage = asyncHandler(async (req, res) => {
  const original = await Message.findById(req.params.id);
  if (!original) throw new ApiError(404, 'Message not found');

  const reply = await Message.create({
    channel: original.channel,
    direction: 'outbound',
    folder: req.body.send === false ? 'draft' : 'sent',
    subject: req.body.subject || (original.subject?.startsWith('Re:') ? original.subject : `Re: ${original.subject || ''}`.trim()),
    body: req.body.body,
    from: { user: req.user._id, name: req.user.name, email: req.user.email },
    to: original.direction === 'inbound' ? [original.from] : original.to,
    thread: original.thread || original._id,
    replyTo: original._id,
    lead: original.lead,
    contact: original.contact,
    participants: [...new Set([req.user._id, ...(original.participants || [])].map(String))],
    createdBy: req.user._id,
    deliveryStatus: 'logged',
  });

  res.status(201).json({ success: true, data: reply });
});

// @route  DELETE /api/messages/:id — trash first, then permanent
export const deleteMessage = asyncHandler(async (req, res) => {
  const message = await Message.findById(req.params.id);
  if (!message) throw new ApiError(404, 'Message not found');

  if (message.folder !== 'trash' && req.query.permanent !== 'true') {
    message.folder = 'trash';
    await message.save();
    return res.json({ success: true, message: 'Moved to trash', data: message });
  }

  await message.deleteOne();
  res.json({ success: true, message: 'Message deleted' });
});

/* ------------------------------ templates ------------------------------ */

// @route  GET /api/messages/templates
export const getTemplates = asyncHandler(async (req, res) => {
  const filter = { isActive: true };
  if (req.query.channel) filter.channel = req.query.channel;
  if (req.query.category) filter.category = req.query.category;

  const templates = await MessageTemplate.find(filter).sort('name');
  res.json({ success: true, count: templates.length, data: templates });
});

// @route  POST /api/messages/templates
export const createTemplate = asyncHandler(async (req, res) => {
  const template = await MessageTemplate.create({ ...req.body, createdBy: req.user._id });
  res.status(201).json({ success: true, data: template });
});

// @route  PUT /api/messages/templates/:id
export const updateTemplate = asyncHandler(async (req, res) => {
  const template = await MessageTemplate.findById(req.params.id);
  if (!template) throw new ApiError(404, 'Template not found');
  Object.assign(template, req.body);
  await template.save();
  res.json({ success: true, data: template });
});

// @route  DELETE /api/messages/templates/:id
export const deleteTemplate = asyncHandler(async (req, res) => {
  const template = await MessageTemplate.findById(req.params.id);
  if (!template) throw new ApiError(404, 'Template not found');
  await template.deleteOne();
  res.json({ success: true, message: 'Template deleted' });
});
