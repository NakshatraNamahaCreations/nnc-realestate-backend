import express from 'express';
import {
  getMessages, getMessageSummary, getMessage, createMessage,
  updateMessage, replyToMessage, deleteMessage,
  getTemplates, createTemplate, updateTemplate, deleteTemplate,
} from '../controllers/messageController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

// Static paths first, or '/templates' would be read as an id
router.get('/summary', getMessageSummary);

router.route('/templates')
  .get(getTemplates)
  .post(authorize('admin', 'manager'), createTemplate);

router.route('/templates/:id')
  .put(authorize('admin', 'manager'), updateTemplate)
  .delete(authorize('admin', 'manager'), deleteTemplate);

router.route('/')
  .get(getMessages)
  .post(createMessage);

router.post('/:id/reply', replyToMessage);

router.route('/:id')
  .get(getMessage)
  .put(updateMessage)
  .delete(deleteMessage);

export default router;
