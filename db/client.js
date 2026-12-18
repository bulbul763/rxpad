/**
 * db/client.js
 * SQLite database initialization and schema management using @libsql/client.
 * Each user account represents an isolated tenant (with role = 'user' or 'admin').
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@libsql/client');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DEFAULT_DB_PATH = path.join(DATA_DIR, 'rxpad.db');

let _client = null;
let _initPromise = null;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

function createSlug(base) {
  const clean = String(base || 'clinic')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'tenant';
  return `${clean}-${crypto.randomBytes(3).toString('hex')}`;
}

function getDatabaseConfig() {
  const rawUrl = (process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  if (isVercel && (!rawUrl || rawUrl.startsWith('file:'))) {
    throw new Error('Turso database is required on Vercel. Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Vercel Project Environment Variables.');
  }
  const dbUrl = rawUrl || `file:${DEFAULT_DB_PATH.replace(/\\/g, '/')}`;
  const authToken = (process.env.TURSO_AUTH_TOKEN || process.env.DATABASE_AUTH_TOKEN || '').trim() || undefined;
  const isLocalFile = dbUrl.startsWith('file:');
  return { dbUrl, authToken, isLocalFile };
}

function getDbClient() {
  if (_client) return _client;

  const { dbUrl, authToken, isLocalFile } = getDatabaseConfig();
  if (isLocalFile) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } else if (!authToken) {
    console.warn('[RxPad] Remote Turso/libSQL URL configured without TURSO_AUTH_TOKEN / DATABASE_AUTH_TOKEN.');
  }

  _client = createClient({
    url: dbUrl,
    authToken
  });

  return _client;
}

async function initDatabase() {
  if (_initPromise) return _initPromise;
  _initPromise = (async () => {
    const db = getDbClient();
    const { dbUrl, isLocalFile } = getDatabaseConfig();

    if (isLocalFile) {
      await db.execute('PRAGMA journal_mode = WAL');
      await db.execute('PRAGMA foreign_keys = ON');
    } else {
      try { await db.execute('PRAGMA foreign_keys = ON'); } catch {}
    }

    console.log(`[RxPad] Database mode: ${isLocalFile ? 'Local SQLite' : 'Turso / libSQL'} (${dbUrl.split('?')[0]})`);

    await db.executeMultiple(`
      CREATE TABLE IF NOT EXISTS tenants (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        full_name TEXT NOT NULL,
        clinic_name TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        reg_number TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'admin')),
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'active', 'suspended')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_login_at TEXT
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        acting_as_tenant_id TEXT,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        ip TEXT DEFAULT '',
        user_agent TEXT DEFAULT '',
        FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
        FOREIGN KEY (acting_as_tenant_id) REFERENCES tenants(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS patients (
        tenant_id TEXT NOT NULL,
        id TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        data TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (tenant_id, id),
        FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_patients_tenant_name ON patients(tenant_id, name);
      CREATE INDEX IF NOT EXISTS idx_patients_tenant_phone ON patients(tenant_id, phone);

      CREATE TABLE IF NOT EXISTS prescriptions (
        tenant_id TEXT NOT NULL,
        id TEXT NOT NULL,
        patient_id TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (tenant_id, id),
        FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_prescriptions_tenant_patient ON prescriptions(tenant_id, patient_id);
      CREATE INDEX IF NOT EXISTS idx_prescriptions_tenant_created ON prescriptions(tenant_id, created_at);

      CREATE TABLE IF NOT EXISTS tenant_kv (
        tenant_id TEXT NOT NULL,
        store TEXT NOT NULL,
        item_key TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (tenant_id, store, item_key),
        FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_tenant_kv_store ON tenant_kv(tenant_id, store);

      CREATE TABLE IF NOT EXISTS daily_sequences (
        tenant_id TEXT NOT NULL,
        seq_key TEXT NOT NULL,
        last_val INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (tenant_id, seq_key),
        FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS rx_shares (
        token TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        rx_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        revoked_at TEXT,
        FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_rx_shares_tenant_rx ON rx_shares(tenant_id, rx_id);

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_tenant_id TEXT,
        target_tenant_id TEXT,
        action TEXT NOT NULL,
        details TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

      CREATE TABLE IF NOT EXISTS contact_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        subject TEXT NOT NULL DEFAULT '',
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'in_progress', 'resolved', 'archived')),
        admin_note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS platform_settings (
        key TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    // Safe column migrations for existing contact_messages tables
    for (const alterSql of [
      "ALTER TABLE contact_messages ADD COLUMN status TEXT NOT NULL DEFAULT 'new'",
      "ALTER TABLE contact_messages ADD COLUMN admin_note TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE contact_messages ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''"
    ]) {
      try { await db.execute(alterSql); } catch {}
    }

    // Migrate existing tenants table CHECK constraint to allow 'pending' status
    const tDef = await db.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tenants' LIMIT 1");
    if (tDef.rows.length > 0 && !String(tDef.rows[0].sql || '').includes("'pending'")) {
      await db.executeMultiple(`
        PRAGMA foreign_keys = OFF;
        CREATE TABLE tenants_new (
          id TEXT PRIMARY KEY,
          slug TEXT UNIQUE NOT NULL,
          email TEXT UNIQUE NOT NULL,
          full_name TEXT NOT NULL,
          clinic_name TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          reg_number TEXT NOT NULL DEFAULT '',
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'admin')),
          status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'active', 'suspended')),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          last_login_at TEXT
        );
        INSERT INTO tenants_new SELECT id, slug, email, full_name, clinic_name, phone, reg_number, password_hash, role, status, created_at, updated_at, last_login_at FROM tenants;
        DROP TABLE tenants;
        ALTER TABLE tenants_new RENAME TO tenants;
        PRAGMA foreign_keys = ON;
      `);
    }

    await seedPlatformDefaults(db);
    await seedAdminIfMissing(db);
    return db;
  })();

  return _initPromise;
}

const DEFAULT_CONTACT_INFO = {
  heading: 'Questions, clinic onboarding, or feedback?',
  subheading: 'Send us a message and we will get back to you as soon as possible.',
  intro: "Whether you are setting up RxPad for your personal chamber, requesting a feature, or reporting an issue, we'd love to hear from you.",
  supportEmail: 'support@rxpad.local',
  supportPhone: '',
  officeAddress: 'Dhaka, Bangladesh',
  supportHours: 'Saturday – Thursday · 9:00 AM – 8:00 PM',
  creatorName: 'Dr. Bulbul Ahmed'
};

async function seedPlatformDefaults(db) {
  await db.execute({
    sql: `INSERT OR IGNORE INTO platform_settings (key, data, updated_at)
          VALUES ('contact_page', ?, ?)`,
    args: [JSON.stringify(DEFAULT_CONTACT_INFO), new Date().toISOString()]
  });
}

async function seedAdminIfMissing(db) {
  const existingAdmin = await db.execute({
    sql: "SELECT id, email FROM tenants WHERE role = 'admin' LIMIT 1",
    args: []
  });
  if (existingAdmin.rows.length > 0) return;

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@rxpad.local').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@12345';
  const now = new Date().toISOString();
  const adminId = `tn_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  await db.execute({
    sql: `INSERT INTO tenants (id, slug, email, full_name, clinic_name, phone, reg_number, password_hash, role, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, '', '', ?, 'admin', 'active', ?, ?)`,
    args: [
      adminId,
      'platform-admin',
      adminEmail,
      'Platform Administrator',
      'RxPad Central Administration',
      hashPassword(adminPassword),
      now,
      now
    ]
  });

  await seedTenantDefaults(db, adminId, {
    name: 'Platform Administrator',
    clinicName: 'RxPad Central Administration',
    email: adminEmail
  });

  await writeAuditLog(db, adminId, adminId, 'admin.seeded', `Default admin account created (${adminEmail})`);
  console.log(`[RxPad] Seeded default Admin account -> Email: ${adminEmail} | Password: ${adminPassword}`);
}

async function seedTenantDefaults(db, tenantId, profile = {}) {
  const now = new Date().toISOString();
  const initialSettings = {
    key: 'app',
    value: {
      doctorProfile: {
        name: profile.name || '',
        qualifications: '',
        specialization: '',
        regNumber: profile.regNumber || '',
        clinicName: profile.clinicName || '',
        clinicAddress: '',
        phone: profile.phone || '',
        email: profile.email || '',
        website: '',
        availability: '',
        logo: '',
        signature: '',
        showLogo: true,
        showSignature: true
      }
    }
  };

  await db.execute({
    sql: `INSERT OR IGNORE INTO tenant_kv (tenant_id, store, item_key, data, updated_at)
          VALUES (?, 'settings', 'app', ?, ?)`,
    args: [tenantId, JSON.stringify(initialSettings), now]
  });
}

async function writeAuditLog(db, actorTenantId, targetTenantId, action, details = '') {
  try {
    await db.execute({
      sql: `INSERT INTO audit_logs (actor_tenant_id, target_tenant_id, action, details, created_at)
            VALUES (?, ?, ?, ?, ?)`,
      args: [actorTenantId || null, targetTenantId || null, action, String(details || ''), new Date().toISOString()]
    });
  } catch (err) {
    console.error('[RxPad] Failed to write audit log:', err.message);
  }
}

module.exports = {
  DEFAULT_CONTACT_INFO,
  getDatabaseConfig,
  getDbClient,
  initDatabase,
  hashPassword,
  verifyPassword,
  createSlug,
  seedTenantDefaults,
  writeAuditLog
};
