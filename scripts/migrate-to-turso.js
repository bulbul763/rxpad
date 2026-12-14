/**
 * scripts/migrate-to-turso.js
 * Copies existing local SQLite data (./data/rxpad.db) into your remote Turso database.
 * Usage:
 *   1. Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env
 *   2. Run: npm run migrate:turso
 */

const fs = require('fs');
const path = require('path');
const { createClient } = require('@libsql/client');
const { initDatabase } = require('../db/client');

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(__dirname, '..', '.env'));

async function main() {
  const localPath = path.join(__dirname, '..', 'data', 'rxpad.db');
  if (!fs.existsSync(localPath)) {
    console.error(`[Migrate] Local SQLite file not found at ${localPath}`);
    process.exit(1);
  }

  const remoteUrl = (process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  const remoteToken = (process.env.TURSO_AUTH_TOKEN || process.env.DATABASE_AUTH_TOKEN || '').trim();

  if (!remoteUrl || remoteUrl.startsWith('file:')) {
    console.error('[Migrate] Set a remote TURSO_DATABASE_URL (e.g. libsql://your-db.turso.io) and TURSO_AUTH_TOKEN in .env first.');
    process.exit(1);
  }

  console.log(`[Migrate] Initializing schema on Turso (${remoteUrl})...`);
  const remote = await initDatabase();

  const local = createClient({
    url: `file:${localPath.replace(/\\/g, '/')}`
  });

  const copyTable = async (table, selectSql, upsertSql, mapArgs) => {
    const res = await local.execute({ sql: selectSql, args: [] });
    if (res.rows.length === 0) {
      console.log(`[Migrate] ${table}: 0 rows (skipped)`);
      return;
    }
    const chunkSize = 50;
    for (let i = 0; i < res.rows.length; i += chunkSize) {
      const batch = res.rows.slice(i, i + chunkSize).map((r) => ({
        sql: upsertSql,
        args: mapArgs(r)
      }));
      await remote.batch(batch, 'write');
    }
    console.log(`[Migrate] ${table}: migrated ${res.rows.length} row(s)`);
  };

  await copyTable(
    'tenants',
    'SELECT * FROM tenants',
    `INSERT INTO tenants (id, slug, email, full_name, clinic_name, phone, reg_number, password_hash, role, status, created_at, updated_at, last_login_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       slug = excluded.slug, email = excluded.email, full_name = excluded.full_name,
       clinic_name = excluded.clinic_name, phone = excluded.phone, reg_number = excluded.reg_number,
       password_hash = excluded.password_hash, role = excluded.role, status = excluded.status,
       updated_at = excluded.updated_at, last_login_at = excluded.last_login_at`,
    (r) => [r.id, r.slug, r.email, r.full_name, r.clinic_name, r.phone, r.reg_number, r.password_hash, r.role, r.status, r.created_at, r.updated_at, r.last_login_at]
  );

  await copyTable(
    'patients',
    'SELECT * FROM patients',
    `INSERT INTO patients (tenant_id, id, name, phone, data, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(tenant_id, id) DO UPDATE SET
       name = excluded.name, phone = excluded.phone, data = excluded.data, updated_at = excluded.updated_at`,
    (r) => [r.tenant_id, r.id, r.name, r.phone, r.data, r.created_at, r.updated_at]
  );

  await copyTable(
    'prescriptions',
    'SELECT * FROM prescriptions',
    `INSERT INTO prescriptions (tenant_id, id, patient_id, created_at, updated_at, data)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(tenant_id, id) DO UPDATE SET
       patient_id = excluded.patient_id, data = excluded.data, updated_at = excluded.updated_at`,
    (r) => [r.tenant_id, r.id, r.patient_id, r.created_at, r.updated_at, r.data]
  );

  await copyTable(
    'tenant_kv',
    'SELECT * FROM tenant_kv',
    `INSERT INTO tenant_kv (tenant_id, store, item_key, data, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(tenant_id, store, item_key) DO UPDATE SET
       data = excluded.data, updated_at = excluded.updated_at`,
    (r) => [r.tenant_id, r.store, r.item_key, r.data, r.updated_at]
  );

  await copyTable(
    'daily_sequences',
    'SELECT * FROM daily_sequences',
    `INSERT INTO daily_sequences (tenant_id, seq_key, last_val)
     VALUES (?, ?, ?)
     ON CONFLICT(tenant_id, seq_key) DO UPDATE SET
       last_val = CASE WHEN excluded.last_val > daily_sequences.last_val THEN excluded.last_val ELSE daily_sequences.last_val END`,
    (r) => [r.tenant_id, r.seq_key, r.last_val]
  );

  await copyTable(
    'rx_shares',
    'SELECT * FROM rx_shares',
    `INSERT INTO rx_shares (token, tenant_id, rx_id, created_at, revoked_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(token) DO UPDATE SET revoked_at = excluded.revoked_at`,
    (r) => [r.token, r.tenant_id, r.rx_id, r.created_at, r.revoked_at]
  );

  await copyTable(
    'audit_logs',
    'SELECT * FROM audit_logs',
    `INSERT OR IGNORE INTO audit_logs (id, actor_tenant_id, target_tenant_id, action, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    (r) => [r.id, r.actor_tenant_id, r.target_tenant_id, r.action, r.details, r.created_at]
  );

  local.close();
  if (typeof remote.close === 'function') remote.close();
  console.log('[Migrate] Local SQLite data successfully migrated to Turso!');
}

main().catch((err) => {
  console.error('[Migrate] Failed:', err);
  process.exit(1);
});
