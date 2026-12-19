import Deal from '../models/Deal.js';
import Lead from '../models/Lead.js';
import Property from '../models/Property.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { scopeToUser } from '../middleware/auth.js';

// @route  GET /api/deals
export const getDeals = asyncHandler(async (req, res) => {
  const filter = { ...scopeToUser(req) };
  if (req.query.stage) filter.stage = req.query.stage;

  const deals = await Deal.find(filter)
    .populate('lead', 'name phone')
    .populate('property', 'title address.locality propertyType')
    .populate('assignedTo', 'name')
    .sort(req.query.sort || '-createdAt');

  res.json({ success: true, count: deals.length, data: deals });
});

// @route  POST /api/deals
export const createDeal = asyncHandler(async (req, res) => {
  const { lead, property } = req.body;

  const [leadDoc, propertyDoc] = await Promise.all([Lead.findById(lead), Property.findById(property)]);
  if (!leadDoc) throw new ApiError(404, 'Lead not found');
  if (!propertyDoc) throw new ApiError(404, 'Property not found');

  const deal = await Deal.create({
    ...req.body,
    title: req.body.title || `${leadDoc.name} — ${propertyDoc.title}`,
    dealValue: req.body.dealValue || propertyDoc.price,
    createdBy: req.user._id,
    assignedTo: req.body.assignedTo || req.user._id,
  });

  // A property with an active deal is no longer plainly available
  propertyDoc.status = 'under_offer';
  await propertyDoc.save();

  res.status(201).json({ success: true, data: deal });
});

// @route  PUT /api/deals/:id
export const updateDeal = asyncHandler(async (req, res) => {
  const deal = await Deal.findById(req.params.id);
  if (!deal) throw new ApiError(404, 'Deal not found');

  Object.assign(deal, req.body);

  // Closing a deal cascades to the lead and the property
  if (req.body.stage === 'closed_won') {
    deal.actualCloseDate = deal.actualCloseDate || new Date();
    await Lead.findByIdAndUpdate(deal.lead, { status: 'won' });

    const property = await Property.findById(deal.property);
    if (property) {
      property.status = property.listingType === 'rent' ? 'rented' : 'sold';
      await property.save();
    }
  }

  if (req.body.stage === 'closed_lost') {
    deal.actualCloseDate = deal.actualCloseDate || new Date();
    await Property.findByIdAndUpdate(deal.property, { status: 'available' });
  }

  await deal.save();
  res.json({ success: true, data: deal });
});

// @route  DELETE /api/deals/:id
// @access admin, manager
export const deleteDeal = asyncHandler(async (req, res) => {
  const deal = await Deal.findById(req.params.id);
  if (!deal) throw new ApiError(404, 'Deal not found');

  await deal.deleteOne();
  res.json({ success: true, message: 'Deal deleted' });
});
