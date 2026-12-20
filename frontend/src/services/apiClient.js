const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const REQUEST_TIMEOUT_MS = 10000;

let authTokenProvider = null;

export function setAuthTokenProvider(providerFn) {
  authTokenProvider = typeof providerFn === 'function' ? providerFn : null;
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function apiRequest(endpoint, options = {}) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const accessToken = authTokenProvider ? authTokenProvider() : null;

  try {
    const response = await fetch(`${BASE_URL}${endpoint}`, {
      credentials: 'include',
      signal: controller.signal,
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...options.headers,
      },
    });

    const isJson = response.headers.get('content-type')?.includes('application/json');
    const payload = isJson ? await response.json() : null;

    if (!response.ok) {
      const safeMessage = payload?.message || 'Terjadi kesalahan saat memproses permintaan.';
      throw new ApiError(safeMessage, response.status);
    }

    return payload;
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (error.name === 'AbortError') {
      throw new ApiError('Permintaan melebihi batas waktu. Silakan coba lagi.', 408);
    }
    throw new ApiError('Tidak dapat terhubung ke server. Periksa koneksi Anda.', 0);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

