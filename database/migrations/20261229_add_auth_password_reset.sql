-- ==============================================================================
-- Migration: Auth Password Reset & Session State (Vercel Serverless + Neon)
-- Tim Capstone ASAH 2026: A26-CS313 (Firaza Smart Warehouse)
-- Catatan: Tidak mengubah 5 tabel inti maupun 2 helper view pada schema.sql.
-- Aman dijalankan berulang kali (idempotent).
-- ==============================================================================

CREATE TABLE IF NOT EXISTS auth_admin_credentials (
  email TEXT PRIMARY KEY,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_version INTEGER NOT NULL DEFAULT 1,
  env_password_fingerprint TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auth_password_reset_otps (
  email TEXT PRIMARY KEY,
  otp_hash TEXT NOT NULL,
  otp_salt TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_reset_tokens (
  jti TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_reset_tokens_expires_at
  ON auth_reset_tokens (expires_at);

CREATE TABLE IF NOT EXISTS auth_revoked_tokens (
  jti TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_revoked_tokens_expires_at
  ON auth_revoked_tokens (expires_at);
