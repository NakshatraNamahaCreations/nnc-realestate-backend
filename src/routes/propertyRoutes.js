import express from 'express';
import {
  getProperties, getProperty, getPropertySummary, getPropertyWorkload,
  createProperty, updateProperty, deleteProperty, getMatchingLeads, assignProperty,
} from '../controllers/propertyController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

router.route('/')
  .get(getProperties)
  .post(createProperty);

// Static paths first, or '/summary' would be read as an id
router.get('/summary', getPropertySummary);
router.get('/workload', getPropertyWorkload);

router.get('/:id/matches', getMatchingLeads);
router.put('/:id/assign', authorize('admin', 'manager'), assignProperty);

router.route('/:id')
  .get(getProperty)
  .put(updateProperty)
  .delete(authorize('admin', 'manager'), deleteProperty);

export default router;
