import { Router } from 'express';
import { checkDatabaseHealth } from '../config/db.js';
import { checkAiServiceHealth } from '../services/aiPredictionService.js';
import { getEmailServiceStatus } from '../services/emailService.js';
import aiRoutes from './aiRoutes.js';
import authRoutes from './authRoutes.js';
import dashboardRoutes from './dashboardRoutes.js';
import itemRoutes from './itemRoutes.js';
import movementRoutes from './movementRoutes.js';
import opnameRoutes from './opnameRoutes.js';

const router = Router();

router.get('/health', async (_req, res) => {
  const [db, aiService] = await Promise.all([
    checkDatabaseHealth(),
    checkAiServiceHealth(),
  ]);
  res.json({
    status: 'ok',
    database: db.status,
    ...(db.database ? { databaseName: db.database } : {}),
    ...(db.error ? { databaseError: db.error } : {}),
    aiService,
    emailService: getEmailServiceStatus(),
    timestamp: new Date().toISOString(),
  });
});


router.use('/auth', authRoutes);
router.use('/ai', aiRoutes);

router.use('/dashboard', dashboardRoutes);
router.use('/items', itemRoutes);
router.use('/movements', movementRoutes);
router.use('/opnames', opnameRoutes);

export default router;
