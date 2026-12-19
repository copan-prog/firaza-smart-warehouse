import pg from 'pg';
import { env, isDatabaseConfigured } from './env.js';
import { ApiError } from '../utils/errors.js';

const { Pool, types } = pg;

// Ensure BIGINT/NUMERIC aggregates return JS numbers safely when within integer range
types.setTypeParser(types.builtins.INT8, (val) => Number(val));

function resolveSslConfig(connectionString) {
  if (env.dbSsl === 'false') return false;
  if (env.dbSsl === 'true') return { rejectUnauthorized: false };
  if (/sslmode=require/i.test(connectionString) || /neon\.tech/i.test(connectionString)) {
    return { rejectUnauthorized: false };
  }
  return false;
}

export const pool = isDatabaseConfigured()
  ? new Pool({
      connectionString: env.databaseUrl,
      ssl: resolveSslConfig(env.databaseUrl),
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    })
  : null;

if (pool) {
  pool.on('error', (err) => {
    console.error('[db] Unexpected idle client error:', err.message);
  });
}

export function requirePool() {
  if (!pool) {
    throw new ApiError(
      'DATABASE_URL belum diatur. Isi DATABASE_URL PostgreSQL di backend/.env atau .env root.',
      503,
    );
  }
  return pool;
}

export async function query(text, params = []) {
  return requirePool().query(text, params);
}

export async function withTransaction(callback) {
  const client = await requirePool().connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL TIME ZONE 'Asia/Jakarta'`);
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function checkDatabaseHealth() {
  if (!pool) {
    return { status: 'unconfigured' };
  }
  try {
    const result = await pool.query('SELECT current_database() AS database, NOW() AS server_time');
    return {
      status: 'connected',
      database: result.rows[0]?.database,
      server_time: result.rows[0]?.server_time,
    };
  } catch (error) {
    return {
      status: 'disconnected',
      error: error.message,
    };
  }
}
