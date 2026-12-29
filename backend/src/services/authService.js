import crypto from 'node:crypto';
import { env, isAuthConfigured, isDatabaseConfigured } from '../config/env.js';
import {
  consumeResetTokenAndUpdatePassword,
  deleteOtpRecord,
  getOrSyncAdminCredential,
  isTokenRevokedRecord,
  issueOtpRecord,
  revokeTokenRecord,
  verifyOtpAndCreateResetToken,
} from '../models/authModel.js';
import { ApiError } from '../utils/errors.js';

const DEFAULT_TTL_SECONDS = 24 * 60 * 60; // 24 jam
const REMEMBER_ME_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 hari
const SALT_BYTES = 16;
const SCRYPT_KEY_LENGTH = 64;
const OTP_MAX_ATTEMPTS = 5;
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;

export const OTP_LENGTH = 6;

// Development/test-only in-memory store when DATABASE_URL is intentionally unset
const memoryState = {
  adminCredential: null,
  revokedTokenIds: new Map(),
  pendingOtps: new Map(),
  activeResetTokens: new Map(),
};

function useDatabaseStore() {
  if (isDatabaseConfigured()) {
    return true;
  }
  if (env.nodeEnv === 'production') {
    throw new ApiError('DATABASE_URL belum diatur pada server.', 503);
  }
  return false;
}

function fingerprintEnvPassword(rawPassword) {
  return crypto.createHash('sha256').update(String(rawPassword ?? '')).digest('hex');
}

function hashPasswordWithSalt(rawPassword, saltHex) {
  return crypto
    .scryptSync(String(rawPassword ?? ''), Buffer.from(saltHex, 'hex'), SCRYPT_KEY_LENGTH)
    .toString('hex');
}

