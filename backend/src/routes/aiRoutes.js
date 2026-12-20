import { Router } from 'express';
import {
  getAiStatus,
  postRefreshAiPredictions,
} from '../controllers/aiController.js';

const router = Router();

router.get('/status', getAiStatus);
router.post('/predict/refresh', postRefreshAiPredictions);

export default router;
