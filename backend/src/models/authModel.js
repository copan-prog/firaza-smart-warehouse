import { query, withTransaction } from '../config/db.js';

const AUTH_TABLES_DDL_STATEMENTS = [
  `
  CREATE TABLE IF NOT EXISTS auth_admin_credentials (
    email TEXT PRIMARY KEY,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_version INTEGER NOT NULL DEFAULT 1,
    env_password_fingerprint TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
  `,
  `
  CREATE TABLE IF NOT EXISTS auth_password_reset_otps (
    email TEXT PRIMARY KEY,
    otp_hash TEXT NOT NULL,
    otp_salt TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
  )
  `,
  `
  CREATE TABLE IF NOT EXISTS auth_reset_tokens (
    jti TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
  `,
  `
  CREATE INDEX IF NOT EXISTS idx_auth_reset_tokens_expires_at
    ON auth_reset_tokens (expires_at)
  `,
  `
  CREATE TABLE IF NOT EXISTS auth_revoked_tokens (
    jti TEXT PRIMARY KEY,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
  `,
  `
  CREATE INDEX IF NOT EXISTS idx_auth_revoked_tokens_expires_at
    ON auth_revoked_tokens (expires_at)
  `,
];

let ensureTablesPromise = null;

// Lazily ensure auxiliary auth tables exist so cold serverless deployments work even before manual SQL execution
export async function ensureAuthTables() {
  if (!ensureTablesPromise) {
    ensureTablesPromise = (async () => {
      for (const statement of AUTH_TABLES_DDL_STATEMENTS) {
        await query(statement);
      }
    })().catch((error) => {
      ensureTablesPromise = null;
      throw error;
    });
  }
  await ensureTablesPromise;
}

function mapCredentialRow(row) {
  return {
    email: row.email,
    salt: row.password_salt,
    hash: row.password_hash,
    passwordVersion: Number(row.password_version) || 1,
    envPasswordFingerprint: row.env_password_fingerprint,
  };
}

async function lockOrInitCredentialWithClient(client, { email, envPasswordFingerprint, buildInitialCredential }) {
  const existingRes = await client.query(
    `
    SELECT
      email,
      password_salt,
      password_hash,
      password_version,
      env_password_fingerprint
    FROM auth_admin_credentials
    WHERE email = $1
    FOR UPDATE
    `,
    [email],
  );

  const existing = existingRes.rows[0];
  if (!existing) {
    const initial = buildInitialCredential();
    const insertRes = await client.query(
      `
      INSERT INTO auth_admin_credentials (
        email,
        password_salt,
        password_hash,
        password_version,
        env_password_fingerprint,
        updated_at
      )
      VALUES ($1, $2, $3, 1, $4, NOW())
      RETURNING
        email,
        password_salt,
        password_hash,
        password_version,
        env_password_fingerprint
      `,
      [email, initial.salt, initial.hash, envPasswordFingerprint],
    );
    return mapCredentialRow(insertRes.rows[0]);
  }

  // If AUTH_ADMIN_PASSWORD in environment changed, treat it as an explicit admin override
  if (existing.env_password_fingerprint !== envPasswordFingerprint) {
    const replacement = buildInitialCredential();
    const updateRes = await client.query(
      `
      UPDATE auth_admin_credentials
      SET
        password_salt = $2,
        password_hash = $3,
        password_version = password_version + 1,
        env_password_fingerprint = $4,
        updated_at = NOW()
      WHERE email = $1
      RETURNING
        email,
        password_salt,
        password_hash,
        password_version,
        env_password_fingerprint
      `,
      [email, replacement.salt, replacement.hash, envPasswordFingerprint],
    );
    return mapCredentialRow(updateRes.rows[0]);
  }

  return mapCredentialRow(existing);
}

export async function getOrSyncAdminCredential({ email, envPasswordFingerprint, buildInitialCredential }) {
  await ensureAuthTables();

  const fastRes = await query(
    `
    SELECT
      email,
      password_salt,
      password_hash,
      password_version,
      env_password_fingerprint
    FROM auth_admin_credentials
    WHERE email = $1
    `,
    [email],
  );

  const row = fastRes.rows[0];
  if (row && row.env_password_fingerprint === envPasswordFingerprint) {
    return mapCredentialRow(row);
  }

  return withTransaction((client) =>
    lockOrInitCredentialWithClient(client, {
      email,
      envPasswordFingerprint,
      buildInitialCredential,
    }),
  );
}

export async function issueOtpRecord({
  email,
  otpHash,
  otpSalt,
  expiresInMinutes,
  cooldownSeconds,
}) {
  await ensureAuthTables();

  return withTransaction(async (client) => {
    await client.query('DELETE FROM auth_password_reset_otps WHERE expires_at <= NOW()');

    const existingRes = await client.query(
      `
      SELECT
        EXTRACT(EPOCH FROM (NOW() - created_at))::DOUBLE PRECISION AS elapsed_seconds
      FROM auth_password_reset_otps
      WHERE email = $1
      FOR UPDATE
      `,
      [email],
    );

    const existing = existingRes.rows[0];
    if (existing && cooldownSeconds > 0) {
      const elapsedSeconds = Number(existing.elapsed_seconds) || 0;
      if (elapsedSeconds < cooldownSeconds) {
        return {
          issued: false,
          cooldownRemainingSeconds: Math.max(1, Math.ceil(cooldownSeconds - elapsedSeconds)),
        };
      }
    }

    await client.query(
      `
      INSERT INTO auth_password_reset_otps (
        email,
        otp_hash,
        otp_salt,
        attempts,
        created_at,
        expires_at
      )
      VALUES ($1, $2, $3, 0, NOW(), NOW() + ($4::INTEGER * INTERVAL '1 minute'))
      ON CONFLICT (email) DO UPDATE
      SET
        otp_hash = EXCLUDED.otp_hash,
        otp_salt = EXCLUDED.otp_salt,
        attempts = 0,
        created_at = NOW(),
        expires_at = EXCLUDED.expires_at
      `,
      [email, otpHash, otpSalt, expiresInMinutes],
    );

    return { issued: true };
  });
}

