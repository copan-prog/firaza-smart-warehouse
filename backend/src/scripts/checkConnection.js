import { isDatabaseConfigured } from '../config/env.js';
import { checkDatabaseHealth, pool } from '../config/db.js';

async function main() {
  if (!isDatabaseConfigured()) {
    console.error(
      'DATABASE_URL belum diatur. Isi DATABASE_URL PostgreSQL di backend/.env atau .env root.',
    );
    process.exitCode = 1;
    return;
  }

  try {
    const health = await checkDatabaseHealth();
    if (health.status !== 'connected') {
      console.error('Koneksi PostgreSQL gagal:', health.error);
      process.exitCode = 1;
      return;
    }

    const tablesResult = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);
    const viewsResult = await pool.query(`
      SELECT table_name
      FROM information_schema.views
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);

    console.log('KONEKSI POSTGRESQL TERHUBUNG:');
    console.log(`  Database  : ${health.database}`);
    console.log(`  Server    : ${health.server_time}`);
    console.log(`  Tabel     : ${tablesResult.rows.map((r) => r.table_name).join(', ') || '(kosong)'}`);
    console.log(`  Views     : ${viewsResult.rows.map((r) => r.table_name).join(', ') || '(kosong)'}`);
  } finally {
    if (pool) {
      await pool.end();
    }
  }
}

main();
