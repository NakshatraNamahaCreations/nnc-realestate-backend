import express from 'express';
import { getSettings, updateSettings, getWorkload } from '../controllers/assignmentController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

router.get('/workload', getWorkload);

router.route('/settings')
  .get(getSettings)
  .put(authorize('admin', 'manager'), updateSettings);

export default router;
