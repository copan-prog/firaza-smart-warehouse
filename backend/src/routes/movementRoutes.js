import { Router } from 'express';
import {
  createMovement,
  deleteMovement,
  getChannelSuggestions,
  getMovements,
  updateMovement,
} from '../controllers/movementController.js';

const router = Router();

router.get('/channels', getChannelSuggestions);
router.get('/', getMovements);
router.post('/', createMovement);
router.put('/:id', updateMovement);
router.delete('/:id', deleteMovement);

export default router;
