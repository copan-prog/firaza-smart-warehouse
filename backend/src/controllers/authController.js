import { env, isAuthConfigured, isSmtpConfigured } from '../config/env.js';
import {
  OTP_LENGTH,
  clearPendingOtp,
  createSessionToken,
  extractBearerToken,
  issuePasswordResetOtp,
  parseResetTokenClaims,
  resetAdminPasswordWithToken,
  revokeSessionToken,
  verifyAdminCredentials,
  verifyPasswordResetOtp,
  verifySessionToken,
} from '../services/authService.js';
import { sendPasswordResetOtpEmail } from '../services/emailService.js';
import { ApiError } from '../utils/errors.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_REGEX = new RegExp(`^\\d{${OTP_LENGTH}}$`);
const PASSWORD_LETTER_REGEX = /[A-Za-z]/;
const PASSWORD_NUMBER_REGEX = /\d/;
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

  const verified = await verifyAdminCredentials(normalizedEmail, rawPassword);
  if (!verified) {
    throw new ApiError('Username atau password Salah.', 401);
  }

  const token = createSessionToken(verified.user, {
    rememberMe,
    passwordVersion: verified.passwordVersion,
  });
  res.json({ user: verified.user, token });
}

export async function postLogout(req, res) {
  const token = extractBearerToken(req);
  if (token) {
    await revokeSessionToken(token);
  }
  res.json({ success: true });
}

export async function getMe(req, res) {
  const token = extractBearerToken(req);
  const verified = await verifySessionToken(token);
  if (!verified) {
    throw new ApiError('Sesi tidak valid atau telah berakhir.', 401);
  }
  res.json({ user: verified.user });
}

export async function postForgotPassword(req, res) {
  if (!isAuthConfigured()) {
    throw new ApiError(
      'Autentikasi belum dikonfigurasi. Isi AUTH_ADMIN_EMAIL dan AUTH_ADMIN_PASSWORD di backend/.env.',
      503,
    );
  }

  if (env.nodeEnv === 'production' && !isSmtpConfigured()) {
    throw new ApiError(
      'Layanan pengirim email (SMTP) belum dikonfigurasi pada server.',
      503,
    );
  }

  const normalizedEmail = String(req.body?.email ?? '').trim().toLowerCase();
  if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
    throw new ApiError('Format email tidak valid.', 400);
  }

  const issued = await issuePasswordResetOtp(normalizedEmail);
  if (!issued.registered) {
    console.info('[auth] Permintaan OTP diabaikan: email tidak cocok dengan akun terdaftar.');
    res.json({
      success: true,
      message: 'Jika email terdaftar, kode OTP telah dikirim.',
    });
    return;
  }

  if (issued.cooldownRemainingSeconds) {
    throw new ApiError(
      `Tunggu ${issued.cooldownRemainingSeconds} detik sebelum mengirim ulang kode OTP.`,
      429,
    );
  }

  try {
    await sendPasswordResetOtpEmail({
      to: normalizedEmail,
      otp: issued.otp,
      recipientName: issued.recipientName,
      expiresInMinutes: issued.expiresInMinutes,
    });
  } catch (error) {
    await clearPendingOtp(normalizedEmail);
    throw error;
  }

  res.json({
    success: true,
    message: 'Jika email terdaftar, kode OTP telah dikirim.',
    expiresInMinutes: issued.expiresInMinutes,
  });
}

export async function postVerifyOtp(req, res) {
  const normalizedEmail = String(req.body?.email ?? '').trim().toLowerCase();
  const normalizedOtp = String(req.body?.otp ?? '').trim();

  if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
    throw new ApiError('Format email tidak valid.', 400);
  }
  if (!OTP_REGEX.test(normalizedOtp)) {
    throw new ApiError('Kolom input kode OTP wajib diinput.', 400);
  }

  const result = await verifyPasswordResetOtp(normalizedEmail, normalizedOtp);
  if (!result.valid) {
    throw new ApiError('Kode OTP tidak ditemukan atau telah kedaluwarsa.', 400);
  }

  res.json({
    success: true,
    email: normalizedEmail,
    resetToken: result.resetToken,
  });
}

export async function postResetPassword(req, res) {
  const normalizedEmail = String(req.body?.email ?? '').trim().toLowerCase();
  const normalizedToken = String(req.body?.resetToken ?? '').trim();
  const rawNewPassword = String(req.body?.newPassword ?? '');

  if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail) || !normalizedToken) {
    throw new ApiError('Sesi reset kata sandi telah kedaluwarsa. Silakan ulangi.', 401);
  }

  if (!parseResetTokenClaims(normalizedEmail, normalizedToken)) {
    throw new ApiError('Sesi reset kata sandi telah kedaluwarsa. Silakan ulangi.', 401);
  }

  if (
    !rawNewPassword ||
    rawNewPassword.length < MIN_PASSWORD_LENGTH ||
    !PASSWORD_LETTER_REGEX.test(rawNewPassword) ||
    !PASSWORD_NUMBER_REGEX.test(rawNewPassword)
  ) {
    throw new ApiError('Password yang dimasukkan tidak memenuhi syarat.', 400);
  }

  const result = await resetAdminPasswordWithToken({
    email: normalizedEmail,
    resetToken: normalizedToken,
    newPassword: rawNewPassword,
  });

  if (result.status === 'invalid_token') {
    throw new ApiError('Sesi reset kata sandi telah kedaluwarsa. Silakan ulangi.', 401);
  }

  if (result.status === 'same_password') {
    throw new ApiError('Kata sandi baru harus berbeda dari kata sandi sebelumnya.', 400);
  }

  res.json({
    success: true,
    message: 'Kata sandi berhasil diperbarui.',
  });
}
