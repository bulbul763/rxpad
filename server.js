/**
 * server.js
 * Node.js HTTP server + @libsql/client SQLite backend for multi-tenant RxPad.
 * Each user account is an isolated tenant; admin accounts manage all tenants.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const QRCode = require('qrcode');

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

loadEnvFile(path.join(__dirname, '.env'));

const {
  DEFAULT_CONTACT_INFO,
  getDbClient,
  initDatabase,
  hashPassword,
  verifyPassword,
  createSlug,
  seedTenantDefaults,
  writeAuditLog
} = require('./db/client');

const {
  setSessionCookie,
  clearSessionCookie,
  createSession,
  deleteSession,
  sanitizeTenantRow,
  getSessionContext
} = require('./lib/auth');

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = __dirname;
const MAX_BODY_BYTES = 25 * 1024 * 1024; // 25 MB for backups / base64 logos & signatures

const KV_STORES = new Set([
  'medicines',
  'investigations',
  'adviceTemplates',
  'oeTemplates',
  'myItems',
  'treatmentTemplates',
  'medicinePreferences',
  'settings'
]);

const AUTO_INC_STORES = new Set([
  'medicines',
  'investigations',
  'adviceTemplates',
  'oeTemplates',
  'myItems',
  'treatmentTemplates'
]);

const ALL_STORES = new Set(['patients', 'prescriptions', ...KV_STORES]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

function sendFile(res, filePath, extraHeaders = {}) {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      ...extraHeaders
    });
    res.end(content);
  });
}

function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return Promise.resolve(req.body);
    }
    if (typeof req.body === 'string') {
      try {
        return Promise.resolve(req.body ? JSON.parse(req.body) : {});
      } catch {
        return Promise.reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        const raw = req.body.toString('utf8');
        return Promise.resolve(raw ? JSON.parse(raw) : {});
      } catch {
        return Promise.reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    }
  }
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

async function allocateStoreIds(db, tenantId, store, count) {
  const seqKey = `autoinc_${store}`;
  const res = await db.execute({
    sql: 'SELECT last_val FROM daily_sequences WHERE tenant_id = ? AND seq_key = ?',
    args: [tenantId, seqKey]
  });
  const current = res.rows.length ? Number(res.rows[0].last_val) : 0;
  const nextLast = current + count;
  await db.execute({
    sql: `INSERT INTO daily_sequences (tenant_id, seq_key, last_val)
          VALUES (?, ?, ?)
          ON CONFLICT(tenant_id, seq_key) DO UPDATE SET last_val = excluded.last_val`,
    args: [tenantId, seqKey, nextLast]
  });
  const ids = [];
  for (let i = 1; i <= count; i++) ids.push(current + i);
  return ids;
}

async function ensureAutoIncCounterAbove(db, tenantId, store, numericId) {
  if (!Number.isFinite(numericId) || numericId <= 0) return;
  const seqKey = `autoinc_${store}`;
  await db.execute({
    sql: `INSERT INTO daily_sequences (tenant_id, seq_key, last_val)
          VALUES (?, ?, ?)
          ON CONFLICT(tenant_id, seq_key) DO UPDATE SET
            last_val = CASE WHEN excluded.last_val > daily_sequences.last_val THEN excluded.last_val ELSE daily_sequences.last_val END`,
    args: [tenantId, seqKey, Math.floor(numericId)]
  });
}

function getKeyField(store) {
  if (store === 'settings' || store === 'medicinePreferences') return 'key';
  return 'id';
}

async function putStoreItems(db, tenantId, store, items) {
  if (!ALL_STORES.has(store)) {
    throw Object.assign(new Error(`Unknown store: ${store}`), { statusCode: 400 });
  }
  const now = new Date().toISOString();

  if (store === 'patients') {
    const stmts = [];
    const keys = [];
    for (const item of items) {
      if (!item || !item.id) continue;
      const key = String(item.id);
      keys.push(key);
      stmts.push({
        sql: `INSERT INTO patients (tenant_id, id, name, phone, data, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(tenant_id, id) DO UPDATE SET
                name = excluded.name,
                phone = excluded.phone,
                data = excluded.data,
                updated_at = excluded.updated_at`,
        args: [
          tenantId,
          key,
          String(item.name || ''),
          String(item.phone || ''),
          JSON.stringify(item),
          item.createdAt || now,
          item.updatedAt || now
        ]
      });
    }
    if (stmts.length) await db.batch(stmts, 'write');
    return keys;
  }

  if (store === 'prescriptions') {
    const stmts = [];
    const keys = [];
    for (const item of items) {
      if (!item || !item.id) continue;
      const key = String(item.id);
      keys.push(key);
      stmts.push({
        sql: `INSERT INTO prescriptions (tenant_id, id, patient_id, created_at, updated_at, data)
              VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(tenant_id, id) DO UPDATE SET
                patient_id = excluded.patient_id,
                data = excluded.data,
                updated_at = excluded.updated_at`,
        args: [
          tenantId,
          key,
          String(item.patientId || ''),
          item.createdAt || now,
          item.updatedAt || now,
          JSON.stringify(item)
        ]
      });
    }
    if (stmts.length) await db.batch(stmts, 'write');
    return keys;
  }

  // KV stores
  const keyField = getKeyField(store);
  const missingCount = AUTO_INC_STORES.has(store)
    ? items.filter((it) => it && (it[keyField] === undefined || it[keyField] === null || it[keyField] === '')).length
    : 0;
  const allocated = missingCount > 0 ? await allocateStoreIds(db, tenantId, store, missingCount) : [];
  let allocIdx = 0;

  const stmts = [];
  const assignedKeys = [];
  let maxNumericId = 0;

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = { ...rawItem };
    let keyVal = item[keyField];
    if (keyVal === undefined || keyVal === null || keyVal === '') {
      if (!AUTO_INC_STORES.has(store)) continue;
      keyVal = allocated[allocIdx++];
      item[keyField] = keyVal;
    } else if (AUTO_INC_STORES.has(store) && typeof keyVal === 'number') {
      if (keyVal > maxNumericId) maxNumericId = keyVal;
    }

    assignedKeys.push(keyVal);
    stmts.push({
      sql: `INSERT INTO tenant_kv (tenant_id, store, item_key, data, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(tenant_id, store, item_key) DO UPDATE SET
              data = excluded.data,
              updated_at = excluded.updated_at`,
      args: [tenantId, store, String(keyVal), JSON.stringify(item), now]
    });
  }

  if (stmts.length) await db.batch(stmts, 'write');
  if (maxNumericId > 0) await ensureAutoIncCounterAbove(db, tenantId, store, maxNumericId);
  return assignedKeys;
}

async function requireAuthApi(req, res) {
  const ctx = await getSessionContext(req);
  if (!ctx) {
    sendJson(res, 401, { error: 'Authentication required' });
    return null;
  }
  if (ctx.suspended) {
    clearSessionCookie(res, req);
    sendJson(res, 403, { error: 'Your tenant account has been suspended by an administrator.' });
    return null;
  }
  if (ctx.pending) {
    sendJson(res, 403, { error: 'Your account is pending administrator approval. Please wait until an admin confirms your profile.', pending: true });
    return null;
  }
  return ctx;
}

async function requireAdminApi(req, res) {
  const ctx = await requireAuthApi(req, res);
  if (!ctx) return null;
  if (ctx.user.role !== 'admin') {
    sendJson(res, 403, { error: 'Administrator privileges required' });
    return null;
  }
  return ctx;
}

function getBaseUrl(req) {
  const configured = (process.env.BASE_URL || process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

async function handleApi(req, res, pathname) {
  const db = getDbClient();
  const method = req.method.toUpperCase();

  // ---------------- AUTH ROUTES ----------------
  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await readJsonBody(req);
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const clinicName = String(body.clinicName || '').trim();
    const phone = String(body.phone || '').trim();
    const regNumber = String(body.regNumber || '').trim();

    if (!fullName) return sendJson(res, 400, { error: 'Full name is required.' });
    if (!isValidEmail(email)) return sendJson(res, 400, { error: 'A valid email address is required.' });
    if (password.length < 6) return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });

    const existing = await db.execute({ sql: 'SELECT id FROM tenants WHERE email = ?', args: [email] });
    if (existing.rows.length > 0) {
      return sendJson(res, 409, { error: 'An account with this email already exists.' });
    }

    const tenantId = `tn_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const slug = createSlug(clinicName || fullName);
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO tenants (id, slug, email, full_name, clinic_name, phone, reg_number, password_hash, role, status, created_at, updated_at, last_login_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'user', 'pending', ?, ?, ?)`,
      args: [tenantId, slug, email, fullName, clinicName, phone, regNumber, hashPassword(password), now, now, now]
    });

    await seedTenantDefaults(db, tenantId, {
      name: fullName,
      clinicName,
      phone,
      regNumber,
      email
    });

    await writeAuditLog(db, tenantId, tenantId, 'tenant.registered', `New tenant registered (pending admin approval): ${email}`);

    const token = await createSession(tenantId, req);
    setSessionCookie(res, token, req);

    const createdRes = await db.execute({ sql: 'SELECT * FROM tenants WHERE id = ?', args: [tenantId] });
    return sendJson(res, 201, {
      user: sanitizeTenantRow(createdRes.rows[0]),
      pending: true,
      redirectTo: '/pending'
    });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!email || !password) {
      return sendJson(res, 400, { error: 'Email and password are required.' });
    }

    const resRow = await db.execute({ sql: 'SELECT * FROM tenants WHERE email = ? LIMIT 1', args: [email] });
    if (resRow.rows.length === 0) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }

    const tenant = resRow.rows[0];
    if (!verifyPassword(password, tenant.password_hash)) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }

    if (tenant.status === 'suspended') {
      return sendJson(res, 403, { error: 'This tenant account is suspended. Contact your administrator.' });
    }

    const now = new Date().toISOString();
    await db.execute({
      sql: 'UPDATE tenants SET last_login_at = ?, updated_at = ? WHERE id = ?',
      args: [now, now, tenant.id]
    });
    await writeAuditLog(db, tenant.id, tenant.id, 'tenant.login', `Signed in (${tenant.status}): ${tenant.email}`);

    const token = await createSession(tenant.id, req);
    setSessionCookie(res, token, req);

    const user = sanitizeTenantRow({ ...tenant, last_login_at: now });
    if (tenant.status === 'pending') {
      return sendJson(res, 200, {
        user,
        pending: true,
        redirectTo: '/pending'
      });
    }

    return sendJson(res, 200, {
      user,
      pending: false,
      redirectTo: user.role === 'admin' ? '/admin' : '/rx'
    });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const ctx = await getSessionContext(req);
    if (ctx && ctx.token) {
      await deleteSession(ctx.token);
      if (ctx.user) {
        await writeAuditLog(db, ctx.user.id, ctx.user.id, 'tenant.logout', `Signed out: ${ctx.user.email}`);
      }
    }
    clearSessionCookie(res, req);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const ctx = await getSessionContext(req);
    if (!ctx) return sendJson(res, 200, { authenticated: false });
    if (ctx.suspended) {
      clearSessionCookie(res, req);
      return sendJson(res, 200, { authenticated: false, suspended: true });
    }
    if (ctx.pending) {
      return sendJson(res, 200, {
        authenticated: true,
        pending: true,
        user: ctx.user
      });
    }
    return sendJson(res, 200, {
      authenticated: true,
      pending: false,
      user: ctx.user,
      effectiveTenant: ctx.effectiveTenant,
      impersonating: ctx.impersonating
    });
  }

  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const ctx = await requireAuthApi(req, res);
    if (!ctx) return;
    const body = await readJsonBody(req);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 6) {
      return sendJson(res, 400, { error: 'New password must be at least 6 characters.' });
    }
    const rowRes = await db.execute({ sql: 'SELECT password_hash FROM tenants WHERE id = ?', args: [ctx.user.id] });
    if (!rowRes.rows.length || !verifyPassword(currentPassword, rowRes.rows[0].password_hash)) {
      return sendJson(res, 401, { error: 'Current password is incorrect.' });
    }
    await db.execute({
      sql: 'UPDATE tenants SET password_hash = ?, updated_at = ? WHERE id = ?',
      args: [hashPassword(newPassword), new Date().toISOString(), ctx.user.id]
    });
    await writeAuditLog(db, ctx.user.id, ctx.user.id, 'tenant.password_changed', 'User changed own password');
    return sendJson(res, 200, { ok: true });
  }

  // ---------------- TENANT DB ROUTES ----------------
  if (pathname === '/api/db/bootstrap' && method === 'GET') {
    const ctx = await requireAuthApi(req, res);
    if (!ctx) return;
    const tid = ctx.effectiveTenantId;

    const [patientsRes, rxRes, kvRes] = await Promise.all([
      db.execute({ sql: 'SELECT data FROM patients WHERE tenant_id = ?', args: [tid] }),
      db.execute({ sql: 'SELECT data FROM prescriptions WHERE tenant_id = ?', args: [tid] }),
      db.execute({ sql: 'SELECT store, data FROM tenant_kv WHERE tenant_id = ?', args: [tid] })
    ]);

    const stores = {
      patients: patientsRes.rows.map((r) => JSON.parse(r.data)),
      prescriptions: rxRes.rows.map((r) => JSON.parse(r.data)),
      medicines: [],
      investigations: [],
      adviceTemplates: [],
      oeTemplates: [],
      myItems: [],
      treatmentTemplates: [],
      medicinePreferences: [],
      settings: []
    };

    for (const r of kvRes.rows) {
      if (stores[r.store]) {
        stores[r.store].push(JSON.parse(r.data));
      }
    }

    return sendJson(res, 200, {
      tenant: ctx.effectiveTenant,
      user: ctx.user,
      impersonating: ctx.impersonating,
      stores
    });
  }

  if (pathname.startsWith('/api/db/generate-id/') && method === 'POST') {
    const ctx = await requireAuthApi(req, res);
    if (!ctx) return;
    const prefix = pathname.split('/').pop();
    if (prefix !== 'PT' && prefix !== 'RX') {
      return sendJson(res, 400, { error: 'Invalid ID prefix' });
    }
    const tid = ctx.effectiveTenantId;
    const table = prefix === 'PT' ? 'patients' : 'prescriptions';
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const datePart = `${y}${m}${d}`;
    const key = `${prefix}-${datePart}`;

    const seqRes = await db.execute({
      sql: 'SELECT last_val FROM daily_sequences WHERE tenant_id = ? AND seq_key = ?',
      args: [tid, key]
    });
    let next = seqRes.rows.length ? Number(seqRes.rows[0].last_val) + 1 : 1;

    let candidate;
    while (true) {
      candidate = `${key}-${String(next).padStart(4, '0')}`;
      const existRes = await db.execute({
        sql: `SELECT id FROM ${table} WHERE tenant_id = ? AND id = ? LIMIT 1`,
        args: [tid, candidate]
      });
      if (existRes.rows.length === 0) break;
      next += 1;
    }

    await db.execute({
      sql: `INSERT INTO daily_sequences (tenant_id, seq_key, last_val)
            VALUES (?, ?, ?)
            ON CONFLICT(tenant_id, seq_key) DO UPDATE SET last_val = excluded.last_val`,
      args: [tid, key, next]
    });

    return sendJson(res, 200, { id: candidate });
  }

  // ---------------- PUBLIC SHARE API ----------------
  const publicShareMatch = pathname.match(/^\/api\/public\/share\/([a-zA-Z0-9_-]+)$/);
  if (publicShareMatch && method === 'GET') {
    const token = publicShareMatch[1];
    const shareRes = await db.execute({
      sql: 'SELECT token, tenant_id, rx_id, created_at FROM rx_shares WHERE token = ? AND revoked_at IS NULL LIMIT 1',
      args: [token]
    });
    if (shareRes.rows.length === 0) {
      return sendJson(res, 404, { error: 'Shared prescription not found or link has expired.' });
    }
    const shareRow = shareRes.rows[0];
    const rxRes = await db.execute({
      sql: 'SELECT data FROM prescriptions WHERE tenant_id = ? AND id = ? LIMIT 1',
      args: [shareRow.tenant_id, shareRow.rx_id]
    });
    if (rxRes.rows.length === 0) {
      return sendJson(res, 404, { error: 'This prescription is no longer available.' });
    }
    const rx = JSON.parse(rxRes.rows[0].data);

    let patient = null;
    if (rx.patientId) {
      const pRes = await db.execute({
        sql: 'SELECT data FROM patients WHERE tenant_id = ? AND id = ? LIMIT 1',
        args: [shareRow.tenant_id, rx.patientId]
      });
      if (pRes.rows.length > 0) patient = JSON.parse(pRes.rows[0].data);
    }

    let publicSettings = {};
    const setRes = await db.execute({
      sql: "SELECT data FROM tenant_kv WHERE tenant_id = ? AND store = 'settings' AND item_key = 'app' LIMIT 1",
      args: [shareRow.tenant_id]
    });
    if (setRes.rows.length > 0) {
      const fullSettings = JSON.parse(setRes.rows[0].data)?.value || {};
      publicSettings = {
        doctorProfile: fullSettings.doctorProfile || {},
        prescriptionSettings: fullSettings.prescriptionSettings || {},
        printTypography: fullSettings.printTypography || {},
        watermark: fullSettings.watermark || {},
        footer: fullSettings.footer || {},
        customFooter: fullSettings.customFooter || {}
      };
    }

    return sendJson(res, 200, {
      token: shareRow.token,
      sharedAt: shareRow.created_at,
      prescription: rx,
      patient,
      settings: publicSettings
    });
  }

  // Create or get public share link + QR SVG for a prescription
  const rxShareMatch = pathname.match(/^\/api\/db\/prescriptions\/([^/]+)\/share$/);
  if (rxShareMatch && method === 'POST') {
    const ctx = await requireAuthApi(req, res);
    if (!ctx) return;
    const rxId = decodeURIComponent(rxShareMatch[1]);
    const tid = ctx.effectiveTenantId;

    const rxCheck = await db.execute({
      sql: 'SELECT id FROM prescriptions WHERE tenant_id = ? AND id = ? LIMIT 1',
      args: [tid, rxId]
    });
    if (rxCheck.rows.length === 0) {
      return sendJson(res, 404, { error: 'Prescription not found.' });
    }

    let token;
    const existingShare = await db.execute({
      sql: 'SELECT token FROM rx_shares WHERE tenant_id = ? AND rx_id = ? AND revoked_at IS NULL LIMIT 1',
      args: [tid, rxId]
    });
    if (existingShare.rows.length > 0) {
      token = existingShare.rows[0].token;
    } else {
      token = crypto.randomBytes(16).toString('base64url');
      await db.execute({
        sql: 'INSERT INTO rx_shares (token, tenant_id, rx_id, created_at, revoked_at) VALUES (?, ?, ?, ?, NULL)',
        args: [token, tid, rxId, new Date().toISOString()]
      });
      await writeAuditLog(db, ctx.user.id, tid, 'rx.shared', `Created public share link for ${rxId}`);
    }

    const sharePath = `/share/${token}`;
    const shareUrl = `${getBaseUrl(req)}${sharePath}`;
    const qrSvg = await QRCode.toString(shareUrl, {
      type: 'svg',
      margin: 2,
      width: 220,
      color: { dark: '#17262a', light: '#ffffff' }
    });

    return sendJson(res, 200, { token, sharePath, shareUrl, qrSvg });
  }

  // Delete all data for current tenant
  if (pathname === '/api/db' && method === 'DELETE') {
    const ctx = await requireAuthApi(req, res);
    if (!ctx) return;
    const tid = ctx.effectiveTenantId;
    await db.batch([
      { sql: 'DELETE FROM patients WHERE tenant_id = ?', args: [tid] },
      { sql: 'DELETE FROM prescriptions WHERE tenant_id = ?', args: [tid] },
      { sql: 'DELETE FROM tenant_kv WHERE tenant_id = ?', args: [tid] },
      { sql: 'DELETE FROM daily_sequences WHERE tenant_id = ?', args: [tid] },
      { sql: 'DELETE FROM rx_shares WHERE tenant_id = ?', args: [tid] }
    ], 'write');
    await writeAuditLog(db, ctx.user.id, tid, 'tenant.data_cleared', 'Tenant cleared all clinical data');
    return sendJson(res, 200, { ok: true });
  }

  // Per-store CRUD: /api/db/:store/...
  const dbMatch = pathname.match(/^\/api\/db\/([a-zA-Z0-9_]+)(?:\/(.*))?$/);
  if (dbMatch) {
    const ctx = await requireAuthApi(req, res);
    if (!ctx) return;
    const store = dbMatch[1];
    const sub = dbMatch[2] || '';
    const tid = ctx.effectiveTenantId;

    if (!ALL_STORES.has(store)) {
      return sendJson(res, 404, { error: 'Store not found' });
    }

    if (sub === '' && method === 'GET') {
      if (store === 'patients') {
        const r = await db.execute({ sql: 'SELECT data FROM patients WHERE tenant_id = ?', args: [tid] });
        return sendJson(res, 200, { items: r.rows.map((x) => JSON.parse(x.data)) });
      }
      if (store === 'prescriptions') {
        const r = await db.execute({ sql: 'SELECT data FROM prescriptions WHERE tenant_id = ?', args: [tid] });
        return sendJson(res, 200, { items: r.rows.map((x) => JSON.parse(x.data)) });
      }
      const r = await db.execute({
        sql: 'SELECT data FROM tenant_kv WHERE tenant_id = ? AND store = ?',
        args: [tid, store]
      });
      return sendJson(res, 200, { items: r.rows.map((x) => JSON.parse(x.data)) });
    }

    if (sub === 'item' && method === 'PUT') {
      const body = await readJsonBody(req);
      const keys = await putStoreItems(db, tid, store, [body.item]);
      return sendJson(res, 200, { key: keys[0] !== undefined ? keys[0] : null });
    }

    if (sub === 'bulk-put' && method === 'POST') {
      const body = await readJsonBody(req);
      const items = Array.isArray(body.items) ? body.items : [];
      const keys = await putStoreItems(db, tid, store, items);
      return sendJson(res, 200, { keys });
    }

    if (sub === 'bulk-delete' && method === 'POST') {
      const body = await readJsonBody(req);
      const keys = Array.isArray(body.keys) ? body.keys.map((k) => String(k)) : [];
      if (keys.length) {
        const stmts = keys.map((k) => {
          if (store === 'patients') return { sql: 'DELETE FROM patients WHERE tenant_id = ? AND id = ?', args: [tid, k] };
          if (store === 'prescriptions') return { sql: 'DELETE FROM prescriptions WHERE tenant_id = ? AND id = ?', args: [tid, k] };
          return { sql: 'DELETE FROM tenant_kv WHERE tenant_id = ? AND store = ? AND item_key = ?', args: [tid, store, k] };
        });
        await db.batch(stmts, 'write');
      }
      return sendJson(res, 200, { ok: true });
    }

    if (sub.startsWith('item/') && method === 'DELETE') {
      const key = decodeURIComponent(sub.slice('item/'.length));
      if (store === 'patients') {
        await db.execute({ sql: 'DELETE FROM patients WHERE tenant_id = ? AND id = ?', args: [tid, key] });
      } else if (store === 'prescriptions') {
        await db.execute({ sql: 'DELETE FROM prescriptions WHERE tenant_id = ? AND id = ?', args: [tid, key] });
      } else {
        await db.execute({
          sql: 'DELETE FROM tenant_kv WHERE tenant_id = ? AND store = ? AND item_key = ?',
          args: [tid, store, key]
        });
      }
      return sendJson(res, 200, { ok: true });
    }

    if (sub === '' && method === 'DELETE') {
      if (store === 'patients') {
        await db.execute({ sql: 'DELETE FROM patients WHERE tenant_id = ?', args: [tid] });
      } else if (store === 'prescriptions') {
        await db.execute({ sql: 'DELETE FROM prescriptions WHERE tenant_id = ?', args: [tid] });
      } else {
        await db.execute({ sql: 'DELETE FROM tenant_kv WHERE tenant_id = ? AND store = ?', args: [tid, store] });
      }
      return sendJson(res, 200, { ok: true });
    }
  }

  // ---------------- ADMIN CONTROL ROUTES ----------------
  if (pathname === '/api/admin/overview' && method === 'GET') {
    const ctx = await requireAdminApi(req, res);
    if (!ctx) return;

    const [tRes, pRes, rxRes, kvRes, cRes, auditRes] = await Promise.all([
      db.execute({
        sql: `SELECT
                COUNT(*) AS total_tenants,
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_tenants,
                SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_tenants,
                SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) AS suspended_tenants,
                SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) AS admin_count
              FROM tenants`,
        args: []
      }),
      db.execute({ sql: 'SELECT COUNT(*) AS cnt FROM patients', args: [] }),
      db.execute({ sql: 'SELECT COUNT(*) AS cnt FROM prescriptions', args: [] }),
      db.execute({
        sql: `SELECT
                SUM(CASE WHEN store = 'treatmentTemplates' THEN 1 ELSE 0 END) AS templates_cnt,
                SUM(CASE WHEN store = 'myItems' THEN 1 ELSE 0 END) AS custom_items_cnt
              FROM tenant_kv`,
        args: []
      }),
      db.execute({
        sql: `SELECT
                COUNT(*) AS total_contacts,
                SUM(CASE WHEN status IN ('new', 'in_progress') THEN 1 ELSE 0 END) AS open_contacts
              FROM contact_messages`,
        args: []
      }),
      db.execute({
        sql: `SELECT a.*, actor.email AS actor_email, target.email AS target_email
              FROM audit_logs a
              LEFT JOIN tenants actor ON actor.id = a.actor_tenant_id
              LEFT JOIN tenants target ON target.id = a.target_tenant_id
              ORDER BY a.id DESC LIMIT 40`,
        args: []
      })
    ]);

    const tRow = tRes.rows[0] || {};
    const kvRow = kvRes.rows[0] || {};
    const cRow = cRes.rows[0] || {};
    return sendJson(res, 200, {
      stats: {
        totalTenants: Number(tRow.total_tenants || 0),
        activeTenants: Number(tRow.active_tenants || 0),
        pendingTenants: Number(tRow.pending_tenants || 0),
        suspendedTenants: Number(tRow.suspended_tenants || 0),
        adminCount: Number(tRow.admin_count || 0),
        totalPatients: Number(pRes.rows[0]?.cnt || 0),
        totalPrescriptions: Number(rxRes.rows[0]?.cnt || 0),
        totalTemplates: Number(kvRow.templates_cnt || 0),
        totalCustomItems: Number(kvRow.custom_items_cnt || 0),
        totalContacts: Number(cRow.total_contacts || 0),
        openContacts: Number(cRow.open_contacts || 0)
      },
      auditLogs: auditRes.rows.map((r) => ({
        id: Number(r.id),
        actorTenantId: r.actor_tenant_id,
        targetTenantId: r.target_tenant_id,
        actorEmail: r.actor_email || 'system',
        targetEmail: r.target_email || '',
        action: r.action,
        details: r.details,
        createdAt: r.created_at
      }))
    });
  }

  if (pathname === '/api/admin/tenants' && method === 'GET') {
    const ctx = await requireAdminApi(req, res);
    if (!ctx) return;

    const rowsRes = await db.execute({
      sql: `SELECT t.*,
              (SELECT COUNT(*) FROM patients p WHERE p.tenant_id = t.id) AS patient_count,
              (SELECT COUNT(*) FROM prescriptions rx WHERE rx.tenant_id = t.id) AS rx_count,
              (SELECT COUNT(*) FROM tenant_kv kv WHERE kv.tenant_id = t.id AND kv.store = 'treatmentTemplates') AS template_count
            FROM tenants t
            ORDER BY CASE WHEN t.role = 'admin' THEN 0 WHEN t.status = 'pending' THEN 1 ELSE 2 END, t.created_at DESC`,
      args: []
    });

    return sendJson(res, 200, {
      tenants: rowsRes.rows.map((r) => ({
        ...sanitizeTenantRow(r),
        patientCount: Number(r.patient_count || 0),
        prescriptionCount: Number(r.rx_count || 0),
        templateCount: Number(r.template_count || 0)
      }))
    });
  }

  if (pathname === '/api/admin/tenants' && method === 'POST') {
    const ctx = await requireAdminApi(req, res);
    if (!ctx) return;

    const body = await readJsonBody(req);
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const clinicName = String(body.clinicName || '').trim();
    const phone = String(body.phone || '').trim();
    const regNumber = String(body.regNumber || '').trim();
    const role = body.role === 'admin' ? 'admin' : 'user';
    const validStatuses = new Set(['pending', 'active', 'suspended']);
    const status = validStatuses.has(body.status) ? body.status : 'active';

    if (!fullName) return sendJson(res, 400, { error: 'Full name is required.' });
    if (!isValidEmail(email)) return sendJson(res, 400, { error: 'Valid email is required.' });
    if (password.length < 6) return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });

    const existing = await db.execute({ sql: 'SELECT id FROM tenants WHERE email = ?', args: [email] });
    if (existing.rows.length > 0) return sendJson(res, 409, { error: 'Email already in use.' });

    const tenantId = `tn_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const slug = createSlug(clinicName || fullName);
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO tenants (id, slug, email, full_name, clinic_name, phone, reg_number, password_hash, role, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [tenantId, slug, email, fullName, clinicName, phone, regNumber, hashPassword(password), role, status, now, now]
    });

    await seedTenantDefaults(db, tenantId, { name: fullName, clinicName, phone, regNumber, email });
    await writeAuditLog(db, ctx.user.id, tenantId, 'admin.tenant_created', `Admin created tenant ${email} (${role})`);

    const created = await db.execute({ sql: 'SELECT * FROM tenants WHERE id = ?', args: [tenantId] });
    return sendJson(res, 201, { tenant: sanitizeTenantRow(created.rows[0]) });
  }

  if (pathname === '/api/admin/stop-impersonate' && method === 'POST') {
    const ctx = await requireAdminApi(req, res);
    if (!ctx) return;
    await db.execute({
      sql: 'UPDATE sessions SET acting_as_tenant_id = NULL WHERE id = ?',
      args: [ctx.token]
    });
    await writeAuditLog(db, ctx.user.id, ctx.effectiveTenantId, 'admin.stop_impersonate', 'Admin exited tenant workspace');
    return sendJson(res, 200, { ok: true, redirectTo: '/admin' });
  }

  const adminTenantMatch = pathname.match(/^\/api\/admin\/tenants\/([^/]+)(?:\/(.*))?$/);
  if (adminTenantMatch) {
    const ctx = await requireAdminApi(req, res);
    if (!ctx) return;
    const targetId = decodeURIComponent(adminTenantMatch[1]);
    const action = adminTenantMatch[2] || '';

    const targetRes = await db.execute({ sql: 'SELECT * FROM tenants WHERE id = ? LIMIT 1', args: [targetId] });
    if (targetRes.rows.length === 0) return sendJson(res, 404, { error: 'Tenant not found.' });
    const target = targetRes.rows[0];

    if (action === '' && method === 'PATCH') {
      const body = await readJsonBody(req);
      const nextFullName = body.fullName !== undefined ? String(body.fullName).trim() : target.full_name;
      const nextEmail = body.email !== undefined ? String(body.email).trim().toLowerCase() : target.email;
      const nextClinic = body.clinicName !== undefined ? String(body.clinicName).trim() : target.clinic_name;
      const nextPhone = body.phone !== undefined ? String(body.phone).trim() : target.phone;
      const nextReg = body.regNumber !== undefined ? String(body.regNumber).trim() : target.reg_number;
      const nextRole = body.role !== undefined ? (body.role === 'admin' ? 'admin' : 'user') : target.role;
      const validStatuses = new Set(['pending', 'active', 'suspended']);
      const nextStatus = body.status !== undefined
        ? (validStatuses.has(body.status) ? body.status : target.status)
        : target.status;

      if (!nextFullName) return sendJson(res, 400, { error: 'Full name cannot be empty.' });
      if (!isValidEmail(nextEmail)) return sendJson(res, 400, { error: 'Invalid email address.' });

      if (targetId === ctx.user.id && (nextStatus !== 'active' || nextRole !== 'admin')) {
        return sendJson(res, 400, { error: 'You cannot suspend or demote your own active admin account.' });
      }

      if (nextEmail !== target.email) {
        const dup = await db.execute({ sql: 'SELECT id FROM tenants WHERE email = ? AND id != ?', args: [nextEmail, targetId] });
        if (dup.rows.length > 0) return sendJson(res, 409, { error: 'Another tenant already uses that email.' });
      }

      await db.execute({
        sql: `UPDATE tenants
              SET full_name = ?, email = ?, clinic_name = ?, phone = ?, reg_number = ?, role = ?, status = ?, updated_at = ?
              WHERE id = ?`,
        args: [nextFullName, nextEmail, nextClinic, nextPhone, nextReg, nextRole, nextStatus, new Date().toISOString(), targetId]
      });

      if (nextStatus === 'suspended') {
        await db.execute({ sql: 'DELETE FROM sessions WHERE tenant_id = ?', args: [targetId] });
      }

      const auditAction = (target.status === 'pending' && nextStatus === 'active')
        ? 'admin.tenant_approved'
        : 'admin.tenant_updated';
      await writeAuditLog(
        db,
        ctx.user.id,
        targetId,
        auditAction,
        `Updated ${nextEmail}: role=${nextRole}, status=${nextStatus}`
      );

      const updated = await db.execute({ sql: 'SELECT * FROM tenants WHERE id = ?', args: [targetId] });
      return sendJson(res, 200, { tenant: sanitizeTenantRow(updated.rows[0]) });
    }

    if (action === '' && method === 'DELETE') {
      if (targetId === ctx.user.id) {
        return sendJson(res, 400, { error: 'You cannot delete your own currently signed-in admin account.' });
      }
      await db.batch([
        { sql: 'UPDATE sessions SET acting_as_tenant_id = NULL WHERE acting_as_tenant_id = ?', args: [targetId] },
        { sql: 'DELETE FROM sessions WHERE tenant_id = ?', args: [targetId] },
        { sql: 'DELETE FROM rx_shares WHERE tenant_id = ?', args: [targetId] },
        { sql: 'DELETE FROM daily_sequences WHERE tenant_id = ?', args: [targetId] },
        { sql: 'DELETE FROM tenant_kv WHERE tenant_id = ?', args: [targetId] },
        { sql: 'DELETE FROM prescriptions WHERE tenant_id = ?', args: [targetId] },
        { sql: 'DELETE FROM patients WHERE tenant_id = ?', args: [targetId] },
        { sql: 'DELETE FROM tenants WHERE id = ?', args: [targetId] }
      ], 'write');
      await writeAuditLog(db, ctx.user.id, targetId, 'admin.tenant_deleted', `Deleted tenant ${target.email} and all data`);
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'reset-password' && method === 'POST') {
      const body = await readJsonBody(req);
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) {
        return sendJson(res, 400, { error: 'New password must be at least 6 characters.' });
      }
      await db.execute({
        sql: 'UPDATE tenants SET password_hash = ?, updated_at = ? WHERE id = ?',
        args: [hashPassword(newPassword), new Date().toISOString(), targetId]
      });
      await writeAuditLog(db, ctx.user.id, targetId, 'admin.password_reset', `Admin reset password for ${target.email}`);
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'impersonate' && method === 'POST') {
      if (target.status !== 'active') {
        return sendJson(res, 400, { error: 'Cannot enter a suspended tenant workspace. Activate it first.' });
      }
      await db.execute({
        sql: 'UPDATE sessions SET acting_as_tenant_id = ? WHERE id = ?',
        args: [targetId, ctx.token]
      });
      await writeAuditLog(db, ctx.user.id, targetId, 'admin.impersonate', `Admin entered workspace of ${target.email}`);
      return sendJson(res, 200, { ok: true, redirectTo: '/rx' });
    }

    if (action === 'summary' && method === 'GET') {
      const [pRes, rxRes, kvRes, logsRes] = await Promise.all([
        db.execute({
          sql: 'SELECT id, name, phone, created_at FROM patients WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 20',
          args: [targetId]
        }),
        db.execute({
          sql: 'SELECT id, patient_id, created_at, data FROM prescriptions WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 20',
          args: [targetId]
        }),
        db.execute({
          sql: 'SELECT store, COUNT(*) AS cnt FROM tenant_kv WHERE tenant_id = ? GROUP BY store',
          args: [targetId]
        }),
        db.execute({
          sql: 'SELECT action, details, created_at FROM audit_logs WHERE target_tenant_id = ? OR actor_tenant_id = ? ORDER BY id DESC LIMIT 20',
          args: [targetId, targetId]
        })
      ]);

      const storeCounts = {};
      kvRes.rows.forEach((r) => { storeCounts[r.store] = Number(r.cnt); });

      return sendJson(res, 200, {
        tenant: sanitizeTenantRow(target),
        storeCounts,
        recentPatients: pRes.rows.map((p) => ({
          id: p.id,
          name: p.name,
          phone: p.phone,
          createdAt: p.created_at
        })),
        recentPrescriptions: rxRes.rows.map((rx) => {
          let parsed = {};
          try { parsed = JSON.parse(rx.data); } catch {}
          return {
            id: rx.id,
            patientId: rx.patient_id,
            patientName: parsed.patient?.name || '',
            diagnosis: Array.isArray(parsed.diagnosis) ? parsed.diagnosis : [],
            medicineCount: Array.isArray(parsed.medicines) ? parsed.medicines.length : 0,
            createdAt: rx.created_at
          };
        }),
        auditLogs: logsRes.rows.map((l) => ({
          action: l.action,
          details: l.details,
          createdAt: l.created_at
        }))
      });
    }
  }

  if (pathname === '/api/admin/audit-logs' && method === 'GET') {
    const ctx = await requireAdminApi(req, res);
    if (!ctx) return;
    const rowsRes = await db.execute({
      sql: `SELECT a.*, actor.email AS actor_email, target.email AS target_email
            FROM audit_logs a
            LEFT JOIN tenants actor ON actor.id = a.actor_tenant_id
            LEFT JOIN tenants target ON target.id = a.target_tenant_id
            ORDER BY a.id DESC LIMIT 150`,
      args: []
    });
    return sendJson(res, 200, {
      auditLogs: rowsRes.rows.map((r) => ({
        id: Number(r.id),
        actorEmail: r.actor_email || 'system',
        targetEmail: r.target_email || '',
        action: r.action,
        details: r.details,
        createdAt: r.created_at
      }))
    });
  }

  if (pathname === '/api/admin/contacts' && method === 'GET') {
    const ctx = await requireAdminApi(req, res);
    if (!ctx) return;
    const rowsRes = await db.execute({
      sql: 'SELECT id, name, email, subject, message, status, admin_note, created_at, updated_at FROM contact_messages ORDER BY id DESC LIMIT 300',
      args: []
    });
    return sendJson(res, 200, {
      contacts: rowsRes.rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        email: r.email,
        subject: r.subject || '',
        message: r.message,
        status: r.status || 'new',
        adminNote: r.admin_note || '',
        createdAt: r.created_at,
        updatedAt: r.updated_at || r.created_at
      }))
    });
  }

  const adminContactMatch = pathname.match(/^\/api\/admin\/contacts\/(\d+)$/);
  if (adminContactMatch) {
    const ctx = await requireAdminApi(req, res);
    if (!ctx) return;
    const contactId = Number(adminContactMatch[1]);
    const existing = await db.execute({ sql: 'SELECT * FROM contact_messages WHERE id = ? LIMIT 1', args: [contactId] });
    if (existing.rows.length === 0) {
      return sendJson(res, 404, { error: 'Contact inquiry not found.' });
    }
    const row = existing.rows[0];

    if (method === 'PATCH') {
      const body = await readJsonBody(req);
      const validStatuses = new Set(['new', 'in_progress', 'resolved', 'archived']);
      const nextStatus = body.status !== undefined ? String(body.status).trim() : (row.status || 'new');
      if (!validStatuses.has(nextStatus)) {
        return sendJson(res, 400, { error: 'Invalid status. Allowed: new, in_progress, resolved, archived.' });
      }
      const nextNote = body.adminNote !== undefined ? String(body.adminNote) : (row.admin_note || '');
      const now = new Date().toISOString();

      await db.execute({
        sql: 'UPDATE contact_messages SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?',
        args: [nextStatus, nextNote, now, contactId]
      });
      await writeAuditLog(db, ctx.user.id, null, 'admin.contact_updated', `Contact #${contactId} (${row.email}) marked ${nextStatus}`);

      return sendJson(res, 200, {
        contact: {
          id: contactId,
          name: row.name,
          email: row.email,
          subject: row.subject || '',
          message: row.message,
          status: nextStatus,
          adminNote: nextNote,
          createdAt: row.created_at,
          updatedAt: now
        }
      });
    }

    if (method === 'DELETE') {
      await db.execute({ sql: 'DELETE FROM contact_messages WHERE id = ?', args: [contactId] });
      await writeAuditLog(db, ctx.user.id, null, 'admin.contact_deleted', `Deleted contact inquiry #${contactId} (${row.email})`);
      return sendJson(res, 200, { ok: true });
    }
  }

  if (pathname === '/api/admin/contact-info' && (method === 'GET' || method === 'PUT')) {
    const ctx = await requireAdminApi(req, res);
    if (!ctx) return;

    if (method === 'GET') {
      const r = await db.execute({ sql: "SELECT data FROM platform_settings WHERE key = 'contact_page' LIMIT 1", args: [] });
      const info = r.rows.length ? { ...DEFAULT_CONTACT_INFO, ...JSON.parse(r.rows[0].data) } : { ...DEFAULT_CONTACT_INFO };
      return sendJson(res, 200, { contactInfo: info });
    }

    const body = await readJsonBody(req);
    const nextInfo = {
      heading: String(body.heading || DEFAULT_CONTACT_INFO.heading).trim(),
      subheading: String(body.subheading || DEFAULT_CONTACT_INFO.subheading).trim(),
      intro: String(body.intro || DEFAULT_CONTACT_INFO.intro).trim(),
      supportEmail: String(body.supportEmail || '').trim(),
      supportPhone: String(body.supportPhone || '').trim(),
      officeAddress: String(body.officeAddress || '').trim(),
      supportHours: String(body.supportHours || '').trim(),
      creatorName: String(body.creatorName || DEFAULT_CONTACT_INFO.creatorName).trim()
    };
    const now = new Date().toISOString();
    await db.execute({
      sql: `INSERT INTO platform_settings (key, data, updated_at)
            VALUES ('contact_page', ?, ?)
            ON CONFLICT(key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      args: [JSON.stringify(nextInfo), now]
    });
    await writeAuditLog(db, ctx.user.id, null, 'admin.contact_info_updated', 'Updated public Contact Us page information');
    return sendJson(res, 200, { contactInfo: nextInfo });
  }

  if (pathname === '/api/public/contact-info' && method === 'GET') {
    const r = await db.execute({ sql: "SELECT data FROM platform_settings WHERE key = 'contact_page' LIMIT 1", args: [] });
    const info = r.rows.length ? { ...DEFAULT_CONTACT_INFO, ...JSON.parse(r.rows[0].data) } : { ...DEFAULT_CONTACT_INFO };
    return sendJson(res, 200, { contactInfo: info });
  }

  if (pathname === '/api/public/contact' && method === 'POST') {
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim();
    const subject = String(body.subject || '').trim();
    const message = String(body.message || '').trim();

    if (!name) return sendJson(res, 400, { error: 'Please enter your name.' });
    if (!isValidEmail(email)) return sendJson(res, 400, { error: 'Please enter a valid email address.' });
    if (message.length < 5) return sendJson(res, 400, { error: 'Please enter a brief message.' });

    const now = new Date().toISOString();
    const ins = await db.execute({
      sql: `INSERT INTO contact_messages (name, email, subject, message, status, admin_note, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'new', '', ?, ?)`,
      args: [name, email, subject, message, now, now]
    });
    const insertedId = ins.lastInsertRowid !== undefined ? Number(ins.lastInsertRowid) : null;
    await writeAuditLog(db, null, null, 'public.contact_submitted', `Contact inquiry from ${email}: ${subject || '(no subject)'}`);
    return sendJson(res, 201, { ok: true, id: insertedId, message: 'Thank you! Your message has been received.' });
  }

  return sendJson(res, 404, { error: 'API route not found' });
}

function isRxPadWorkspaceRoute(pathname) {
  if (pathname === '/rx' || /^\/rx\/[^/]+$/.test(pathname)) return true;
  if (pathname === '/patients' || /^\/patients\/[^/]+$/.test(pathname)) return true;
  if (pathname === '/history' || /^\/history\/patient\/[^/]+$/.test(pathname)) return true;
  if (pathname === '/settings' || /^\/settings\/[^/]+$/.test(pathname)) return true;
  if (pathname === '/templates' || pathname === '/advice' || pathname === '/custom-items') return true;
  return false;
}

async function handleRequest(req, res) {
  await initDatabase();
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname.length > 1 ? urlObj.pathname.replace(/\/+$/, '') : urlObj.pathname;

  if (pathname.startsWith('/api/')) {
    return handleApi(req, res, pathname);
  }

  // Public prescription share page (no auth required)
  if (/^\/share\/[a-zA-Z0-9_-]+$/.test(pathname)) {
    return sendFile(res, path.join(ROOT_DIR, 'views', 'share.html'), { 'Cache-Control': 'no-store' });
  }

  // Page routes
  if (pathname === '/' || pathname === '/home' || pathname === '/home.html') {
    return sendFile(res, path.join(ROOT_DIR, 'views', 'home.html'), { 'Cache-Control': 'no-store' });
  }
  if (pathname === '/about' || pathname === '/about-us') {
    return sendFile(res, path.join(ROOT_DIR, 'views', 'about.html'), { 'Cache-Control': 'no-store' });
  }
  if (pathname === '/story' || pathname === '/our-story') {
    return sendFile(res, path.join(ROOT_DIR, 'views', 'story.html'), { 'Cache-Control': 'no-store' });
  }
  if (pathname === '/contact' || pathname === '/contact-us') {
    return sendFile(res, path.join(ROOT_DIR, 'views', 'contact.html'), { 'Cache-Control': 'no-store' });
  }
  if (pathname === '/privacy' || pathname === '/privacy-policy') {
    return sendFile(res, path.join(ROOT_DIR, 'views', 'privacy.html'), { 'Cache-Control': 'no-store' });
  }

  if (pathname === '/pending' || pathname === '/pending-approval') {
    const ctx = await getSessionContext(req);
    if (!ctx || ctx.suspended) {
      if (ctx?.suspended) clearSessionCookie(res, req);
      return redirect(res, '/login');
    }
    if (!ctx.pending) {
      return redirect(res, ctx.user.role === 'admin' ? '/admin' : '/rx');
    }
    return sendFile(res, path.join(ROOT_DIR, 'views', 'pending.html'), { 'Cache-Control': 'no-store' });
  }

  if (pathname === '/login' || pathname === '/login.html') {
    const ctx = await getSessionContext(req);
    if (ctx && !ctx.suspended) {
      if (ctx.pending) return redirect(res, '/pending');
      const next = urlObj.searchParams.get('next');
      if (next && next.startsWith('/')) return redirect(res, next);
      return redirect(res, ctx.user.role === 'admin' ? '/admin' : '/rx');
    }
    return sendFile(res, path.join(ROOT_DIR, 'views', 'login.html'), { 'Cache-Control': 'no-store' });
  }

  if (pathname === '/register' || pathname === '/register.html') {
    const ctx = await getSessionContext(req);
    if (ctx && !ctx.suspended) {
      return redirect(res, ctx.pending ? '/pending' : '/rx');
    }
    return sendFile(res, path.join(ROOT_DIR, 'views', 'register.html'), { 'Cache-Control': 'no-store' });
  }

  if (pathname === '/app' || pathname === '/index.html') {
    return redirect(res, '/rx');
  }

  if (isRxPadWorkspaceRoute(pathname)) {
    const ctx = await getSessionContext(req);
    if (!ctx || ctx.suspended) {
      if (ctx?.suspended) clearSessionCookie(res, req);
      return redirect(res, `/login?next=${encodeURIComponent(pathname)}`);
    }
    if (ctx.pending) {
      return redirect(res, '/pending');
    }
    return sendFile(res, path.join(ROOT_DIR, 'views', 'app.html'), { 'Cache-Control': 'no-store' });
  }

  if (pathname === '/admin' || pathname === '/admin.html') {
    const ctx = await getSessionContext(req);
    if (!ctx || ctx.suspended) {
      if (ctx?.suspended) clearSessionCookie(res, req);
      return redirect(res, `/login?next=${encodeURIComponent('/admin')}`);
    }
    if (ctx.pending) {
      return redirect(res, '/pending');
    }
    if (ctx.user.role !== 'admin') {
      return redirect(res, '/rx');
    }
    return sendFile(res, path.join(ROOT_DIR, 'views', 'admin.html'), { 'Cache-Control': 'no-store' });
  }

  // Static allowlist: only css/, js/, assets/
  const normalized = path.posix.normalize(pathname);
  if (
    normalized.startsWith('/css/') ||
    normalized.startsWith('/js/') ||
    normalized.startsWith('/assets/')
  ) {
    const targetPath = path.join(ROOT_DIR, normalized.slice(1));
    if (!targetPath.startsWith(ROOT_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    return sendFile(res, targetPath);
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

async function start() {
  await initDatabase();
  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      console.error('[RxPad Server Error]', err);
      const code = err.statusCode || 500;
      if (req.url && req.url.startsWith('/api/')) {
        sendJson(res, code, { error: err.message || 'Internal server error' });
      } else {
        res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(err.message || 'Internal server error');
      }
    });
  });

  server.listen(PORT, () => {
    console.log(`[RxPad] Multi-tenant SQLite server running at http://localhost:${PORT}`);
  });
}

if (require.main === module) {
  start().catch((err) => {
    console.error('[RxPad] Fatal startup error:', err);
    process.exit(1);
  });
}

module.exports = { start, handleRequest };
