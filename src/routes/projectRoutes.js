import express from 'express';
import {
  getProjects, getProjectSummary, getProject,
  createProject, updateProject, deleteProject, assignProjectManager,
} from '../controllers/projectController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

router.get('/summary', getProjectSummary);

router.route('/')
  .get(getProjects)
  .post(authorize('admin', 'manager'), createProject);

router.put('/:id/manager', authorize('admin', 'manager'), assignProjectManager);

router.route('/:id')
  .get(getProject)
  .put(authorize('admin', 'manager'), updateProject)
  .delete(authorize('admin', 'manager'), deleteProject);

export default router;
