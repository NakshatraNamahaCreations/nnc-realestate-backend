import express from 'express';
import {
  getDailyUpdates, getPendingUpdates, getCompliance,
  createDailyUpdate, updateDailyUpdate, deleteDailyUpdate,
} from '../controllers/dailyUpdateController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

router.get('/pending', getPendingUpdates);
router.get('/compliance', authorize('admin', 'manager'), getCompliance);

router.route('/')
  .get(getDailyUpdates)
  .post(createDailyUpdate);

router.route('/:id')
  .put(updateDailyUpdate)
  .delete(authorize('admin', 'manager'), deleteDailyUpdate);

export default router;
