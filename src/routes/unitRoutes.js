import express from 'express';
import {
  getUnits, getUnitSummary, getUnitsByClient, getUnit,
  createUnit, bulkCreateUnits, updateUnit, deleteUnit,
  bookUnit, releaseUnit,
} from '../controllers/unitController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

// Everyone on the team can read inventory — an agent cannot sell what they
// cannot see. Changing the stack itself stays with managers; booking does not,
// because booking is the agent's job.
router.get('/summary', getUnitSummary);
router.get('/clients', getUnitsByClient);

router.post('/bulk', authorize('admin', 'manager'), bulkCreateUnits);

router.route('/')
  .get(getUnits)
  .post(authorize('admin', 'manager'), createUnit);

router.put('/:id/book', bookUnit);
router.put('/:id/release', releaseUnit);

router.route('/:id')
  .get(getUnit)
  .put(authorize('admin', 'manager'), updateUnit)
  .delete(authorize('admin', 'manager'), deleteUnit);

export default router;
