import { ApiError, apiRequest, setAuthTokenProvider } from './apiClient';

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
const MOCK_DELAY_MS = 220;
const AUTH_STORAGE_KEY = 'firaza_auth_session';
const PASSWORD_RESET_STORAGE_KEY = 'firaza_password_reset_flow';
const MIN_PASSWORD_LENGTH = 8;
const OTP_EXPIRY_MS = 5 * 60 * 1000;
const MOCK_VALID_OTP = '123456';
const MOCK_RESET_TOKEN = 'mock-reset-token';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_DIGIT_REGEX = /^\d+$/;
const PASSWORD_LETTER_REGEX = /[A-Za-z]/;
const PASSWORD_NUMBER_REGEX = /\d/;
const AUTH_FLOW_PATHS = ['/login', '/forgot-password', '/verify-otp', '/reset-password'];
export const OTP_LENGTH = 6;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const DEFAULT_REDIRECT_PATH = '/dashboard';

function delay(ms = MOCK_DELAY_MS) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function hasControlCharacters(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

// Restrict post-login redirects to internal workspace paths to prevent open redirect attacks
export function getSafeRedirectPath(candidatePath, fallback = DEFAULT_REDIRECT_PATH) {
  if (typeof candidatePath !== 'string' || !candidatePath) {
    return fallback;
  }

  if (
    !candidatePath.startsWith('/') ||
    candidatePath.startsWith('//') ||
    candidatePath.includes('\\') ||
    hasControlCharacters(candidatePath)
  ) {
    return fallback;
  }

  if (
    AUTH_FLOW_PATHS.some(
      (authPath) => candidatePath === authPath || candidatePath.startsWith(`${authPath}/`),
    )
  ) {
    return fallback;
  }

  return candidatePath;
}

function deriveDisplayName(email) {
  const localPart = email.split('@')[0] || 'Pengguna';
  return localPart
    .split(/[._-]+/)
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ');
}

function saveSession(session, rememberMe) {
  const serialized = JSON.stringify({
    user: session.user,
    token: session.token ?? null,
    mode: session.mode,
  });

  if (rememberMe) {
    window.localStorage.setItem(AUTH_STORAGE_KEY, serialized);
    window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
  } else {
    window.sessionStorage.setItem(AUTH_STORAGE_KEY, serialized);
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  }
}

export function clearStoredSession() {
  window.localStorage.removeItem(AUTH_STORAGE_KEY);
  window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
}

export function getStoredSession() {
  const raw =
    window.localStorage.getItem(AUTH_STORAGE_KEY) ??
    window.sessionStorage.getItem(AUTH_STORAGE_KEY);

  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.user?.email) {
      clearStoredSession();
      return null;
    }
    return {
      user: parsed.user,
      token: parsed.token ?? null,
      mode: parsed.mode === 'api' ? 'api' : 'mock',
    };
  } catch {
    clearStoredSession();
    return null;
  }
}

export function getAccessToken() {
  const session = getStoredSession();
  return session?.mode === 'api' && session?.token ? session.token : null;
}

setAuthTokenProvider(getAccessToken);

export async function login({ email, password, rememberMe = false }) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const rawPassword = String(password ?? '');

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
    throw new ApiError(
      `Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`,
      400,
    );
  }

  if (!USE_MOCK) {
    try {
      const payload = await apiRequest('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: normalizedEmail,
          password: rawPassword,
          rememberMe: Boolean(rememberMe),
        }),
      });

      const data = payload?.data ?? payload ?? {};
      const user = data.user ?? { email: normalizedEmail };
      const session = {
        user,
        token: data.token ?? null,
        mode: 'api',
      };
      saveSession(session, rememberMe);
      return session;
    } catch (error) {
      if (error?.status === 401) {
        throw new ApiError('Username atau password Salah.', 401);
      }
      throw error;
    }
  }

  await delay();
  const session = {
    user: {
      id: 1,
      name: deriveDisplayName(normalizedEmail),
      email: normalizedEmail,
    },
    token: null,
    mode: 'mock',
  };
  saveSession(session, rememberMe);
  return session;
}

export async function logout() {
  if (!USE_MOCK) {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session even if the server request fails or has already expired
    }
  }
  clearStoredSession();
}

export async function verifySession() {
  const stored = getStoredSession();
  if (!stored) {
    return null;
  }

  if (USE_MOCK || stored.mode === 'mock') {
    return stored;
  }

  try {
    const payload = await apiRequest('/auth/me');
    const data = payload?.data ?? payload ?? {};
    const user = data.user ?? stored.user;
    const isRemembered = Boolean(window.localStorage.getItem(AUTH_STORAGE_KEY));
    const refreshed = {
      user,
      token: stored.token,
      mode: 'api',
    };
    saveSession(refreshed, isRemembered);
    return refreshed;
  } catch (error) {
    if (error?.status === 401 || error?.status === 403) {
      clearStoredSession();
      return null;
    }
    return stored;
  }
}

