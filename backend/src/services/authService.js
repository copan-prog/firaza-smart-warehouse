import crypto from 'node:crypto';
import { env, isAuthConfigured } from '../config/env.js';

const PASSWORD_HASH_SALT = crypto.randomBytes(16);
const DEFAULT_TTL_SECONDS = 24 * 60 * 60; // 24 jam
const REMEMBER_ME_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 hari

// In-memory revocation list for logged-out token IDs (jti -> expMs)
const revokedTokenIds = new Map();

const cachedAdminPasswordHash = env.auth.adminPassword
  ? crypto.scryptSync(env.auth.adminPassword, PASSWORD_HASH_SALT, 64)
  : null;

function pruneRevokedTokens(nowMs = Date.now()) {
  for (const [jti, expMs] of revokedTokenIds.entries()) {
    if (expMs <= nowMs) {
      revokedTokenIds.delete(jti);
    }
  }
}

function base64UrlEncode(value) {
  return Buffer.from(value).toString('base64url');
}

function signPayload(encodedPayload) {
  return crypto
    .createHmac('sha256', env.auth.tokenSecret)
    .update(encodedPayload)
    .digest('base64url');
}

function safeEqualStrings(left, right) {
  const leftBuf = Buffer.from(String(left), 'utf8');
  const rightBuf = Buffer.from(String(right), 'utf8');
  if (leftBuf.length !== rightBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(leftBuf, rightBuf);
}

export function verifyAdminCredentials(email, password) {
  if (!isAuthConfigured() || !cachedAdminPasswordHash) {
    return null;
  }

  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const candidateHash = crypto.scryptSync(String(password ?? ''), PASSWORD_HASH_SALT, 64);

  const emailMatches = safeEqualStrings(normalizedEmail, env.auth.adminEmail);
  const passwordMatches = crypto.timingSafeEqual(candidateHash, cachedAdminPasswordHash);

  if (!emailMatches || !passwordMatches) {
    return null;
  }

  return {
    id: 1,
    name: env.auth.adminName,
    email: env.auth.adminEmail,
    role: 'admin',
  };
}

export function createSessionToken(user, { rememberMe = false } = {}) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const ttlSeconds = rememberMe ? REMEMBER_ME_TTL_SECONDS : DEFAULT_TTL_SECONDS;
  const payload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    jti: crypto.randomUUID(),
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };

  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = signPayload(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token) {
  if (typeof token !== 'string' || !token) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }

  const [encodedPayload, signature] = parts;
  const expectedSignature = signPayload(encodedPayload);
  if (!safeEqualStrings(signature, expectedSignature)) {
    return null;
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!payload || typeof payload.exp !== 'number' || payload.exp <= nowSeconds) {
    return null;
  }

  pruneRevokedTokens(nowSeconds * 1000);
  if (payload.jti && revokedTokenIds.has(payload.jti)) {
    return null;
  }

  if (!payload.email) {
    return null;
  }

  return {
    jti: payload.jti ?? null,
    exp: payload.exp,
    user: {
      id: payload.sub ?? 1,
      name: payload.name ?? env.auth.adminName,
      email: payload.email,
      role: payload.role ?? 'admin',
    },
  };
}

export function revokeSessionToken(token) {
  const verified = verifySessionToken(token);
  if (!verified || !verified.jti) {
    return;
  }
  revokedTokenIds.set(verified.jti, verified.exp * 1000);
}

export function extractBearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== 'string') {
    return null;
  }
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}
