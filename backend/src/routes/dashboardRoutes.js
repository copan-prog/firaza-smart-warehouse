import { Router } from 'express';
import {
  getDashboardOverview,
  getDashboardStockReport,
} from '../controllers/dashboardController.js';

const router = Router();

router.get('/overview', getDashboardOverview);
router.get('/stock-report', getDashboardStockReport);

export default router;
