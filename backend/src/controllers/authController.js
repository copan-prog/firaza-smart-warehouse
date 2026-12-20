import { isAuthConfigured } from '../config/env.js';
import {
  createSessionToken,
  extractBearerToken,
  revokeSessionToken,
  verifyAdminCredentials,
  verifySessionToken,
} from '../services/authService.js';
import { ApiError } from '../utils/errors.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

export async function postLogin(req, res) {
  if (!isAuthConfigured()) {
    throw new ApiError(
      'Autentikasi belum dikonfigurasi. Isi AUTH_ADMIN_EMAIL dan AUTH_ADMIN_PASSWORD di backend/.env.',
      503,
    );
  }

  const normalizedEmail = String(req.body?.email ?? '').trim().toLowerCase();
  const rawPassword = String(req.body?.password ?? '');
  const rememberMe = Boolean(req.body?.rememberMe);

  if (!normalizedEmail) {
    throw new ApiError('Email wajib diisi.', 400);
  }
  if (!EMAIL_REGEX.test(normalizedEmail)) {
    throw new ApiError('Format email tidak valid.', 400);
  }
  if (!rawPassword) {
    throw new ApiError('Kata sandi wajib diisi.', 400);
  }
  if (rawPassword.length < MIN_PASSWORD_LENGTH) {
    throw new ApiError(`Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`, 400);
  }

  const user = verifyAdminCredentials(normalizedEmail, rawPassword);
  if (!user) {
    throw new ApiError('Username atau password Salah.', 401);
  }

  const token = createSessionToken(user, { rememberMe });
  res.json({ user, token });
}

export async function postLogout(req, res) {
  const token = extractBearerToken(req);
  if (token) {
    revokeSessionToken(token);
  }
  res.json({ success: true });
}

export async function getMe(req, res) {
  const token = extractBearerToken(req);
  const verified = verifySessionToken(token);
  if (!verified) {
    throw new ApiError('Sesi tidak valid atau telah berakhir.', 401);
  }
  res.json({ user: verified.user });
}
