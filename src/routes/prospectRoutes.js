import express from 'express';
import {
  getProspects, getProspectSummary, getProspect, createProspect,
  updateProspect, logAttempt, deleteProspect, convertProspect, toggleShortlist,
} from '../controllers/prospectController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

router.get('/summary', getProspectSummary);

router.route('/')
  .get(getProspects)
  .post(createProspect);

router.post('/:id/attempt', logAttempt);
router.put('/:id/shortlist', toggleShortlist);
router.post('/:id/convert', convertProspect);

router.route('/:id')
  .get(getProspect)
  .put(updateProspect)
  .delete(authorize('admin', 'manager'), deleteProspect);

export default router;
