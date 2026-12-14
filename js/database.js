/**
 * database.js
 * Multi-tenant API-backed persistence adapter (backed by Node.js + SQLite via @libsql/client).
 * Preserves the exact async Interface used by RxPad modules while isolating all data per tenant.
 */

const STORES = {
  patients: 'id',
  prescriptions: 'id',
  medicines: 'id',
  investigations: 'id',
  adviceTemplates: 'id',
  oeTemplates: 'id',
  myItems: 'id',
  treatmentTemplates: 'id',
  medicinePreferences: 'key',
  settings: 'key'
};

const AUTO_INC_STORES = new Set([
  'medicines',
  'investigations',
  'adviceTemplates',
  'oeTemplates',
  'myItems',
  'treatmentTemplates'
]);

function cloneRecord(obj) {
  return obj === null || obj === undefined ? obj : JSON.parse(JSON.stringify(obj));
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  if (res.status === 401 || res.status === 403) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    throw new Error('Authentication required');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `API request failed (${res.status})`);
  }
  return data;
}

class Database {
  constructor() {
    this.ready = false;
    this.cache = new Map();
    for (const s of Object.keys(STORES)) {
      this.cache.set(s, new Map());
    }
    this._localAutoSeq = new Map();
  }

  _keyField(storeName) {
    return STORES[storeName] || 'id';
  }

  _storeMap(storeName) {
    if (!this.cache.has(storeName)) {
      this.cache.set(storeName, new Map());
    }
    return this.cache.get(storeName);
  }

  _setLocal(storeName, item) {
    const kf = this._keyField(storeName);
    const key = item[kf];
    if (key === undefined || key === null) return;
    this._storeMap(storeName).set(String(key), cloneRecord(item));
  }

  async open() {
    if (this.ready) return this;
    const bootstrap = await apiJson('/api/db/bootstrap', { method: 'GET' });
    window.RX_SESSION = {
      user: bootstrap.user || null,
      tenant: bootstrap.tenant || null,
      impersonating: Boolean(bootstrap.impersonating)
    };

    const stores = bootstrap.stores || {};
    for (const storeName of Object.keys(STORES)) {
      const map = this._storeMap(storeName);
      map.clear();
      const rows = Array.isArray(stores[storeName]) ? stores[storeName] : [];
      for (const item of rows) {
        this._setLocal(storeName, item);
      }
    }

    this.ready = true;
    return this;
  }

  async put(storeName, value) {
    const kf = this._keyField(storeName);
    const item = cloneRecord(value);
    const res = await apiJson(`/api/db/${encodeURIComponent(storeName)}/item`, {
      method: 'PUT',
      body: JSON.stringify({ item })
    });
    if (res.key !== null && res.key !== undefined && (item[kf] === undefined || item[kf] === null || item[kf] === '')) {
      item[kf] = res.key;
    }
    this._setLocal(storeName, item);
    return item[kf];
  }

  async bulkPut(storeName, values) {
    if (!Array.isArray(values) || values.length === 0) return;
    const kf = this._keyField(storeName);
    const items = values.map((v) => cloneRecord(v));
    const res = await apiJson(`/api/db/${encodeURIComponent(storeName)}/bulk-put`, {
      method: 'POST',
      body: JSON.stringify({ items })
    });
    const keys = Array.isArray(res.keys) ? res.keys : [];
    items.forEach((item, idx) => {
      if ((item[kf] === undefined || item[kf] === null || item[kf] === '') && keys[idx] !== undefined) {
        item[kf] = keys[idx];
      }
      this._setLocal(storeName, item);
    });
  }

  async bulkDelete(storeName, keys) {
    if (!Array.isArray(keys) || keys.length === 0) return;
    await apiJson(`/api/db/${encodeURIComponent(storeName)}/bulk-delete`, {
      method: 'POST',
      body: JSON.stringify({ keys })
    });
    const map = this._storeMap(storeName);
    keys.forEach((k) => map.delete(String(k)));
  }

  async get(storeName, key) {
    const rec = this._storeMap(storeName).get(String(key));
    return rec ? cloneRecord(rec) : null;
  }

  async getAll(storeName) {
    return Array.from(this._storeMap(storeName).values()).map((r) => cloneRecord(r));
  }

  async delete(storeName, key) {
    await apiJson(`/api/db/${encodeURIComponent(storeName)}/item/${encodeURIComponent(String(key))}`, {
      method: 'DELETE'
    });
    this._storeMap(storeName).delete(String(key));
  }

  async clear(storeName) {
    await apiJson(`/api/db/${encodeURIComponent(storeName)}`, { method: 'DELETE' });
    this._storeMap(storeName).clear();
  }

  async clearAll() {
    await apiJson('/api/db', { method: 'DELETE' });
    for (const s of Object.keys(STORES)) {
      this._storeMap(s).clear();
    }
  }

  async count(storeName) {
    return this._storeMap(storeName).size;
  }
}

const db = new Database();

/* ---------- ID generation (server-atomic per tenant) ---------- */

async function generateDailyId(prefix) {
  const res = await apiJson(`/api/db/generate-id/${encodeURIComponent(prefix)}`, {
    method: 'POST'
  });
  return res.id;
}

const generatePatientId = () => generateDailyId('PT');
const generatePrescriptionId = () => generateDailyId('RX');
