import { Router } from 'express';
import { getMe, postLogin, postLogout } from '../controllers/authController.js';

const router = Router();

router.post('/login', postLogin);
router.post('/logout', postLogout);
router.get('/me', getMe);

export default router;
