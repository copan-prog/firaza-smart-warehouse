import app from './app.js';
import { checkDatabaseHealth, pool } from './config/db.js';
import { env, isDatabaseConfigured } from './config/env.js';
import { getEmailServiceStartupSummary } from './services/emailService.js';

const server = app.listen(env.port, async () => {
  console.log(`Firaza Backend berjalan di http://localhost:${env.port}`);
  console.log(`CORS origin: ${env.corsOrigins.join(', ')}`);

  const emailStatus = getEmailServiceStartupSummary();
  if (emailStatus.status === 'smtp_configured') {
    console.log(`[email] SMTP aktif (${emailStatus.host}:${emailStatus.port})`);
  } else {
    console.log(
      `[email] Mode ${emailStatus.status} — isi SMTP_HOST, SMTP_USER, SMTP_PASS di backend/.env untuk kirim OTP ke email nyata.`,
    );
  }

  if (!isDatabaseConfigured()) {
    console.warn(
      '[db] DATABASE_URL belum dikonfigurasi. Isi DATABASE_URL di backend/.env atau .env root untuk menghubungkan PostgreSQL Neon.',
    );
    return;
  }

  const health = await checkDatabaseHealth();
  if (health.status === 'connected') {
    console.log(`[db] Terhubung ke PostgreSQL: ${health.database}`);
  } else {
    console.warn(`[db] Gagal terhubung ke PostgreSQL: ${health.error}`);
  }
});

function shutdown(signal) {
  console.log(`\nMenerima ${signal}, menutup server...`);
  server.close(async () => {
    if (pool) {
      await pool.end().catch(() => {});
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
