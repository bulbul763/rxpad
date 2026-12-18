const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const os = require('node:os');

const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rxpad-test-'));
const TEST_DB_FILE = path.join(TEST_DATA_DIR, 'test-rxpad.db');

process.env.DATABASE_URL = `file:${TEST_DB_FILE.replace(/\\/g, '/')}`;
process.env.ADMIN_EMAIL = 'admin@rxpad.local';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.BASE_URL = 'https://rx.example.com/';

const { initDatabase, getDbClient } = require('../db/client');
const { handleRequest } = require('../server');

let server;
let baseUrl;

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return '';
  const arr = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  const found = arr.find((c) => c.startsWith('rxpad_session='));
  return found ? found.split(';')[0] : '';
}

async function req(pathname, { method = 'GET', body = null, cookie = '' } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== null) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
    redirect: 'manual'
  });

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : res.headers.get('set-cookie');
  return {
    status: res.status,
    headers: res.headers,
    cookie: extractCookie(setCookie),
    text,
    json
  };
}

test.before(async () => {
  await initDatabase();
  server = http.createServer((rq, rs) => {
    handleRequest(rq, rs).catch((err) => {
      rs.writeHead(err.statusCode || 500, { 'Content-Type': 'application/json' });
      rs.end(JSON.stringify({ error: err.message }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  const db = getDbClient();
  if (db && typeof db.close === 'function') db.close();
  try {
    fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch {
    // Ignore Windows native handle delay on temp dir cleanup
  }
});

test('Public pages load and protected routes redirect/reject when unauthenticated', async () => {
  const home = await req('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /RxPad/);

  const login = await req('/login');
  assert.equal(login.status, 200);
  assert.match(login.text, /Sign in to RxPad/);

  const reg = await req('/register');
  assert.equal(reg.status, 200);
  assert.match(reg.text, /Create your Doctor Account/);

  for (const [route, titleMatch] of [
    ['/about', /About Us/],
    ['/story', /Our Story/],
    ['/contact', /Contact Us/],
    ['/privacy', /Privacy Policy/]
  ]) {
    const page = await req(route);
    assert.equal(page.status, 200, `Expected 200 for ${route}`);
    assert.match(page.text, titleMatch);
  }

  const badContact = await req('/api/public/contact', {
    method: 'POST',
    body: { name: 'Test', email: 'bad', message: 'hi' }
  });
  assert.equal(badContact.status, 400);

  const okContact = await req('/api/public/contact', {
    method: 'POST',
    body: { name: 'Dr. Test', email: 'test@clinic.com', subject: 'Hello', message: 'Great app!' }
  });
  assert.equal(okContact.status, 201);
  assert.equal(okContact.json.ok, true);

  const appUnauth = await req('/rx');
  assert.equal(appUnauth.status, 302);
  assert.match(appUnauth.headers.get('location'), /^\/login/);

  const historyUnauth = await req('/history');
  assert.equal(historyUnauth.status, 302);
  assert.equal(historyUnauth.headers.get('location'), '/login?next=%2Fhistory');

  const settingsUnauth = await req('/settings/doctor');
  assert.equal(settingsUnauth.status, 302);
  assert.equal(settingsUnauth.headers.get('location'), '/login?next=%2Fsettings%2Fdoctor');

  const patientsUnauth = await req('/patients');
  assert.equal(patientsUnauth.status, 302);
  assert.equal(patientsUnauth.headers.get('location'), '/login?next=%2Fpatients');

  const adminUnauth = await req('/admin');
  assert.equal(adminUnauth.status, 302);
  assert.match(adminUnauth.headers.get('location'), /^\/login/);

  const apiUnauth = await req('/api/db/bootstrap');
  assert.equal(apiUnauth.status, 401);
});

test('Multi-tenant registration, strict isolation, and independent sequences', async () => {
  const regA = await req('/api/auth/register', {
    method: 'POST',
    body: {
      fullName: 'Dr. Alpha',
      clinicName: 'Alpha Care',
      email: 'alpha@clinic.com',
      password: 'password123'
    }
  });
  assert.equal(regA.status, 201);
  assert.equal(regA.json.pending, true);
  assert.equal(regA.json.redirectTo, '/pending');
  assert.equal(regA.json.user.status, 'pending');
  assert.ok(regA.cookie);
  const cookieA = regA.cookie;

  const regB = await req('/api/auth/register', {
    method: 'POST',
    body: {
      fullName: 'Dr. Beta',
      clinicName: 'Beta Clinic',
      email: 'beta@clinic.com',
      password: 'password123'
    }
  });
  assert.equal(regB.status, 201);
  assert.equal(regB.json.pending, true);
  assert.ok(regB.cookie);
  const cookieB = regB.cookie;

  // Pending user sees /pending page, cannot open /rx or /api/db/*, and login directs to /pending
  const pendingPage = await req('/pending', { cookie: cookieA });
  assert.equal(pendingPage.status, 200);
  assert.match(pendingPage.text, /Pending Admin Approval/);

  const rxWhilePending = await req('/rx', { cookie: cookieA });
  assert.equal(rxWhilePending.status, 302);
  assert.equal(rxWhilePending.headers.get('location'), '/pending');

  const apiWhilePending = await req('/api/db/bootstrap', { cookie: cookieA });
  assert.equal(apiWhilePending.status, 403);
  assert.equal(apiWhilePending.json.pending, true);

  const loginWhilePending = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'alpha@clinic.com', password: 'password123' }
  });
  assert.equal(loginWhilePending.status, 200);
  assert.equal(loginWhilePending.json.pending, true);
  assert.equal(loginWhilePending.json.redirectTo, '/pending');

  // Admin confirms / approves Tenant A and Tenant B
  const adminLoginEarly = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@rxpad.local', password: 'Admin@12345' }
  });
  assert.equal(adminLoginEarly.status, 200);
  const adminEarlyCookie = adminLoginEarly.cookie;

  const ovBefore = await req('/api/admin/overview', { cookie: adminEarlyCookie });
  assert.equal(ovBefore.json.stats.pendingTenants, 2);

  await req(`/api/admin/tenants/${regA.json.user.id}`, {
    method: 'PATCH',
    cookie: adminEarlyCookie,
    body: { status: 'active' }
  });
  await req(`/api/admin/tenants/${regB.json.user.id}`, {
    method: 'PATCH',
    cookie: adminEarlyCookie,
    body: { status: 'active' }
  });

  const ovAfter = await req('/api/admin/overview', { cookie: adminEarlyCookie });
  assert.equal(ovAfter.json.stats.pendingTenants, 0);

  // Non-admin cannot access admin endpoints
  const forbidden = await req('/api/admin/tenants', { cookie: cookieA });
  assert.equal(forbidden.status, 403);

  // Tenant A creates patient and prescription
  const ptIdA = await req('/api/db/generate-id/PT', { method: 'POST', cookie: cookieA });
  assert.equal(ptIdA.status, 200);
  assert.match(ptIdA.json.id, /-0001$/);

  const rxIdA = await req('/api/db/generate-id/RX', { method: 'POST', cookie: cookieA });
  assert.equal(rxIdA.status, 200);
  assert.match(rxIdA.json.id, /-0001$/);

  await req('/api/db/patients/item', {
    method: 'PUT',
    cookie: cookieA,
    body: { item: { id: ptIdA.json.id, name: 'Patient A1', phone: '01700000001' } }
  });
  await req('/api/db/prescriptions/item', {
    method: 'PUT',
    cookie: cookieA,
    body: { item: { id: rxIdA.json.id, patientId: ptIdA.json.id, diagnosis: ['Fever'] } }
  });
  const myItemRes = await req('/api/db/myItems/item', {
    method: 'PUT',
    cookie: cookieA,
    body: { item: { category: 'diagnosis', text: 'Alpha Special Dx' } }
  });
  assert.equal(myItemRes.status, 200);
  assert.equal(typeof myItemRes.json.key, 'number');

  // Tenant B must see 0 patients, 0 prescriptions, 0 myItems, and its own sequence starts at 0001
  const bootB = await req('/api/db/bootstrap', { cookie: cookieB });
  assert.equal(bootB.status, 200);
  assert.equal(bootB.json.stores.patients.length, 0);
  assert.equal(bootB.json.stores.prescriptions.length, 0);
  assert.equal(bootB.json.stores.myItems.length, 0);

  const ptIdB = await req('/api/db/generate-id/PT', { method: 'POST', cookie: cookieB });
  assert.match(ptIdB.json.id, /-0001$/);

  // Tenant A sees its own patient
  const bootA = await req('/api/db/bootstrap', { cookie: cookieA });
  assert.equal(bootA.json.stores.patients.length, 1);
  assert.equal(bootA.json.stores.patients[0].name, 'Patient A1');

  // Separated unique routes serve the authenticated app shell
  for (const route of ['/rx', `/rx/${rxIdA.json.id}`, '/patients', '/patients/register', `/patients/${ptIdA.json.id}`, '/history', `/history/patient/${ptIdA.json.id}`, '/settings/doctor', '/templates', '/advice', '/custom-items']) {
    const page = await req(route, { cookie: cookieA });
    assert.equal(page.status, 200, `Expected 200 for ${route}`);
    assert.match(page.text, /src="\/js\/app\.js"/);
  }
  const legacyRedirect = await req('/app', { cookie: cookieA });
  assert.equal(legacyRedirect.status, 302);
  assert.equal(legacyRedirect.headers.get('location'), '/rx');

  // Public share QR & link generation (tenant-scoped)
  const shareForbidden = await req(`/api/db/prescriptions/${rxIdA.json.id}/share`, {
    method: 'POST',
    cookie: cookieB
  });
  assert.equal(shareForbidden.status, 404);

  const shareRes = await req(`/api/db/prescriptions/${rxIdA.json.id}/share`, {
    method: 'POST',
    cookie: cookieA
  });
  assert.equal(shareRes.status, 200);
  assert.ok(shareRes.json.token);
  assert.match(shareRes.json.sharePath, /^\/share\//);
  assert.equal(shareRes.json.shareUrl, `https://rx.example.com${shareRes.json.sharePath}`);
  assert.match(shareRes.json.qrSvg, /<svg/);

  const shareRes2 = await req(`/api/db/prescriptions/${rxIdA.json.id}/share`, {
    method: 'POST',
    cookie: cookieA
  });
  assert.equal(shareRes2.json.token, shareRes.json.token);

  // Save doctor signature in settings and verify public share returns it
  const sigDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  await req('/api/db/settings/item', {
    method: 'PUT',
    cookie: cookieA,
    body: {
      item: {
        key: 'app',
        value: {
          doctorProfile: { name: 'Dr. Alpha', signature: sigDataUrl, showSignature: true }
        }
      }
    }
  });

  // Public share page & API work without authentication
  const publicPage = await req(shareRes.json.sharePath);
  assert.equal(publicPage.status, 200);
  assert.match(publicPage.text, /Shared Prescription/);

  const publicApi = await req(`/api/public/share/${shareRes.json.token}`);
  assert.equal(publicApi.status, 200);
  assert.equal(publicApi.json.prescription.id, rxIdA.json.id);
  assert.equal(publicApi.json.patient.name, 'Patient A1');
  assert.equal(publicApi.json.settings.doctorProfile.signature, sigDataUrl);
  assert.equal(publicApi.json.settings.doctorProfile.showSignature, true);

  const invalidPublic = await req('/api/public/share/nonexistenttoken123');
  assert.equal(invalidPublic.status, 404);

  const viewsBlocked = await req('/views/app.html');
  assert.equal(viewsBlocked.status, 404);
});

test('Admin controls: list, inspect, impersonate, suspend, reset password, delete', async () => {
  const loginAdmin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@rxpad.local', password: 'Admin@12345' }
  });
  assert.equal(loginAdmin.status, 200);
  assert.equal(loginAdmin.json.user.role, 'admin');
  const adminCookie = loginAdmin.cookie;

  const adminPage = await req('/admin', { cookie: adminCookie });
  assert.equal(adminPage.status, 200);

  const listRes = await req('/api/admin/tenants', { cookie: adminCookie });
  assert.equal(listRes.status, 200);
  const alpha = listRes.json.tenants.find((t) => t.email === 'alpha@clinic.com');
  const beta = listRes.json.tenants.find((t) => t.email === 'beta@clinic.com');
  assert.ok(alpha);
  assert.ok(beta);
  assert.equal(alpha.patientCount, 1);
  assert.equal(alpha.prescriptionCount, 1);

  // Inspect Alpha
  const summaryRes = await req(`/api/admin/tenants/${alpha.id}/summary`, { cookie: adminCookie });
  assert.equal(summaryRes.status, 200);
  assert.equal(summaryRes.json.recentPatients[0].name, 'Patient A1');

  // Impersonate Alpha
  const impRes = await req(`/api/admin/tenants/${alpha.id}/impersonate`, { method: 'POST', cookie: adminCookie });
  assert.equal(impRes.status, 200);

  const impBoot = await req('/api/db/bootstrap', { cookie: adminCookie });
  assert.equal(impBoot.status, 200);
  assert.equal(impBoot.json.impersonating, true);
  assert.equal(impBoot.json.tenant.email, 'alpha@clinic.com');
  assert.equal(impBoot.json.stores.patients.length, 1);

  const stopImp = await req('/api/admin/stop-impersonate', { method: 'POST', cookie: adminCookie });
  assert.equal(stopImp.status, 200);

  // Suspend Beta -> Beta login must be rejected
  const suspRes = await req(`/api/admin/tenants/${beta.id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { status: 'suspended' }
  });
  assert.equal(suspRes.status, 200);

  const betaLoginFail = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'beta@clinic.com', password: 'password123' }
  });
  assert.equal(betaLoginFail.status, 403);

  // Reactivate Beta + Reset Password -> Beta logs in with new password
  await req(`/api/admin/tenants/${beta.id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { status: 'active' }
  });
  const resetRes = await req(`/api/admin/tenants/${beta.id}/reset-password`, {
    method: 'POST',
    cookie: adminCookie,
    body: { newPassword: 'newpassword999' }
  });
  assert.equal(resetRes.status, 200);

  const betaLoginOk = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'beta@clinic.com', password: 'newpassword999' }
  });
  assert.equal(betaLoginOk.status, 200);

  // Delete Beta tenant and verify removed
  const delRes = await req(`/api/admin/tenants/${beta.id}`, { method: 'DELETE', cookie: adminCookie });
  assert.equal(delRes.status, 200);

  const listAfter = await req('/api/admin/tenants', { cookie: adminCookie });
  assert.equal(listAfter.json.tenants.some((t) => t.id === beta.id), false);

  // Admin manages Contact Inquiries and dynamic Contact Us info
  const contactsList = await req('/api/admin/contacts', { cookie: adminCookie });
  assert.equal(contactsList.status, 200);
  assert.ok(contactsList.json.contacts.length >= 1);
  const firstInquiry = contactsList.json.contacts[0];
  assert.equal(firstInquiry.status, 'new');

  const patchInquiry = await req(`/api/admin/contacts/${firstInquiry.id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { status: 'resolved', adminNote: 'Replied via email' }
  });
  assert.equal(patchInquiry.status, 200);
  assert.equal(patchInquiry.json.contact.status, 'resolved');
  assert.equal(patchInquiry.json.contact.adminNote, 'Replied via email');

  const badStatus = await req(`/api/admin/contacts/${firstInquiry.id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { status: 'bogus' }
  });
  assert.equal(badStatus.status, 400);

  const updateInfo = await req('/api/admin/contact-info', {
    method: 'PUT',
    cookie: adminCookie,
    body: {
      heading: 'Contact Dr. Bulbul Ahmed',
      subheading: 'Direct clinic support',
      supportEmail: 'help@rxpad.local',
      supportPhone: '+8801700000000'
    }
  });
  assert.equal(updateInfo.status, 200);

  const publicInfo = await req('/api/public/contact-info');
  assert.equal(publicInfo.status, 200);
  assert.equal(publicInfo.json.contactInfo.heading, 'Contact Dr. Bulbul Ahmed');
  assert.equal(publicInfo.json.contactInfo.supportPhone, '+8801700000000');

  const delInquiry = await req(`/api/admin/contacts/${firstInquiry.id}`, {
    method: 'DELETE',
    cookie: adminCookie
  });
  assert.equal(delInquiry.status, 200);
});
