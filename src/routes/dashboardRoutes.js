import express from 'express';
import { getStats, getAgentPerformance } from '../controllers/dashboardController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

router.get('/stats', getStats);
router.get('/agent-performance', authorize('admin', 'manager'), getAgentPerformance);

export default router;
