import { Router } from 'express';
import {
  getAiStatus,
  postAiChat,
  postRefreshAiPredictions,
} from '../controllers/aiController.js';

const router = Router();

router.get('/status', getAiStatus);
router.post('/chat', postAiChat);
router.post('/predict/refresh', postRefreshAiPredictions);

export default router;
