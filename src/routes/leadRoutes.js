import express from 'express';
import {
  getLeads, getPipeline, getLead, createLead, updateLead, deleteLead,
  assignLeadManually, autoAssignOne, autoAssignAll, bulkAssign,
  addContactPerson, updateContactPerson, deleteContactPerson,
  getMatchingProperties,
} from '../controllers/leadController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

// Static paths first so they are not swallowed by /:id
router.get('/pipeline', getPipeline);
router.post('/auto-assign-all', authorize('admin', 'manager'), autoAssignAll);
router.post('/bulk-assign', authorize('admin', 'manager'), bulkAssign);

router.route('/')
  .get(getLeads)
  .post(createLead);

// Assignment
router.put('/:id/assign', authorize('admin', 'manager'), assignLeadManually);
router.post('/:id/auto-assign', authorize('admin', 'manager'), autoAssignOne);

// Follow-up contact persons
router.post('/:id/contacts', addContactPerson);
router.put('/:id/contacts/:contactId', updateContactPerson);
router.delete('/:id/contacts/:contactId', deleteContactPerson);

// Property suggestions for this lead
router.get('/:id/matches', getMatchingProperties);

router.route('/:id')
  .get(getLead)
  .put(updateLead)
  .delete(authorize('admin', 'manager'), deleteLead);

export default router;
