import type { Handler } from '@netlify/functions';
import { ensureSchema, getSql, hasDatabaseUrl, jsonResponse } from './_db';

export const handler: Handler = async () => {
  if (!hasDatabaseUrl()) {
    return jsonResponse(200, {
      ok: true,
      mode: 'local_only',
      databaseConnected: false,
      message: 'DATABASE_URL not configured. Running in local IndexedDB mode.',
      serverTime: new Date().toISOString(),
    });
  }

  try {
    await ensureSchema();
    const sql = getSql();
    await sql`SELECT 1 AS ok`;
    return jsonResponse(200, {
      ok: true,
      mode: 'neon',
      databaseConnected: true,
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Health check failed', error);
    return jsonResponse(500, {
      ok: false,
      mode: 'neon',
      databaseConnected: false,
      error: 'Database connection failed',
    });
  }
};