function savePendingPasswordReset(record) {
  window.sessionStorage.setItem(PASSWORD_RESET_STORAGE_KEY, JSON.stringify(record));
}

export function clearPendingPasswordReset() {
  window.sessionStorage.removeItem(PASSWORD_RESET_STORAGE_KEY);
}

export function getPendingPasswordReset() {
  const raw = window.sessionStorage.getItem(PASSWORD_RESET_STORAGE_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.email !== 'string') {
      clearPendingPasswordReset();
      return null;
    }
    return {
      email: parsed.email,
      requestedAt: typeof parsed.requestedAt === 'number' ? parsed.requestedAt : 0,
      resetToken: typeof parsed.resetToken === 'string' ? parsed.resetToken : null,
    };
  } catch {
    clearPendingPasswordReset();
    return null;
  }
}

export async function requestPasswordResetOtp({ email }) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();

  if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
    throw new ApiError('Format email tidak valid.', 400);
  }

  if (!USE_MOCK) {
    await apiRequest('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: normalizedEmail }),
    });
  } else {
    await delay();
  }

  // Persist only in sessionStorage so refresh retains context without leaking across browser sessions
  savePendingPasswordReset({
    email: normalizedEmail,
    requestedAt: Date.now(),
    resetToken: null,
  });

  return { email: normalizedEmail };
}

export async function verifyPasswordResetOtp({ email, otp }) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const normalizedOtp = String(otp ?? '').trim();

  if (
    !normalizedOtp ||
    normalizedOtp.length < OTP_LENGTH ||
    !OTP_DIGIT_REGEX.test(normalizedOtp)
  ) {
    throw new ApiError('Kolom input kode OTP wajib diinput.', 400);
  }

  if (!USE_MOCK) {
    try {
      const payload = await apiRequest('/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({
          email: normalizedEmail,
          otp: normalizedOtp,
        }),
      });
      const data = payload?.data ?? payload ?? {};
      const resetToken = data.resetToken ?? data.token ?? null;
      const pending = getPendingPasswordReset();
      savePendingPasswordReset({
        email: normalizedEmail,
        requestedAt: pending?.requestedAt ?? Date.now(),
        resetToken,
      });
      return { email: normalizedEmail, resetToken };
    } catch (error) {
      if ([400, 401, 404, 410].includes(error?.status)) {
        throw new ApiError('Kode OTP tidak ditemukan atau telah kedaluwarsa.', error.status);
      }
      throw error;
    }
  }

  await delay();
  const pending = getPendingPasswordReset();
  const isExpired =
    !pending ||
    pending.email !== normalizedEmail ||
    Date.now() - pending.requestedAt > OTP_EXPIRY_MS;

  if (isExpired || normalizedOtp !== MOCK_VALID_OTP) {
    throw new ApiError('Kode OTP tidak ditemukan atau telah kedaluwarsa.', 400);
  }

  savePendingPasswordReset({
    email: normalizedEmail,
    requestedAt: pending.requestedAt,
    resetToken: MOCK_RESET_TOKEN,
  });

  return { email: normalizedEmail, resetToken: MOCK_RESET_TOKEN };
}

export async function resetPassword({ email, resetToken, newPassword, confirmPassword }) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const normalizedToken = String(resetToken ?? '').trim();
  const rawNewPassword = String(newPassword ?? '');
  const rawConfirmPassword = String(confirmPassword ?? '');

  if (!rawNewPassword || !rawConfirmPassword) {
    throw new ApiError('Kata sandi baru dan konfirmasi kata sandi wajib diisi.', 400);
  }
  if (
    rawNewPassword.length < MIN_PASSWORD_LENGTH ||
    !PASSWORD_LETTER_REGEX.test(rawNewPassword) ||
    !PASSWORD_NUMBER_REGEX.test(rawNewPassword)
  ) {
    throw new ApiError('Password yang dimasukkan tidak memenuhi syarat.', 400);
  }
  if (rawNewPassword !== rawConfirmPassword) {
    throw new ApiError('Konfirmasi kata sandi tidak sama.', 400);
  }
  if (!normalizedEmail || !normalizedToken) {
    throw new ApiError('Sesi reset kata sandi telah kedaluwarsa. Silakan ulangi.', 401);
  }

  if (!USE_MOCK) {
    await apiRequest('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        email: normalizedEmail,
        resetToken: normalizedToken,
        newPassword: rawNewPassword,
      }),
    });
  } else {
    await delay();
    const pending = getPendingPasswordReset();
    if (!pending || pending.email !== normalizedEmail || pending.resetToken !== normalizedToken) {
      throw new ApiError('Sesi reset kata sandi telah kedaluwarsa. Silakan ulangi proses.', 401);
    }
  }

  clearPendingPasswordReset();
  return { success: true };
}