function buildCredentialFromPassword(rawPassword) {
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  return {
    salt,
    hash: hashPasswordWithSalt(rawPassword, salt),
  };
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

function verifyPasswordAgainstCredential(rawPassword, credential) {
  if (!credential) {
    return false;
  }
  const candidateHashHex = hashPasswordWithSalt(rawPassword, credential.salt);
  const candidateBuf = Buffer.from(candidateHashHex, 'hex');
  const expectedBuf = Buffer.from(credential.hash, 'hex');
  if (candidateBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidateBuf, expectedBuf);
}

function pruneMemoryMaps(nowMs = Date.now()) {
  for (const [jti, expMs] of memoryState.revokedTokenIds.entries()) {
    if (expMs <= nowMs) {
      memoryState.revokedTokenIds.delete(jti);
    }
  }
  for (const [email, record] of memoryState.pendingOtps.entries()) {
    if (record.expiresAt <= nowMs) {
      memoryState.pendingOtps.delete(email);
    }
  }
  for (const [jti, record] of memoryState.activeResetTokens.entries()) {
    if (record.expMs <= nowMs) {
      memoryState.activeResetTokens.delete(jti);
    }
  }
}

function getOrSyncMemoryCredential() {
  if (!isAuthConfigured()) {
    return null;
  }

  const envFingerprint = fingerprintEnvPassword(env.auth.adminPassword);
  const current = memoryState.adminCredential;
  if (
    current &&
    current.email === env.auth.adminEmail &&
    current.envPasswordFingerprint === envFingerprint
  ) {
    return current;
  }

  const nextVersion =
    current && current.email === env.auth.adminEmail ? current.passwordVersion + 1 : 1;
  const fresh = buildCredentialFromPassword(env.auth.adminPassword);
  memoryState.adminCredential = {
    email: env.auth.adminEmail,
    salt: fresh.salt,
    hash: fresh.hash,
    passwordVersion: nextVersion,
    envPasswordFingerprint: envFingerprint,
  };
  return memoryState.adminCredential;
}

async function getCurrentAdminCredential() {
  if (!isAuthConfigured()) {
    return null;
  }

  const envFingerprint = fingerprintEnvPassword(env.auth.adminPassword);
  if (!useDatabaseStore()) {
    return getOrSyncMemoryCredential();
  }

  return getOrSyncAdminCredential({
    email: env.auth.adminEmail,
    envPasswordFingerprint: envFingerprint,
    buildInitialCredential: () => buildCredentialFromPassword(env.auth.adminPassword),
  });
}

function buildSignedResetToken(normalizedEmail) {
  const nowSeconds = Math.floor(Date.now() / MS_PER_SECOND);
  const expSeconds = nowSeconds + env.auth.resetTokenExpiryMinutes * SECONDS_PER_MINUTE;
  const jti = crypto.randomUUID();
  const payload = {
    purpose: 'password_reset',
    email: normalizedEmail,
    jti,
    iat: nowSeconds,
    exp: expSeconds,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  return {
    jti,
    expSeconds,
    resetToken: `${encodedPayload}.${signPayload(encodedPayload)}`,
  };
}

function parseAndVerifySignedToken(token) {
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

  const nowSeconds = Math.floor(Date.now() / MS_PER_SECOND);
  if (!payload || typeof payload.exp !== 'number' || payload.exp <= nowSeconds) {
    return null;
  }

  return payload;
}

export async function verifyAdminCredentials(email, password) {
  if (!isAuthConfigured()) {
    return null;
  }

  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const emailMatches = safeEqualStrings(normalizedEmail, env.auth.adminEmail);
  const credential = await getCurrentAdminCredential();
  const passwordMatches = verifyPasswordAgainstCredential(password, credential);

  if (!emailMatches || !passwordMatches) {
    return null;
  }

  return {
    user: {
      id: 1,
      name: env.auth.adminName,
      email: env.auth.adminEmail,
      role: 'admin',
    },
    passwordVersion: credential.passwordVersion,
  };
}

export function createSessionToken(user, { rememberMe = false, passwordVersion = 1 } = {}) {
  const nowSeconds = Math.floor(Date.now() / MS_PER_SECOND);
  const ttlSeconds = rememberMe ? REMEMBER_ME_TTL_SECONDS : DEFAULT_TTL_SECONDS;
  const payload = {
    purpose: 'session',
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    pv: passwordVersion,
    jti: crypto.randomUUID(),
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };

  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = signPayload(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

export async function verifySessionToken(token) {
  const payload = parseAndVerifySignedToken(token);
  if (!payload || !payload.email) {
    return null;
  }

  if (payload.purpose && payload.purpose !== 'session') {
    return null;
  }

  const credential = await getCurrentAdminCredential();
  if (credential && payload.pv !== credential.passwordVersion) {
    return null;
  }

  if (payload.jti) {
    if (useDatabaseStore()) {
      const revoked = await isTokenRevokedRecord(payload.jti);
      if (revoked) {
        return null;
      }
    } else {
      pruneMemoryMaps();
      if (memoryState.revokedTokenIds.has(payload.jti)) {
        return null;
      }
    }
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

export async function revokeSessionToken(token) {
  const verified = await verifySessionToken(token);
  if (!verified || !verified.jti) {
    return;
  }

  if (useDatabaseStore()) {
    await revokeTokenRecord(verified.jti, verified.exp);
    return;
  }

  memoryState.revokedTokenIds.set(verified.jti, verified.exp * MS_PER_SECOND);
}

export function extractBearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== 'string') {
    return null;
  }
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export async function issuePasswordResetOtp(email) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();

  if (!isAuthConfigured() || !safeEqualStrings(normalizedEmail, env.auth.adminEmail)) {
    return { registered: false };
  }

  const otp = String(crypto.randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
  const otpSalt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const otpHash = hashOtp(otp, otpSalt);
  const expiresInMinutes = env.auth.otpExpiryMinutes;
  const cooldownSeconds = env.auth.otpResendCooldownSeconds;

  if (useDatabaseStore()) {
    const dbResult = await issueOtpRecord({
      email: normalizedEmail,
      otpHash,
      otpSalt,
      expiresInMinutes,
      cooldownSeconds,
    });

    if (!dbResult.issued) {
      return {
        registered: true,
        cooldownRemainingSeconds: dbResult.cooldownRemainingSeconds,
      };
    }

    return {
      registered: true,
      otp,
      expiresInMinutes,
      recipientName: env.auth.adminName,
    };
  }

  const nowMs = Date.now();
  pruneMemoryMaps(nowMs);
  const cooldownMs = cooldownSeconds * MS_PER_SECOND;
  const existing = memoryState.pendingOtps.get(normalizedEmail);
  if (existing && cooldownMs > 0 && nowMs - existing.createdAt < cooldownMs) {
    const remainingSeconds = Math.ceil((cooldownMs - (nowMs - existing.createdAt)) / MS_PER_SECOND);
    return {
      registered: true,
      cooldownRemainingSeconds: Math.max(1, remainingSeconds),
    };
  }

  memoryState.pendingOtps.set(normalizedEmail, {
    otpHash,
    otpSalt,
    createdAt: nowMs,
    expiresAt: nowMs + expiresInMinutes * SECONDS_PER_MINUTE * MS_PER_SECOND,
    attempts: 0,
  });

  return {
    registered: true,
    otp,
    expiresInMinutes,
    recipientName: env.auth.adminName,
  };
}

export async function clearPendingOtp(email) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  if (useDatabaseStore()) {
    await deleteOtpRecord(normalizedEmail);
    return;
  }
  memoryState.pendingOtps.delete(normalizedEmail);
}

export async function verifyPasswordResetOtp(email, otp) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const normalizedOtp = String(otp ?? '').trim();

  if (useDatabaseStore()) {
    return verifyOtpAndCreateResetToken({
      email: normalizedEmail,
      matchesOtpHash: (salt, storedHash) => safeEqualStrings(hashOtp(normalizedOtp, salt), storedHash),
      maxAttempts: OTP_MAX_ATTEMPTS,
      buildResetToken: () => buildSignedResetToken(normalizedEmail),
      resetTokenExpiryMinutes: env.auth.resetTokenExpiryMinutes,
    });
  }

  const nowMs = Date.now();
  pruneMemoryMaps(nowMs);

  const entry = memoryState.pendingOtps.get(normalizedEmail);
  if (!entry || entry.expiresAt <= nowMs) {
    memoryState.pendingOtps.delete(normalizedEmail);
    return { valid: false };
  }

  if (!safeEqualStrings(hashOtp(normalizedOtp, entry.otpSalt), entry.otpHash)) {
    entry.attempts += 1;
    if (entry.attempts >= OTP_MAX_ATTEMPTS) {
      memoryState.pendingOtps.delete(normalizedEmail);
    }
    return { valid: false };
  }

  memoryState.pendingOtps.delete(normalizedEmail);
  const { jti, expSeconds, resetToken } = buildSignedResetToken(normalizedEmail);
  memoryState.activeResetTokens.set(jti, {
    email: normalizedEmail,
    expMs: expSeconds * MS_PER_SECOND,
  });

  return { valid: true, resetToken };
}

export function parseResetTokenClaims(email, resetToken) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const payload = parseAndVerifySignedToken(resetToken);
  if (
    !payload ||
    payload.purpose !== 'password_reset' ||
    !payload.jti ||
    !safeEqualStrings(payload.email ?? '', normalizedEmail)
  ) {
    return null;
  }
  return {
    jti: payload.jti,
    email: normalizedEmail,
  };
}

export async function resetAdminPasswordWithToken({ email, resetToken, newPassword }) {
  const claims = parseResetTokenClaims(email, resetToken);
  if (!claims) {
    return { status: 'invalid_token' };
  }

  const envFingerprint = fingerprintEnvPassword(env.auth.adminPassword);

  if (useDatabaseStore()) {
    return consumeResetTokenAndUpdatePassword({
      jti: claims.jti,
      email: claims.email,
      envPasswordFingerprint: envFingerprint,
      buildInitialCredential: () => buildCredentialFromPassword(env.auth.adminPassword),
      isSamePassword: (credential) => verifyPasswordAgainstCredential(newPassword, credential),
      buildNextCredential: () => buildCredentialFromPassword(newPassword),
    });
  }

  const nowMs = Date.now();
  pruneMemoryMaps(nowMs);
  const record = memoryState.activeResetTokens.get(claims.jti);
  if (!record || record.expMs <= nowMs || !safeEqualStrings(record.email, claims.email)) {
    return { status: 'invalid_token' };
  }

  const currentCredential = getOrSyncMemoryCredential();
  if (verifyPasswordAgainstCredential(newPassword, currentCredential)) {
    return { status: 'same_password' };
  }

  const next = buildCredentialFromPassword(newPassword);
  memoryState.adminCredential = {
    email: claims.email,
    salt: next.salt,
    hash: next.hash,
    passwordVersion: (currentCredential?.passwordVersion ?? 1) + 1,
    envPasswordFingerprint: envFingerprint,
  };
  memoryState.activeResetTokens.delete(claims.jti);

  return {
    status: 'updated',
    passwordVersion: memoryState.adminCredential.passwordVersion,
  };
}

export function __resetMemoryAuthStateForTests() {
  memoryState.adminCredential = null;
  memoryState.revokedTokenIds.clear();
  memoryState.pendingOtps.clear();
  memoryState.activeResetTokens.clear();
}
