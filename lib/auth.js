/**
 * lib/auth.js
 * Session cookie management and tenant/admin authorization helpers.
 */

const crypto = require('crypto');
const { getDbClient } = require('../db/client');

const SESSION_COOKIE_NAME = 'rxpad_session';
const SESSION_TTL_DAYS = 7;

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx <= 0) return;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  });
  return out;
}

function buildCookieHeader(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path || '/'}`);
  if (options.httpOnly !== false) parts.push('HttpOnly');
  parts.push(`SameSite=${options.sameSite || 'Lax'}`);
  if (options.secure) parts.push('Secure');
  if (typeof options.maxAge === 'number') parts.push(`Max-Age=${options.maxAge}`);
  if (options.expires) parts.push(`Expires=${options.expires.toUTCString()}`);
  return parts.join('; ');
}

function isHttpsRequest(req) {
  if (!req) return false;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || Boolean(req.socket && req.socket.encrypted);
}

function setSessionCookie(res, token, req) {
  const maxAge = SESSION_TTL_DAYS * 24 * 60 * 60;
  res.setHeader('Set-Cookie', buildCookieHeader(SESSION_COOKIE_NAME, token, { maxAge, secure: isHttpsRequest(req) }));
}

function clearSessionCookie(res, req) {
  res.setHeader(
    'Set-Cookie',
    buildCookieHeader(SESSION_COOKIE_NAME, '', {
      maxAge: 0,
      expires: new Date(0),
      secure: isHttpsRequest(req)
    })
  );
}

async function createSession(tenantId, req) {
  const db = getDbClient();
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  const ip = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').toString().slice(0, 64);
  const ua = (req.headers['user-agent'] || '').toString().slice(0, 255);

  await db.execute({
    sql: `INSERT INTO sessions (id, tenant_id, acting_as_tenant_id, expires_at, created_at, ip, user_agent)
          VALUES (?, ?, NULL, ?, ?, ?, ?)`,
    args: [token, tenantId, expiresAt.toISOString(), now.toISOString(), ip, ua]
  });

  return token;
}

async function deleteSession(token) {
  if (!token) return;
  const db = getDbClient();
  await db.execute({ sql: 'DELETE FROM sessions WHERE id = ?', args: [token] });
}

function sanitizeTenantRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    email: row.email,
    fullName: row.full_name,
    clinicName: row.clinic_name || '',
    phone: row.phone || '',
    regNumber: row.reg_number || '',
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at || null
  };
}

async function getSessionContext(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const db = getDbClient();
  const result = await db.execute({
    sql: `SELECT s.id AS session_id, s.tenant_id, s.acting_as_tenant_id, s.expires_at,
                 t.id, t.slug, t.email, t.full_name, t.clinic_name, t.phone, t.reg_number,
                 t.role, t.status, t.created_at, t.updated_at, t.last_login_at
          FROM sessions s
          JOIN tenants t ON t.id = s.tenant_id
          WHERE s.id = ?
          LIMIT 1`,
    args: [token]
  });

  if (result.rows.length === 0) return null;
  const row = result.rows[0];

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await deleteSession(token);
    return null;
  }

  if (row.status === 'suspended') {
    return { suspended: true, pending: false, token, user: sanitizeTenantRow(row) };
  }

  if (row.status === 'pending') {
    return { suspended: false, pending: true, token, user: sanitizeTenantRow(row) };
  }

  const user = sanitizeTenantRow(row);
  let effectiveTenant = user;
  let impersonating = false;

  if (user.role === 'admin' && row.acting_as_tenant_id && row.acting_as_tenant_id !== user.id) {
    const targetRes = await db.execute({
      sql: `SELECT id, slug, email, full_name, clinic_name, phone, reg_number, role, status, created_at, updated_at, last_login_at
            FROM tenants WHERE id = ? LIMIT 1`,
      args: [row.acting_as_tenant_id]
    });
    if (targetRes.rows.length > 0) {
      effectiveTenant = sanitizeTenantRow(targetRes.rows[0]);
      impersonating = true;
    }
  }

  return {
    suspended: false,
    pending: false,
    token,
    user,
    effectiveTenant,
    effectiveTenantId: effectiveTenant.id,
    impersonating
  };
}

module.exports = {
  SESSION_COOKIE_NAME,
  setSessionCookie,
  clearSessionCookie,
  createSession,
  deleteSession,
  sanitizeTenantRow,
  getSessionContext
};
