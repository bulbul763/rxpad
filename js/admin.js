/**
 * js/admin.js
 * Admin Console frontend controller for managing all RxPad tenants.
 */

let currentUser = null;
let allTenants = [];
let allContacts = [];
let inspectedTenantId = null;

document.addEventListener('DOMContentLoaded', initAdmin);

async function initAdmin() {
  try {
    const meRes = await fetch('/api/auth/me', { credentials: 'same-origin' });
    const me = await meRes.json();
    if (!me.authenticated) {
      window.location.href = '/login?next=/admin';
      return;
    }
    if (!me.user || me.user.role !== 'admin') {
      window.location.href = '/rx';
      return;
    }
    currentUser = me.user;
    document.getElementById('admin-identity').textContent = `Admin: ${me.user.fullName || me.user.email}`;

    wireTabs();
    wireModals();
    wireToolbar();

    document.getElementById('admin-logout-btn').addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
      window.location.href = '/login';
    });

    document.getElementById('btn-refresh-admin').addEventListener('click', loadDashboard);
    document.getElementById('btn-reload-audit').addEventListener('click', loadAuditLogs);

    await loadDashboard();
  } catch (err) {
    showBanner('Failed to initialize admin console: ' + err.message, 'error');
  }
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function showBanner(msg, type = 'info') {
  const el = document.getElementById('admin-banner');
  el.textContent = msg;
  el.className = `alert alert-${type}`;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 5000);
}

async function loadDashboard() {
  const [overview, tenantsData, contactsData] = await Promise.all([
    api('/api/admin/overview'),
    api('/api/admin/tenants'),
    api('/api/admin/contacts')
  ]);

  const s = overview.stats || {};
  document.getElementById('stat-total-tenants').textContent = s.totalTenants ?? 0;
  document.getElementById('stat-active-tenants').textContent = s.activeTenants ?? 0;
  document.getElementById('stat-pending-tenants').textContent = s.pendingTenants ?? 0;
  document.getElementById('stat-suspended-tenants').textContent = s.suspendedTenants ?? 0;
  document.getElementById('stat-total-patients').textContent = s.totalPatients ?? 0;
  document.getElementById('stat-total-rx').textContent = s.totalPrescriptions ?? 0;
  document.getElementById('stat-total-templates').textContent = s.totalTemplates ?? 0;
  document.getElementById('stat-open-contacts').textContent = s.openContacts ?? 0;

  const pendingBanner = document.getElementById('pending-approval-banner');
  const pendingText = document.getElementById('pending-approval-text');
  if (pendingBanner && pendingText) {
    if (s.pendingTenants > 0) {
      pendingText.textContent = `${s.pendingTenants} doctor registration${s.pendingTenants === 1 ? '' : 's'} pending admin approval.`;
      pendingBanner.classList.remove('hidden');
    } else {
      pendingBanner.classList.add('hidden');
    }
  }

  const contactTabBtn = document.getElementById('tab-btn-contacts');
  if (contactTabBtn) {
    contactTabBtn.textContent = s.openContacts > 0 ? `Contact Inquiries (${s.openContacts})` : 'Contact Inquiries';
  }

  allTenants = tenantsData.tenants || [];
  allContacts = contactsData.contacts || [];
  renderTenantsTable();
  renderContactsTable();
  renderAuditTable(overview.auditLogs || []);
}

async function loadContacts() {
  const data = await api('/api/admin/contacts');
  allContacts = data.contacts || [];
  renderContactsTable();
}

async function loadAuditLogs() {
  const data = await api('/api/admin/audit-logs');
  renderAuditTable(data.auditLogs || []);
}

function wireTabs() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.tab;
      document.getElementById('tab-tenants').classList.toggle('hidden', tab !== 'tenants');
      document.getElementById('tab-contacts').classList.toggle('hidden', tab !== 'contacts');
      document.getElementById('tab-audit').classList.toggle('hidden', tab !== 'audit');
      if (tab === 'contacts') loadContacts().catch((e) => showBanner(e.message, 'error'));
      if (tab === 'audit') loadAuditLogs().catch((e) => showBanner(e.message, 'error'));
    });
  });
}

