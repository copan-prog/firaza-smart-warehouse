import assert from 'node:assert/strict';
import test from 'node:test';

// Configure isolated test environment BEFORE importing app/env modules
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = '';
process.env.AUTH_ADMIN_EMAIL = 'test-admin@example.test';
process.env.AUTH_ADMIN_PASSWORD = 'InitialPass123';
process.env.AUTH_ADMIN_NAME = 'Test Admin';
process.env.AUTH_TOKEN_SECRET = 'unit-test-only-hmac-secret-not-for-production';
process.env.OTP_EXPIRY_MINUTES = '5';
process.env.OTP_RESEND_COOLDOWN_SECONDS = '55';
process.env.RESET_TOKEN_EXPIRY_MINUTES = '10';
process.env.SMTP_HOST = '';
process.env.SMTP_USER = '';
process.env.SMTP_PASS = '';

const { default: app } = await import('../src/app.js');
const {
  __resetMemoryAuthStateForTests,
  issuePasswordResetOtp,
} = await import('../src/services/authService.js');

async function startTestServer() {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${port}`,
      });
    });
  });
}

async function stopTestServer(server) {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

async function jsonRequest(baseUrl, path, { method = 'GET', body, token, origin } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (origin) {
    headers.Origin = origin;
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => null);
  return { status: response.status, headers: response.headers, data };
}

test('full forgot-password, OTP, reset-password, session invalidation, and CORS flow', async () => {
  __resetMemoryAuthStateForTests();
  const { server, baseUrl } = await startTestServer();

  try {
    // 1. Health endpoint reports emailService status without leaking credentials/host
    const health = await jsonRequest(baseUrl, '/api/health', {
      origin: 'http://localhost:5173',
    });
    assert.equal(health.status, 200);
    assert.deepEqual(health.data.emailService, { status: 'console_fallback' });
    assert.equal(health.headers.get('access-control-allow-credentials'), null);

    // 2. Initial login works and /me succeeds
    const loginInitial = await jsonRequest(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'test-admin@example.test', password: 'InitialPass123' },
    });
    assert.equal(loginInitial.status, 200);
    const oldSessionToken = loginInitial.data.token;
    assert.ok(oldSessionToken);

    const meBefore = await jsonRequest(baseUrl, '/api/auth/me', {
      token: oldSessionToken,
    });
    assert.equal(meBefore.status, 200);
    assert.equal(meBefore.data.user.email, 'test-admin@example.test');

    // 3. Forgot password rejects invalid email format and hides unregistered emails
    const badEmail = await jsonRequest(baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'not-an-email' },
    });
    assert.equal(badEmail.status, 400);

    const unknownEmail = await jsonRequest(baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'nobody@example.test' },
    });
    assert.equal(unknownEmail.status, 200);
    assert.equal(unknownEmail.data.success, true);

    // 4. Registered email issues OTP and enforces resend cooldown
    const issuedDirect = await issuePasswordResetOtp('test-admin@example.test');
    assert.equal(issuedDirect.registered, true);
    assert.match(issuedDirect.otp, /^\d{6}$/);

    const cooldownHit = await jsonRequest(baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'test-admin@example.test' },
    });
    assert.equal(cooldownHit.status, 429);

    // 5. Wrong OTP rejected; valid OTP succeeds once and cannot be replayed
    const wrongOtp = await jsonRequest(baseUrl, '/api/auth/verify-otp', {
      method: 'POST',
      body: {
        email: 'test-admin@example.test',
        otp: issuedDirect.otp === '000000' ? '999999' : '000000',
      },
    });
    assert.equal(wrongOtp.status, 400);

    const validOtp = await jsonRequest(baseUrl, '/api/auth/verify-otp', {
      method: 'POST',
      body: { email: 'test-admin@example.test', otp: issuedDirect.otp },
    });
    assert.equal(validOtp.status, 200);
    const resetToken = validOtp.data.resetToken;
    assert.ok(resetToken);

    const replayOtp = await jsonRequest(baseUrl, '/api/auth/verify-otp', {
      method: 'POST',
      body: { email: 'test-admin@example.test', otp: issuedDirect.otp },
    });
    assert.equal(replayOtp.status, 400);

    // 6. Reset token cannot be abused as a Bearer session token
    const meWithResetToken = await jsonRequest(baseUrl, '/api/auth/me', {
      token: resetToken,
    });
    assert.equal(meWithResetToken.status, 401);

    // 7. Reset password rejects weak password & same password, keeps token valid until success
    const weakPass = await jsonRequest(baseUrl, '/api/auth/reset-password', {
      method: 'POST',
      body: {
        email: 'test-admin@example.test',
        resetToken,
        newPassword: 'onlyletters',
      },
    });
    assert.equal(weakPass.status, 400);

    const samePass = await jsonRequest(baseUrl, '/api/auth/reset-password', {
      method: 'POST',
      body: {
        email: 'test-admin@example.test',
        resetToken,
        newPassword: 'InitialPass123',
      },
    });
    assert.equal(samePass.status, 400);

    const resetSuccess = await jsonRequest(baseUrl, '/api/auth/reset-password', {
      method: 'POST',
      body: {
        email: 'test-admin@example.test',
        resetToken,
        newPassword: 'UpdatedPass456',
      },
    });
    assert.equal(resetSuccess.status, 200);
    assert.equal(resetSuccess.data.success, true);

    // 8. Replaying used resetToken fails with 401
    const replayReset = await jsonRequest(baseUrl, '/api/auth/reset-password', {
      method: 'POST',
      body: {
        email: 'test-admin@example.test',
        resetToken,
        newPassword: 'AnotherPass789',
      },
    });
    assert.equal(replayReset.status, 401);

    // 9. Old session token is invalidated immediately after password reset
    const meAfterReset = await jsonRequest(baseUrl, '/api/auth/me', {
      token: oldSessionToken,
    });
    assert.equal(meAfterReset.status, 401);

    // 10. Old password fails, new password succeeds, and logout revokes new token
    const loginOldPass = await jsonRequest(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'test-admin@example.test', password: 'InitialPass123' },
    });
    assert.equal(loginOldPass.status, 401);

    const loginNewPass = await jsonRequest(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'test-admin@example.test', password: 'UpdatedPass456' },
    });
    assert.equal(loginNewPass.status, 200);
    const newSessionToken = loginNewPass.data.token;
    assert.ok(newSessionToken);

    const logoutRes = await jsonRequest(baseUrl, '/api/auth/logout', {
      method: 'POST',
      token: newSessionToken,
    });
    assert.equal(logoutRes.status, 200);

    const meAfterLogout = await jsonRequest(baseUrl, '/api/auth/me', {
      token: newSessionToken,
    });
    assert.equal(meAfterLogout.status, 401);
  } finally {
    await stopTestServer(server);
  }
});

test('OTP is invalidated after 5 failed verification attempts', async () => {
  __resetMemoryAuthStateForTests();
  const { server, baseUrl } = await startTestServer();

  try {
    const issued = await issuePasswordResetOtp('test-admin@example.test');
    const wrongCode = issued.otp === '111111' ? '222222' : '111111';

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await jsonRequest(baseUrl, '/api/auth/verify-otp', {
        method: 'POST',
        body: { email: 'test-admin@example.test', otp: wrongCode },
      });
      assert.equal(res.status, 400);
    }

    // Even the real OTP must now be rejected after max attempts
    const validAfterLockout = await jsonRequest(baseUrl, '/api/auth/verify-otp', {
      method: 'POST',
      body: { email: 'test-admin@example.test', otp: issued.otp },
    });
    assert.equal(validAfterLockout.status, 400);
  } finally {
    await stopTestServer(server);
  }
});

test('POST /api/auth/forgot-password delivers via console fallback in non-production and enforces cooldown', async () => {
  __resetMemoryAuthStateForTests();
  const { server, baseUrl } = await startTestServer();

  try {
    const firstReq = await jsonRequest(baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'test-admin@example.test' },
    });
    assert.equal(firstReq.status, 200);
    assert.equal(firstReq.data.success, true);
    assert.equal(firstReq.data.expiresInMinutes, 5);

    const immediateRetry = await jsonRequest(baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'test-admin@example.test' },
    });
    assert.equal(immediateRetry.status, 429);
  } finally {
    await stopTestServer(server);
  }
});
