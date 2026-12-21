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

const runtimeFallbackSecret = crypto.randomBytes(32).toString('hex');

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
  },
};