function wireToolbar() {
  document.getElementById('tenant-search').addEventListener('input', renderTenantsTable);
  document.getElementById('tenant-filter').addEventListener('change', renderTenantsTable);
  document.getElementById('btn-open-create').addEventListener('click', () => openTenantModal(null));
  const filterPendingBtn = document.getElementById('btn-filter-pending');
  if (filterPendingBtn) {
    filterPendingBtn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'tenants'));
      document.getElementById('tab-tenants').classList.remove('hidden');
      document.getElementById('tab-contacts').classList.add('hidden');
      document.getElementById('tab-audit').classList.add('hidden');
      document.getElementById('tenant-filter').value = 'pending';
      renderTenantsTable();
    });
  }

  document.getElementById('contact-search').addEventListener('input', renderContactsTable);
  document.getElementById('contact-status-filter').addEventListener('change', renderContactsTable);
  document.getElementById('btn-edit-contact-info').addEventListener('click', openContactInfoModal);
}

function renderTenantsTable() {
  const q = document.getElementById('tenant-search').value.trim().toLowerCase();
  const filter = document.getElementById('tenant-filter').value;

  const filtered = allTenants.filter((t) => {
    if (filter === 'pending' && t.status !== 'pending') return false;
    if (filter === 'active' && t.status !== 'active') return false;
    if (filter === 'suspended' && t.status !== 'suspended') return false;
    if (filter === 'admin' && t.role !== 'admin') return false;
    if (filter === 'user' && t.role !== 'user') return false;

    if (!q) return true;
    return (
      t.fullName.toLowerCase().includes(q) ||
      (t.clinicName || '').toLowerCase().includes(q) ||
      t.email.toLowerCase().includes(q) ||
      t.id.toLowerCase().includes(q)
    );
  });

  document.getElementById('tenant-count-label').textContent = `${filtered.length} tenant${filtered.length === 1 ? '' : 's'}`;
  const tbody = document.getElementById('tenants-tbody');

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:24px;">No matching tenants found.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((t) => {
    const isSelf = currentUser && t.id === currentUser.id;
    const lastLogin = t.lastLoginAt ? formatDate(t.lastLoginAt) : 'Never';
    return `
      <tr data-tenant-id="${esc(t.id)}">
        <td>
          <strong>${esc(t.fullName)}</strong> ${isSelf ? '<span class="badge badge-admin">You</span>' : ''}
          <div style="font-size:12px;color:var(--muted);">${esc(t.clinicName || '—')} · <code>${esc(t.id)}</code></div>
        </td>
        <td>
          <div>${esc(t.email)}</div>
          <div style="font-size:12px;color:var(--muted);">${esc(t.phone || 'No phone')}</div>
        </td>
        <td><span class="badge ${t.role === 'admin' ? 'badge-admin' : 'badge-user'}">${esc(t.role)}</span></td>
        <td><span class="badge badge-${esc(t.status)}">${esc(t.status)}</span></td>
        <td><strong>${t.patientCount}</strong></td>
        <td><strong>${t.prescriptionCount}</strong></td>
        <td style="font-size:12px;color:var(--muted);">${esc(lastLogin)}</td>
        <td>
          <div class="row-actions">
            ${t.status === 'pending' && !isSelf ? `<button type="button" class="btn btn-sm btn-primary act-toggle-status" data-id="${esc(t.id)}">Approve</button>` : ''}
            ${t.status === 'active' ? `<button type="button" class="btn btn-sm btn-primary act-impersonate" data-id="${esc(t.id)}" title="Open this tenant's RxPad workspace">Enter</button>` : ''}
            <button type="button" class="btn btn-sm act-inspect" data-id="${esc(t.id)}">Inspect</button>
            <button type="button" class="btn btn-sm act-edit" data-id="${esc(t.id)}">Edit</button>
            <button type="button" class="btn btn-sm act-reset-pwd" data-id="${esc(t.id)}">Password</button>
            ${!isSelf && t.status !== 'pending' ? `<button type="button" class="btn btn-sm act-toggle-status" data-id="${esc(t.id)}">${t.status === 'active' ? 'Suspend' : 'Activate'}</button>` : ''}
            ${!isSelf ? `<button type="button" class="btn btn-sm btn-danger act-delete" data-id="${esc(t.id)}">Delete</button>` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('.act-impersonate').forEach((b) => b.addEventListener('click', () => enterWorkspace(b.dataset.id)));
  tbody.querySelectorAll('.act-inspect').forEach((b) => b.addEventListener('click', () => inspectTenant(b.dataset.id)));
  tbody.querySelectorAll('.act-edit').forEach((b) => b.addEventListener('click', () => {
    const t = allTenants.find((x) => x.id === b.dataset.id);
    if (t) openTenantModal(t);
  }));
  tbody.querySelectorAll('.act-reset-pwd').forEach((b) => b.addEventListener('click', () => openResetPasswordModal(b.dataset.id)));
  tbody.querySelectorAll('.act-toggle-status').forEach((b) => b.addEventListener('click', () => toggleTenantStatus(b.dataset.id)));
  tbody.querySelectorAll('.act-delete').forEach((b) => b.addEventListener('click', () => deleteTenant(b.dataset.id)));
}

function renderAuditTable(logs) {
  const tbody = document.getElementById('audit-tbody');
  if (!logs.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:20px;">No audit events recorded yet.</td></tr>';
    return;
  }
  tbody.innerHTML = logs.map((l) => `
    <tr>
      <td style="white-space:nowrap;font-size:12px;color:var(--muted);">${esc(formatDate(l.createdAt))}</td>
      <td>${esc(l.actorEmail || 'system')}</td>
      <td>${esc(l.targetEmail || '—')}</td>
      <td><code>${esc(l.action)}</code></td>
      <td>${esc(l.details || '')}</td>
    </tr>
  `).join('');
}

/* ---------------- Modals & Actions ---------------- */

function wireModals() {
  const tModal = document.getElementById('tenant-modal');
  document.getElementById('tenant-modal-close').addEventListener('click', () => tModal.classList.add('hidden'));
  document.getElementById('tenant-modal-cancel').addEventListener('click', () => tModal.classList.add('hidden'));
  document.getElementById('tenant-modal-form').addEventListener('submit', saveTenantForm);

  const rpModal = document.getElementById('reset-pwd-modal');
  document.getElementById('reset-pwd-close').addEventListener('click', () => rpModal.classList.add('hidden'));
  document.getElementById('reset-pwd-cancel').addEventListener('click', () => rpModal.classList.add('hidden'));
  document.getElementById('reset-pwd-form').addEventListener('submit', saveResetPasswordForm);

  const insModal = document.getElementById('inspect-modal');
  document.getElementById('inspect-close').addEventListener('click', () => insModal.classList.add('hidden'));
  document.getElementById('inspect-close-2').addEventListener('click', () => insModal.classList.add('hidden'));
  document.getElementById('inspect-enter-btn').addEventListener('click', () => {
    if (inspectedTenantId) enterWorkspace(inspectedTenantId);
  });

  const cModal = document.getElementById('contact-modal');
  document.getElementById('contact-modal-close').addEventListener('click', () => cModal.classList.add('hidden'));
  document.getElementById('contact-modal-cancel').addEventListener('click', () => cModal.classList.add('hidden'));
  document.getElementById('contact-modal-form').addEventListener('submit', saveContactModalForm);

  const ciModal = document.getElementById('contact-info-modal');
  document.getElementById('contact-info-close').addEventListener('click', () => ciModal.classList.add('hidden'));
  document.getElementById('contact-info-cancel').addEventListener('click', () => ciModal.classList.add('hidden'));
  document.getElementById('contact-info-form').addEventListener('submit', saveContactInfoForm);
}

/* ---------------- Contact Inquiries & Dynamic Info ---------------- */

const CONTACT_STATUS_LABELS = {
  new: 'New',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  archived: 'Archived'
};

function renderContactsTable() {
  const q = document.getElementById('contact-search').value.trim().toLowerCase();
  const statusFilter = document.getElementById('contact-status-filter').value;

  const filtered = allContacts.filter((c) => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    if (!q) return true;
    return (
      (c.name || '').toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q) ||
      (c.subject || '').toLowerCase().includes(q) ||
      (c.message || '').toLowerCase().includes(q) ||
      String(c.id).includes(q)
    );
  });

  document.getElementById('contact-count-label').textContent = `${filtered.length} inquir${filtered.length === 1 ? 'y' : 'ies'}`;
  const tbody = document.getElementById('contacts-tbody');

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:24px;">No contact inquiries match your filter.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((c) => {
    const preview = (c.message || '').length > 90 ? `${c.message.slice(0, 90)}…` : (c.message || '');
    return `
      <tr data-contact-id="${c.id}">
        <td><code>#${c.id}</code></td>
        <td>
          <strong>${esc(c.name)}</strong>
          <div style="font-size:12px;color:var(--muted);">${esc(c.email)}</div>
        </td>
        <td style="max-width:300px;">
          <strong>${esc(c.subject || '(No subject)')}</strong>
          <div style="font-size:12px;color:var(--muted);">${esc(preview)}</div>
        </td>
        <td>
          <span class="badge badge-${esc(c.status)}">${esc(CONTACT_STATUS_LABELS[c.status] || c.status)}</span>
        </td>
        <td style="max-width:180px;font-size:12px;color:var(--muted);">${esc(c.adminNote || '—')}</td>
        <td style="font-size:12px;color:var(--muted);white-space:nowrap;">${esc(formatDate(c.createdAt))}</td>
        <td>
          <div class="row-actions">
            <select class="inline-status-select act-contact-status" data-id="${c.id}" aria-label="Update inquiry status">
              <option value="new" ${c.status === 'new' ? 'selected' : ''}>New</option>
              <option value="in_progress" ${c.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
              <option value="resolved" ${c.status === 'resolved' ? 'selected' : ''}>Resolved</option>
              <option value="archived" ${c.status === 'archived' ? 'selected' : ''}>Archived</option>
            </select>
            <button type="button" class="btn btn-sm act-contact-manage" data-id="${c.id}">View / Note</button>
            <button type="button" class="btn btn-sm btn-danger act-contact-delete" data-id="${c.id}">Delete</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('.act-contact-status').forEach((sel) => {
    sel.addEventListener('change', () => updateContactStatusInline(Number(sel.dataset.id), sel.value));
  });
  tbody.querySelectorAll('.act-contact-manage').forEach((btn) => {
    btn.addEventListener('click', () => openContactModal(Number(btn.dataset.id)));
  });
  tbody.querySelectorAll('.act-contact-delete').forEach((btn) => {
    btn.addEventListener('click', () => deleteContactInquiry(Number(btn.dataset.id)));
  });
}

async function updateContactStatusInline(id, status) {
  try {
    await api(`/api/admin/contacts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    });
    showBanner(`Inquiry #${id} marked as ${CONTACT_STATUS_LABELS[status] || status}.`, 'success');
    await loadDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
    renderContactsTable();
  }
}

function openContactModal(id) {
  const c = allContacts.find((x) => x.id === id);
  if (!c) return;
  document.getElementById('contact-modal-title').textContent = `Inquiry #${c.id} — ${c.name}`;
  document.getElementById('contact-modal-error').classList.add('hidden');
  document.getElementById('cm-id').value = c.id;
  document.getElementById('cm-meta').innerHTML = `
    <div><strong>From:</strong> ${esc(c.name)} (&lt;${esc(c.email)}&gt;)</div>
    <div><strong>Subject:</strong> ${esc(c.subject || '(No subject)')}</div>
    <div style="font-size:12px;color:var(--muted);margin-top:4px;">Received: ${esc(formatDate(c.createdAt))} · Last Updated: ${esc(formatDate(c.updatedAt || c.createdAt))}</div>
  `;
  document.getElementById('cm-message').textContent = c.message || '';
  document.getElementById('cm-status').value = c.status || 'new';
  document.getElementById('cm-note').value = c.adminNote || '';
  document.getElementById('contact-modal').classList.remove('hidden');
}

async function saveContactModalForm(e) {
  e.preventDefault();
  const errEl = document.getElementById('contact-modal-error');
  errEl.classList.add('hidden');
  const id = Number(document.getElementById('cm-id').value);
  const status = document.getElementById('cm-status').value;
  const adminNote = document.getElementById('cm-note').value.trim();

  try {
    await api(`/api/admin/contacts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, adminNote })
    });
    document.getElementById('contact-modal').classList.add('hidden');
    showBanner(`Inquiry #${id} updated.`, 'success');
    await loadDashboard();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

async function deleteContactInquiry(id) {
  const c = allContacts.find((x) => x.id === id);
  if (!c) return;
  if (!confirm(`Delete contact inquiry #${id} from "${c.name}" (${c.email})?`)) return;
  try {
    await api(`/api/admin/contacts/${id}`, { method: 'DELETE' });
    showBanner(`Deleted inquiry #${id}.`, 'success');
    await loadDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
}

async function openContactInfoModal() {
  const errEl = document.getElementById('contact-info-error');
  errEl.classList.add('hidden');
  try {
    const data = await api('/api/admin/contact-info');
    const info = data.contactInfo || {};
    document.getElementById('ci-heading').value = info.heading || '';
    document.getElementById('ci-subheading').value = info.subheading || '';
    document.getElementById('ci-intro').value = info.intro || '';
    document.getElementById('ci-email').value = info.supportEmail || '';
    document.getElementById('ci-phone').value = info.supportPhone || '';
    document.getElementById('ci-address').value = info.officeAddress || '';
    document.getElementById('ci-hours').value = info.supportHours || '';
    document.getElementById('ci-creator').value = info.creatorName || '';
    document.getElementById('contact-info-modal').classList.remove('hidden');
  } catch (err) {
    showBanner(err.message, 'error');
  }
}

async function saveContactInfoForm(e) {
  e.preventDefault();
  const errEl = document.getElementById('contact-info-error');
  errEl.classList.add('hidden');
  const payload = {
    heading: document.getElementById('ci-heading').value.trim(),
    subheading: document.getElementById('ci-subheading').value.trim(),
    intro: document.getElementById('ci-intro').value.trim(),
    supportEmail: document.getElementById('ci-email').value.trim(),
    supportPhone: document.getElementById('ci-phone').value.trim(),
    officeAddress: document.getElementById('ci-address').value.trim(),
    supportHours: document.getElementById('ci-hours').value.trim(),
    creatorName: document.getElementById('ci-creator').value.trim()
  };

  try {
    await api('/api/admin/contact-info', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    document.getElementById('contact-info-modal').classList.add('hidden');
    showBanner('Public Contact Us page updated.', 'success');
    await loadDashboard();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

function openTenantModal(tenant) {
  const isEdit = !!tenant;
  document.getElementById('tenant-modal-title').textContent = isEdit ? `Edit Tenant: ${tenant.fullName}` : 'Create New Tenant';
  document.getElementById('tenant-modal-error').classList.add('hidden');
  document.getElementById('tm-id').value = isEdit ? tenant.id : '';
  document.getElementById('tm-fullname').value = isEdit ? tenant.fullName : '';
  document.getElementById('tm-clinic').value = isEdit ? (tenant.clinicName || '') : '';
  document.getElementById('tm-email').value = isEdit ? tenant.email : '';
  document.getElementById('tm-phone').value = isEdit ? (tenant.phone || '') : '';
  document.getElementById('tm-reg').value = isEdit ? (tenant.regNumber || '') : '';
  document.getElementById('tm-role').value = isEdit ? tenant.role : 'user';
  document.getElementById('tm-status').value = isEdit ? tenant.status : 'active';
  document.getElementById('tm-password').value = '';
  document.getElementById('tm-password-wrap').classList.toggle('hidden', isEdit);
  document.getElementById('tm-password').required = !isEdit;
  document.getElementById('tenant-modal').classList.remove('hidden');
}

async function saveTenantForm(e) {
  e.preventDefault();
  const errEl = document.getElementById('tenant-modal-error');
  errEl.classList.add('hidden');

  const id = document.getElementById('tm-id').value;
  const payload = {
    fullName: document.getElementById('tm-fullname').value.trim(),
    clinicName: document.getElementById('tm-clinic').value.trim(),
    email: document.getElementById('tm-email').value.trim(),
    phone: document.getElementById('tm-phone').value.trim(),
    regNumber: document.getElementById('tm-reg').value.trim(),
    role: document.getElementById('tm-role').value,
    status: document.getElementById('tm-status').value
  };

  if (!id) {
    payload.password = document.getElementById('tm-password').value;
  }

  try {
    if (id) {
      await api(`/api/admin/tenants/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) });
      showBanner('Tenant updated successfully.', 'success');
    } else {
      await api('/api/admin/tenants', { method: 'POST', body: JSON.stringify(payload) });
      showBanner('New tenant created successfully.', 'success');
    }
    document.getElementById('tenant-modal').classList.add('hidden');
    await loadDashboard();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

function openResetPasswordModal(tenantId) {
  const t = allTenants.find((x) => x.id === tenantId);
  if (!t) return;
  document.getElementById('rp-tenant-id').value = t.id;
  document.getElementById('rp-tenant-label').textContent = `Setting new password for ${t.fullName} (${t.email})`;
  document.getElementById('rp-new-password').value = '';
  document.getElementById('reset-pwd-error').classList.add('hidden');
  document.getElementById('reset-pwd-modal').classList.remove('hidden');
}

async function saveResetPasswordForm(e) {
  e.preventDefault();
  const errEl = document.getElementById('reset-pwd-error');
  errEl.classList.add('hidden');
  const id = document.getElementById('rp-tenant-id').value;
  const newPassword = document.getElementById('rp-new-password').value;
  try {
    await api(`/api/admin/tenants/${encodeURIComponent(id)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword })
    });
    document.getElementById('reset-pwd-modal').classList.add('hidden');
    showBanner('Tenant password reset successfully.', 'success');
    await loadDashboard();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

async function toggleTenantStatus(tenantId) {
  const t = allTenants.find((x) => x.id === tenantId);
  if (!t) return;
  const nextStatus = t.status === 'active' ? 'suspended' : 'active';
  const verb = t.status === 'pending' ? 'Approve' : (nextStatus === 'suspended' ? 'Suspend' : 'Activate');
  if (!confirm(`${verb} tenant "${t.fullName}" (${t.email})?`)) return;
  try {
    await api(`/api/admin/tenants/${encodeURIComponent(tenantId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus })
    });
    showBanner(`Tenant ${t.email} is now ${nextStatus}.`, 'success');
    await loadDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
}

async function deleteTenant(tenantId) {
  const t = allTenants.find((x) => x.id === tenantId);
  if (!t) return;
  if (!confirm(`PERMANENTLY DELETE tenant "${t.fullName}" (${t.email}) and ALL their patients, prescriptions, and templates? This cannot be undone.`)) return;
  try {
    await api(`/api/admin/tenants/${encodeURIComponent(tenantId)}`, { method: 'DELETE' });
    showBanner(`Deleted tenant ${t.email}.`, 'success');
    await loadDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
}

async function enterWorkspace(tenantId) {
  try {
    const res = await api(`/api/admin/tenants/${encodeURIComponent(tenantId)}/impersonate`, { method: 'POST' });
    window.location.href = res.redirectTo || '/rx';
  } catch (err) {
    showBanner(err.message, 'error');
  }
}

async function inspectTenant(tenantId) {
  inspectedTenantId = tenantId;
  const modal = document.getElementById('inspect-modal');
  const body = document.getElementById('inspect-body');
  const enterBtn = document.getElementById('inspect-enter-btn');
  body.innerHTML = 'Loading tenant details…';
  modal.classList.remove('hidden');

  try {
    const data = await api(`/api/admin/tenants/${encodeURIComponent(tenantId)}/summary`);
    const t = data.tenant;
    document.getElementById('inspect-title').textContent = `Inspect Tenant: ${t.fullName}`;
    enterBtn.classList.toggle('hidden', t.status !== 'active');

    const patientsHtml = data.recentPatients.length
      ? data.recentPatients.map((p) => `<li><code>${esc(p.id)}</code> — ${esc(p.name || 'Unnamed')} (${esc(p.phone || 'no phone')})</li>`).join('')
      : '<li style="color:var(--muted);">No patients yet.</li>';

    const rxHtml = data.recentPrescriptions.length
      ? data.recentPrescriptions.map((r) => `<li><code>${esc(r.id)}</code> — ${esc(r.patientName || 'Patient')} · ${r.medicineCount} med(s) · ${esc((r.diagnosis || []).join(', ') || 'No Dx')}</li>`).join('')
      : '<li style="color:var(--muted);">No prescriptions yet.</li>';

    const storeCounts = Object.entries(data.storeCounts || {}).map(([k, v]) => `${esc(k)}: <strong>${v}</strong>`).join(' · ') || 'No KV records';

    body.innerHTML = `
      <div style="display:grid;gap:12px;">
        <div style="padding:12px;background:var(--surface-2);border-radius:8px;">
          <div><strong>Email:</strong> ${esc(t.email)} · <strong>Role:</strong> ${esc(t.role)} · <strong>Status:</strong> ${esc(t.status)}</div>
          <div><strong>Clinic:</strong> ${esc(t.clinicName || '—')} · <strong>Phone:</strong> ${esc(t.phone || '—')} · <strong>Reg No:</strong> ${esc(t.regNumber || '—')}</div>
          <div style="font-size:12px;color:var(--muted);margin-top:4px;">Tenant ID: <code>${esc(t.id)}</code> · Created: ${esc(formatDate(t.createdAt))} · Stores: ${storeCounts}</div>
        </div>
        <div class="form-row-2">
          <div>
            <h4 style="margin:0 0 6px;">Recent Patients (${data.recentPatients.length})</h4>
            <ul style="margin:0;padding-left:18px;font-size:12.5px;">${patientsHtml}</ul>
          </div>
          <div>
            <h4 style="margin:0 0 6px;">Recent Prescriptions (${data.recentPrescriptions.length})</h4>
            <ul style="margin:0;padding-left:18px;font-size:12.5px;">${rxHtml}</ul>
          </div>
        </div>
      </div>
    `;
  } catch (err) {
    body.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
}

function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function esc(str) {
  return String(str || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
