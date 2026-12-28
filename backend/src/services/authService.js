import crypto from 'node:crypto';
import fs from 'node:fs';
import { env, isAuthConfigured } from '../config/env.js';

const DEFAULT_TTL_SECONDS = 24 * 60 * 60; // 24 jam
const REMEMBER_ME_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 hari
const OTP_MAX_ATTEMPTS = 5;
export const OTP_LENGTH = 6;

// In-memory revocation list for logged-out token IDs (jti -> expMs)
const revokedTokenIds = new Map();
// Active OTP per normalized email: email -> { otpHash, salt, createdAt, expiresAt, attempts }
const pendingOtps = new Map();
// Single-use reset tokens: jti -> { email, expMs }
const activeResetTokens = new Map();

function fingerprintEnvPassword(rawPassword) {
  return crypto.createHash('sha256').update(String(rawPassword ?? '')).digest('hex');
}

function hashPasswordWithSalt(rawPassword, saltHex) {
  return crypto
    .scryptSync(String(rawPassword ?? ''), Buffer.from(saltHex, 'hex'), 64)
    .toString('hex');
}

function buildInitialAdminPasswordState() {
  if (!isAuthConfigured()) {
    return null;
  }

  const envFingerprint = fingerprintEnvPassword(env.auth.adminPassword);
  const statePath = env.auth.stateFilePath;

  if (statePath && fs.existsSync(statePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (
        parsed &&
        parsed.email === env.auth.adminEmail &&
        parsed.envPasswordFingerprint === envFingerprint &&
        typeof parsed.salt === 'string' &&
        typeof parsed.hash === 'string' &&
        parsed.salt.length === 32 &&
        parsed.hash.length === 128
      ) {
        return {
          email: parsed.email,
          salt: parsed.salt,
          hash: parsed.hash,
          passwordVersion: Number.isInteger(parsed.passwordVersion) ? parsed.passwordVersion : 1,
          envPasswordFingerprint: envFingerprint,
        };
      }
    } catch {
      // Fall back to .env password if local state file is unreadable
    }
  }

  const salt = crypto.randomBytes(16).toString('hex');
  return {
    email: env.auth.adminEmail,
    salt,
    hash: hashPasswordWithSalt(env.auth.adminPassword, salt),
    passwordVersion: 1,
    envPasswordFingerprint: envFingerprint,
  };
}

let adminPasswordState = buildInitialAdminPasswordState();

function persistAdminPasswordState(state) {
  const statePath = env.auth.stateFilePath;
  if (!statePath) return;

  const serialized = JSON.stringify(
    {
      email: state.email,
      salt: state.salt,
      hash: state.hash,
      passwordVersion: state.passwordVersion,
      envPasswordFingerprint: state.envPasswordFingerprint,
      updatedAt: new Date().toISOString(),
    },
    null,
    2,
  );
  fs.writeFileSync(statePath, serialized, { encoding: 'utf8', mode: 0o600 });
}

function pruneRevokedTokens(nowMs = Date.now()) {
  for (const [jti, expMs] of revokedTokenIds.entries()) {
    if (expMs <= nowMs) {
      revokedTokenIds.delete(jti);
    }
  }
}

function pruneExpiredOtps(nowMs = Date.now()) {
  for (const [email, record] of pendingOtps.entries()) {
    if (record.expiresAt <= nowMs) {
      pendingOtps.delete(email);
    }
  }
}