export async function deleteOtpRecord(email) {
  await ensureAuthTables();
  await query('DELETE FROM auth_password_reset_otps WHERE email = $1', [email]);
}

export async function verifyOtpAndCreateResetToken({
  email,
  matchesOtpHash,
  maxAttempts,
  buildResetToken,
  resetTokenExpiryMinutes,
}) {
  await ensureAuthTables();

  return withTransaction(async (client) => {
    await client.query('DELETE FROM auth_password_reset_otps WHERE expires_at <= NOW()');
    await client.query('DELETE FROM auth_reset_tokens WHERE expires_at <= NOW()');

    const otpRes = await client.query(
      `
      SELECT
        otp_hash,
        otp_salt,
        attempts,
        (expires_at <= NOW()) AS is_expired
      FROM auth_password_reset_otps
      WHERE email = $1
      FOR UPDATE
      `,
      [email],
    );

    const row = otpRes.rows[0];
    if (!row || row.is_expired) {
      await client.query('DELETE FROM auth_password_reset_otps WHERE email = $1', [email]);
      return { valid: false };
    }

    if (!matchesOtpHash(row.otp_salt, row.otp_hash)) {
      const nextAttempts = (Number(row.attempts) || 0) + 1;
      if (nextAttempts >= maxAttempts) {
        await client.query('DELETE FROM auth_password_reset_otps WHERE email = $1', [email]);
      } else {
        await client.query(
          'UPDATE auth_password_reset_otps SET attempts = $2 WHERE email = $1',
          [email, nextAttempts],
        );
      }
      return { valid: false };
    }

    // Consume OTP inside the same transaction to prevent replay/race conditions
    await client.query('DELETE FROM auth_password_reset_otps WHERE email = $1', [email]);

    const { jti, resetToken } = buildResetToken();
    await client.query(
      `
      INSERT INTO auth_reset_tokens (jti, email, expires_at)
      VALUES ($1, $2, NOW() + ($3::INTEGER * INTERVAL '1 minute'))
      `,
      [jti, email, resetTokenExpiryMinutes],
    );

    return { valid: true, resetToken };
  });
}

export async function consumeResetTokenAndUpdatePassword({
  jti,
  email,
  envPasswordFingerprint,
  buildInitialCredential,
  isSamePassword,
  buildNextCredential,
}) {
  await ensureAuthTables();

  return withTransaction(async (client) => {
    await client.query('DELETE FROM auth_reset_tokens WHERE expires_at <= NOW()');

    const tokenRes = await client.query(
      `
      SELECT
        jti,
        email,
        used_at,
        (expires_at <= NOW()) AS is_expired
      FROM auth_reset_tokens
      WHERE jti = $1
      FOR UPDATE
      `,
      [jti],
    );

    const tokenRow = tokenRes.rows[0];
    if (!tokenRow || tokenRow.used_at || tokenRow.is_expired || tokenRow.email !== email) {
      return { status: 'invalid_token' };
    }

    const currentCredential = await lockOrInitCredentialWithClient(client, {
      email,
      envPasswordFingerprint,
      buildInitialCredential,
    });

    if (isSamePassword(currentCredential)) {
      return { status: 'same_password' };
    }

    const nextCredential = buildNextCredential();
    const updatedRes = await client.query(
      `
      UPDATE auth_admin_credentials
      SET
        password_salt = $2,
        password_hash = $3,
        password_version = password_version + 1,
        updated_at = NOW()
      WHERE email = $1
      RETURNING password_version
      `,
      [email, nextCredential.salt, nextCredential.hash],
    );

    await client.query(
      'UPDATE auth_reset_tokens SET used_at = NOW() WHERE jti = $1',
      [jti],
    );

    return {
      status: 'updated',
      passwordVersion: Number(updatedRes.rows[0]?.password_version) || currentCredential.passwordVersion + 1,
    };
  });
}

export async function revokeTokenRecord(jti, expSeconds) {
  await ensureAuthTables();
  await query('DELETE FROM auth_revoked_tokens WHERE expires_at <= NOW()');
  await query(
    `
    INSERT INTO auth_revoked_tokens (jti, expires_at)
    VALUES ($1, TO_TIMESTAMP($2::DOUBLE PRECISION))
    ON CONFLICT (jti) DO NOTHING
    `,
    [jti, expSeconds],
  );
}

export async function isTokenRevokedRecord(jti) {
  await ensureAuthTables();
  const res = await query(
    `
    SELECT 1
    FROM auth_revoked_tokens
    WHERE jti = $1 AND expires_at > NOW()
    LIMIT 1
    `,
    [jti],
  );
  return res.rowCount > 0;
}
