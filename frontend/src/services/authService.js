import { ApiError, apiRequest, setAuthTokenProvider } from './apiClient';

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
const MOCK_DELAY_MS = 220;
const AUTH_STORAGE_KEY = 'firaza_auth_session';
const MIN_PASSWORD_LENGTH = 8;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const DEFAULT_REDIRECT_PATH = '/items';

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

  if (candidatePath === '/login' || candidatePath.startsWith('/login/')) {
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

