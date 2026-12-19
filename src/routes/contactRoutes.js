import express from 'express';
import {
  getContacts, getContactSummary, getContact,
  createContact, updateContact, deleteContact, convertToLead,
} from '../controllers/contactController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

router.get('/summary', getContactSummary);

router.route('/')
  .get(getContacts)
  .post(createContact);

router.post('/:id/convert', convertToLead);

router.route('/:id')
  .get(getContact)
  .put(updateContact)
  .delete(authorize('admin', 'manager'), deleteContact);

export default router;
