import { Router } from 'express';
import {
  getMe,
  postForgotPassword,
  postLogin,
  postLogout,
  postResetPassword,
  postVerifyOtp,
} from '../controllers/authController.js';
import { ApiError } from '../utils/errors.js';

const AUTH_RATE_WINDOW_MS = 60 * 1000;
const AUTH_RATE_MAX_REQUESTS = 30;
const MAX_TRACKED_KEYS = 500;

function createAuthRateLimiter({ windowMs = AUTH_RATE_WINDOW_MS, maxRequests = AUTH_RATE_MAX_REQUESTS } = {}) {
  const buckets = new Map();

  return (req, _res, next) => {
    const now = Date.now();
    const forwardedFor = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    const clientKey = `${forwardedFor || req.ip || 'unknown'}:${req.path}`;

    if (buckets.size >= MAX_TRACKED_KEYS) {
      for (const [key, entry] of buckets.entries()) {
        if (entry.resetAt <= now) {
          buckets.delete(key);
        }
      }
    }

    const existing = buckets.get(clientKey);
    if (!existing || existing.resetAt <= now) {
      buckets.set(clientKey, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > maxRequests) {
      next(new ApiError('Terlalu banyak percobaan. Silakan coba lagi dalam beberapa saat.', 429));
      return;
    }

    next();
  };
}

const authRateLimiter = createAuthRateLimiter();

const router = Router();

router.post('/login', authRateLimiter, postLogin);
router.post('/logout', postLogout);
router.get('/me', getMe);
router.post('/forgot-password', authRateLimiter, postForgotPassword);
router.post('/verify-otp', authRateLimiter, postVerifyOtp);
router.post('/reset-password', authRateLimiter, postResetPassword);

export default router;
