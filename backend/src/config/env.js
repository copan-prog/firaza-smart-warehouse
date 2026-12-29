import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const BACKEND_ROOT = path.resolve(__dirname, '..', '..');
export const PROJECT_ROOT = path.resolve(BACKEND_ROOT, '..');
export const SCHEMA_PATH = path.join(PROJECT_ROOT, 'database', 'schema.sql');

const backendEnvPath = path.join(BACKEND_ROOT, '.env');
const rootEnvPath = path.join(PROJECT_ROOT, '.env');

// Load backend/.env first, then fallback to root .env for missing keys (e.g. shared DATABASE_URL)
if (fs.existsSync(backendEnvPath)) {
  dotenv.config({ path: backendEnvPath });
}
if (fs.existsSync(rootEnvPath)) {
  const existingDbUrl = process.env.DATABASE_URL?.trim() ?? '';
  const isPlaceholder = !existingDbUrl || existingDbUrl.includes('USER:PASSWORD@HOST');
  const rootEnv = dotenv.parse(fs.readFileSync(rootEnvPath));

  for (const [key, value] of Object.entries(rootEnv)) {
    if (key === 'DATABASE_URL' && isPlaceholder && value && !value.includes('USER:PASSWORD@HOST')) {
      process.env.DATABASE_URL = value;
    } else if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function isDatabaseConfigured() {
  const url = (process.env.DATABASE_URL ?? '').trim();
  return Boolean(url) && !url.includes('USER:PASSWORD@HOST');
}

export function isAuthConfigured() {
  const email = (process.env.AUTH_ADMIN_EMAIL ?? '').trim();
  const password = process.env.AUTH_ADMIN_PASSWORD ?? '';
  return Boolean(email && password);
}

export function isGeminiConfigured() {
  const key = (process.env.GEMINI_API_KEY ?? '').trim();
  return Boolean(key) && !key.includes('YOUR_API_KEY') && !key.includes('CHANGE_ME');
}

export function isSmtpConfigured() {
  const host = (process.env.SMTP_HOST ?? '').trim();
  const user = (process.env.SMTP_USER ?? '').trim();
  const pass = (process.env.SMTP_PASS ?? '').trim();
  return Boolean(host && user && pass && !pass.includes('CHANGE_ME'));
}

const DEFAULT_SMTP_PORT = 587;
const IMPLICIT_TLS_SMTP_PORT = 465;
const DEFAULT_OTP_EXPIRY_MINUTES = 5;
const DEFAULT_OTP_RESEND_COOLDOWN_SECONDS = 55;
const DEFAULT_RESET_TOKEN_EXPIRY_MINUTES = 10;

function parsePositiveInteger(raw, fallback) {
  const parsed = Number.parseInt(String(raw ?? ''), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeInteger(raw, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback;
  }
  const parsed = Number.parseInt(String(raw), 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

const runtimeFallbackSecret = crypto.randomBytes(32).toString('hex');
const smtpPort = parsePositiveInteger(process.env.SMTP_PORT, DEFAULT_SMTP_PORT);
const smtpSecureRaw = (process.env.SMTP_SECURE ?? '').trim().toLowerCase();
const smtpSecure =
  smtpSecureRaw === 'true'
    ? true
    : smtpSecureRaw === 'false'
      ? false
      : smtpPort === IMPLICIT_TLS_SMTP_PORT;

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  databaseUrl: (process.env.DATABASE_URL ?? '').trim(),
  dbSsl: process.env.DB_SSL,
  tz: process.env.TZ || 'Asia/Jakarta',
  aiServiceUrl: (process.env.AI_SERVICE_URL ?? '').trim(),
  gemini: {
    apiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
    model: (process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite').trim() || 'gemini-3.5-flash-lite',
  },
  auth: {
    adminEmail: (process.env.AUTH_ADMIN_EMAIL ?? '').trim().toLowerCase(),
    adminPassword: process.env.AUTH_ADMIN_PASSWORD ?? '',
    adminName: (process.env.AUTH_ADMIN_NAME ?? 'Admin Firaza').trim() || 'Admin Firaza',
    tokenSecret: (process.env.AUTH_TOKEN_SECRET ?? '').trim() || runtimeFallbackSecret,
    otpExpiryMinutes: parsePositiveInteger(
      process.env.OTP_EXPIRY_MINUTES,
      DEFAULT_OTP_EXPIRY_MINUTES,
    ),
    otpResendCooldownSeconds: parseNonNegativeInteger(
      process.env.OTP_RESEND_COOLDOWN_SECONDS,
      DEFAULT_OTP_RESEND_COOLDOWN_SECONDS,
    ),
    resetTokenExpiryMinutes: parsePositiveInteger(
      process.env.RESET_TOKEN_EXPIRY_MINUTES,
      DEFAULT_RESET_TOKEN_EXPIRY_MINUTES,
    ),
  },
  smtp: {
    host: (process.env.SMTP_HOST ?? '').trim(),
    port: smtpPort,
    secure: smtpSecure,
    user: (process.env.SMTP_USER ?? '').trim(),
    pass: (process.env.SMTP_PASS ?? '').trim(),
    from:
      (process.env.SMTP_FROM ?? '').trim() ||
      ((process.env.SMTP_USER ?? '').trim()
        ? `Firaza Smart Warehouse <${(process.env.SMTP_USER ?? '').trim()}>`
        : 'Firaza Smart Warehouse <no-reply@firaza.id>'),
  },
};
