import fs from 'node:fs';
import { SCHEMA_PATH, isDatabaseConfigured } from '../config/env.js';
import { pool, requirePool } from '../config/db.js';

const EXPECTED_TABLES = [
  'ai_predictions_log',
  'items',
  'product_packaging_map',
  'stock_movements',
  'stock_opname',
];
const EXPECTED_VIEWS = ['v_item_features_live', 'v_packaging_bottleneck'];

async function main() {
  if (!isDatabaseConfigured()) {
    console.error(
      'DATABASE_URL belum diatur.\n' +
        '1. Isi DATABASE_URL PostgreSQL Neon di backend/.env atau .env root.\n' +
        '2. Jalankan ulang: npm run db:schema',
    );
    process.exitCode = 1;
    return;
  }

  if (!fs.existsSync(SCHEMA_PATH)) {
    console.error(`File schema tidak ditemukan: ${SCHEMA_PATH}`);
    process.exitCode = 1;
    return;
  }

  const sql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  const dbPool = requirePool();

  try {
    await dbPool.query(sql);

    const info = await dbPool.query(
      'SELECT current_database() AS db_name, current_user AS db_user, version() AS pg_version',
    );
    const tablesResult = await dbPool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);
    const viewsResult = await dbPool.query(`
      SELECT table_name
      FROM information_schema.views
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);

    const tables = tablesResult.rows.map((r) => r.table_name);
    const views = viewsResult.rows.map((r) => r.table_name);
    const { db_name, db_user, pg_version } = info.rows[0];

    console.log('SKEMA BERHASIL DITERAPKAN & TERVERIFIKASI:');
    console.log(`  Schema     : ${SCHEMA_PATH}`);
    console.log(`  Database   : ${db_name} (user: ${db_user})`);
    console.log(`  PostgreSQL : ${pg_version.split(',')[0]}`);
    console.log(`  Tabel (${tables.length})  : ${tables.join(', ')}`);
    console.log(`  Views (${views.length})  : ${views.join(', ')}`);

    const missingTables = EXPECTED_TABLES.filter((t) => !tables.includes(t));
    const missingViews = EXPECTED_VIEWS.filter((v) => !views.includes(v));
    if (missingTables.length > 0 || missingViews.length > 0) {
      console.warn('Peringatan: objek schema belum lengkap:', { missingTables, missingViews });
      process.exitCode = 1;
    }
  } catch (error) {
    console.error('Gagal menerapkan schema.sql:', error.message);
    process.exitCode = 1;
  } finally {
    if (pool) {
      await pool.end();
    }
  }
}

main();
