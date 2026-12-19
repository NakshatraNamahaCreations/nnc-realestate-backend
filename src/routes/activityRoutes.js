import express from 'express';
import {
  getActivities, createActivity, updateActivity, deleteActivity,
} from '../controllers/activityController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

router.route('/')
  .get(getActivities)
  .post(createActivity);

router.route('/:id')
  .put(updateActivity)
  .delete(deleteActivity);

export default router;
