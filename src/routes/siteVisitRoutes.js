import express from 'express';
import {
  getSiteVisits, getSiteVisitSummary, getSiteVisit,
  createSiteVisit, updateSiteVisit, deleteSiteVisit,
} from '../controllers/siteVisitController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

router.get('/summary', getSiteVisitSummary);

router.route('/')
  .get(getSiteVisits)
  .post(createSiteVisit);

router.route('/:id')
  .get(getSiteVisit)
  .put(updateSiteVisit)
  .delete(authorize('admin', 'manager'), deleteSiteVisit);

export default router;
