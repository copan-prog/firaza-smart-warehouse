import { Router } from 'express';
import {
  createOpname,
  deleteOpname,
  getOpnames,
  updateOpname,
} from '../controllers/opnameController.js';

const router = Router();

router.get('/', getOpnames);
router.post('/', createOpname);
router.put('/:id', updateOpname);
router.delete('/:id', deleteOpname);

export default router;
