import { Router } from 'express';
import {
  getMe,
  postForgotPassword,
  postLogin,
  postLogout,
  postResetPassword,
  postVerifyOtp,
} from '../controllers/authController.js';

const router = Router();

router.post('/login', postLogin);
router.post('/logout', postLogout);
router.get('/me', getMe);
router.post('/forgot-password', postForgotPassword);
router.post('/verify-otp', postVerifyOtp);
router.post('/reset-password', postResetPassword);

export default router;
