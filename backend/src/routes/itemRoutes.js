import { Router } from 'express';
import {
  createItem,
  deleteItem,
  getItemPriorityReason,
  getItems,
  getPackagingMappings,
  savePackagingMappings,
  updateItem,
} from '../controllers/itemController.js';

const router = Router();

router.get('/', getItems);
router.post('/', createItem);
router.put('/:id', updateItem);
router.delete('/:id', deleteItem);

router.get('/:id/packaging', getPackagingMappings);
router.put('/:id/packaging', savePackagingMappings);
router.get('/:id/priority-reason', getItemPriorityReason);

export default router;