function pruneExpiredResetTokens(nowMs = Date.now()) {
  for (const [jti, record] of activeResetTokens.entries()) {
    if (record.expMs <= nowMs) {
      activeResetTokens.delete(jti);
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

function hashOtp(otp, salt) {
  return crypto
    .createHmac('sha256', env.auth.tokenSecret)
    .update(`${salt}:${otp}`)
    .digest('hex');
}

function safeEqualStrings(left, right) {
  const leftBuf = Buffer.from(String(left), 'utf8');
  const rightBuf = Buffer.from(String(right), 'utf8');
  if (leftBuf.length !== rightBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(leftBuf, rightBuf);
}

function verifyPasswordAgainstState(rawPassword) {
  if (!adminPasswordState) {
    return false;
  }
  const candidateHashHex = hashPasswordWithSalt(rawPassword, adminPasswordState.salt);
  const candidateBuf = Buffer.from(candidateHashHex, 'hex');
  const expectedBuf = Buffer.from(adminPasswordState.hash, 'hex');
  if (candidateBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidateBuf, expectedBuf);
}

export function verifyAdminCredentials(email, password) {
  if (!isAuthConfigured() || !adminPasswordState) {
    return null;
  }

  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const emailMatches = safeEqualStrings(normalizedEmail, env.auth.adminEmail);
  const passwordMatches = verifyPasswordAgainstState(password);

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

export function isSameAsCurrentAdminPassword(rawPassword) {
  return verifyPasswordAgainstState(rawPassword);
}

export function updateAdminPassword(newPassword) {
  if (!isAuthConfigured() || !adminPasswordState) {
    throw new Error('Auth admin belum dikonfigurasi.');
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPasswordWithSalt(newPassword, salt);
  const nextState = {
    email: env.auth.adminEmail,
    salt,
    hash,
    passwordVersion: (adminPasswordState.passwordVersion ?? 1) + 1,
    envPasswordFingerprint: adminPasswordState.envPasswordFingerprint,
  };

  adminPasswordState = nextState;
  persistAdminPasswordState(nextState);
}

export function createSessionToken(user, { rememberMe = false } = {}) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const ttlSeconds = rememberMe ? REMEMBER_ME_TTL_SECONDS : DEFAULT_TTL_SECONDS;
  const payload = {
    purpose: 'session',
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    pv: adminPasswordState?.passwordVersion ?? 1,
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

  if (payload?.purpose && payload.purpose !== 'session') {
    return null;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!payload || typeof payload.exp !== 'number' || payload.exp <= nowSeconds) {
    return null;
  }

  if (adminPasswordState && payload.pv !== adminPasswordState.passwordVersion) {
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

export function issuePasswordResetOtp(email) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const nowMs = Date.now();
  pruneExpiredOtps(nowMs);

  if (!isAuthConfigured() || !safeEqualStrings(normalizedEmail, env.auth.adminEmail)) {
    return { registered: false };
  }

  const cooldownMs = env.auth.otpResendCooldownSeconds * 1000;
  const existing = pendingOtps.get(normalizedEmail);
  if (existing && cooldownMs > 0 && nowMs - existing.createdAt < cooldownMs) {
    const remainingSeconds = Math.ceil((cooldownMs - (nowMs - existing.createdAt)) / 1000);
    return {
      registered: true,
      cooldownRemainingSeconds: Math.max(1, remainingSeconds),
    };
  }

  const otp = String(crypto.randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
  const salt = crypto.randomBytes(16).toString('hex');
  const expiresInMinutes = env.auth.otpExpiryMinutes;
  const expiresAt = nowMs + expiresInMinutes * 60 * 1000;

  pendingOtps.set(normalizedEmail, {
    otpHash: hashOtp(otp, salt),
    salt,
    createdAt: nowMs,
    expiresAt,
    attempts: 0,
  });

  return {
    registered: true,
    otp,
    expiresInMinutes,
    recipientName: env.auth.adminName,
  };
}

export function clearPendingOtp(email) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  pendingOtps.delete(normalizedEmail);
}

export function verifyPasswordResetOtp(email, otp) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const normalizedOtp = String(otp ?? '').trim();
  const nowMs = Date.now();
  pruneExpiredOtps(nowMs);
  pruneExpiredResetTokens(nowMs);

  const entry = pendingOtps.get(normalizedEmail);
  if (!entry || entry.expiresAt <= nowMs) {
    pendingOtps.delete(normalizedEmail);
    return { valid: false };
  }

  const candidateHash = hashOtp(normalizedOtp, entry.salt);
  if (!safeEqualStrings(candidateHash, entry.otpHash)) {
    entry.attempts += 1;
    if (entry.attempts >= OTP_MAX_ATTEMPTS) {
      pendingOtps.delete(normalizedEmail);
    }
    return { valid: false };
  }

  // Single-use OTP: consume immediately
  pendingOtps.delete(normalizedEmail);

  const nowSeconds = Math.floor(nowMs / 1000);
  const expSeconds = nowSeconds + env.auth.resetTokenExpiryMinutes * 60;
  const jti = crypto.randomUUID();
  const payload = {
    purpose: 'password_reset',
    email: normalizedEmail,
    jti,
    iat: nowSeconds,
    exp: expSeconds,
  };

  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const resetToken = `${encodedPayload}.${signPayload(encodedPayload)}`;

  activeResetTokens.set(jti, {
    email: normalizedEmail,
    expMs: expSeconds * 1000,
  });

  return {
    valid: true,
    resetToken,
  };
}

export function validatePasswordResetToken(email, resetToken) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  if (typeof resetToken !== 'string' || !resetToken) {
    return null;
  }

  const parts = resetToken.split('.');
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

  const nowMs = Date.now();
  const nowSeconds = Math.floor(nowMs / 1000);
  pruneExpiredResetTokens(nowMs);

  if (
    !payload ||
    payload.purpose !== 'password_reset' ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSeconds ||
    !payload.jti ||
    !safeEqualStrings(payload.email ?? '', normalizedEmail)
  ) {
    return null;
  }

  const record = activeResetTokens.get(payload.jti);
  if (!record || record.expMs <= nowMs || !safeEqualStrings(record.email, normalizedEmail)) {
    return null;
  }

  return {
    jti: payload.jti,
    email: normalizedEmail,
  };
}

export function consumePasswordResetToken(jti) {
  if (jti) {
    activeResetTokens.delete(jti);
  }
}
