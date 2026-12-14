/**
 * database.js
 * Thin promise-based wrapper around IndexedDB for the prescription app.
 * Stores: patients, prescriptions, medicines, investigations,
 *         adviceTemplates, oeTemplates, settings
 */

const DB_NAME = 'PrescriptionAppDB';
const DB_VERSION = 4;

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

class Database {
  constructor() {
    this.db = null;
  }

  async open() {
    if (this.db) return this.db;
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (evt) => {
        const db = evt.target.result;

        if (!db.objectStoreNames.contains('patients')) {
          const s = db.createObjectStore('patients', { keyPath: 'id' });
          s.createIndex('name', 'name', { unique: false });
          s.createIndex('phone', 'phone', { unique: false });
        }
        if (!db.objectStoreNames.contains('prescriptions')) {
          const s = db.createObjectStore('prescriptions', { keyPath: 'id' });
          s.createIndex('patientId', 'patientId', { unique: false });
          s.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('medicines')) {
          const s = db.createObjectStore('medicines', { keyPath: 'id', autoIncrement: true });
          s.createIndex('brandName', 'brandName', { unique: false });
          s.createIndex('genericName', 'genericName', { unique: false });
        }
        if (!db.objectStoreNames.contains('investigations')) {
          const s = db.createObjectStore('investigations', { keyPath: 'id', autoIncrement: true });
          s.createIndex('name', 'name', { unique: false });
          s.createIndex('category', 'category', { unique: false });
        }
        if (!db.objectStoreNames.contains('adviceTemplates')) {
          const s = db.createObjectStore('adviceTemplates', { keyPath: 'id', autoIncrement: true });
          s.createIndex('text', 'text', { unique: false });
        }
        if (!db.objectStoreNames.contains('oeTemplates')) {
          db.createObjectStore('oeTemplates', { keyPath: 'id', autoIncrement: true });
        }
        if (!db.objectStoreNames.contains('myItems')) {
          const s = db.createObjectStore('myItems', { keyPath: 'id', autoIncrement: true });
          s.createIndex('category', 'category', { unique: false });
        }
        if (!db.objectStoreNames.contains('treatmentTemplates')) {
          const s = db.createObjectStore('treatmentTemplates', { keyPath: 'id', autoIncrement: true });
          s.createIndex('diagnosis', 'diagnosis', { unique: false });
        }
        if (!db.objectStoreNames.contains('medicinePreferences')) {
          db.createObjectStore('medicinePreferences', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };

      req.onsuccess = (evt) => {
        this.db = evt.target.result;
        resolve(this.db);
      };
      req.onerror = (evt) => reject(evt.target.error);
      req.onblocked = () => reject(new Error('Database upgrade blocked. Please close other tabs of this app.'));
    });
  }

  tx(storeName, mode = 'readonly') {
    return this.db.transaction(storeName, mode).objectStore(storeName);
  }

  put(storeName, value) {
    return new Promise((resolve, reject) => {
      try {
        const req = this.tx(storeName, 'readwrite').put(value);
        req.onsuccess = () => resolve(req.result);
        req.onerror = (e) => reject(e.target.error);
      } catch (err) { reject(err); }
    });
  }

  bulkPut(storeName, values) {
    return new Promise((resolve, reject) => {
      try {
        const store = this.tx(storeName, 'readwrite');
        values.forEach((v) => store.put(v));
        store.transaction.oncomplete = () => resolve();
        store.transaction.onerror = (e) => reject(e.target.error);
      } catch (err) { reject(err); }
    });
  }

  bulkDelete(storeName, keys) {
    return new Promise((resolve, reject) => {
      try {
        const store = this.tx(storeName, 'readwrite');
        keys.forEach((k) => store.delete(k));
        store.transaction.oncomplete = () => resolve();
        store.transaction.onerror = (e) => reject(e.target.error);
      } catch (err) { reject(err); }
    });
  }

  get(storeName, key) {
    return new Promise((resolve, reject) => {
      try {
        const req = this.tx(storeName).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = (e) => reject(e.target.error);
      } catch (err) { reject(err); }
    });
  }

  getAll(storeName) {
    return new Promise((resolve, reject) => {
      try {
        const req = this.tx(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = (e) => reject(e.target.error);
      } catch (err) { reject(err); }
    });
  }

  delete(storeName, key) {
    return new Promise((resolve, reject) => {
      try {
        const req = this.tx(storeName, 'readwrite').delete(key);
        req.onsuccess = () => resolve();
        req.onerror = (e) => reject(e.target.error);
      } catch (err) { reject(err); }
    });
  }

  clear(storeName) {
    return new Promise((resolve, reject) => {
      try {
        const req = this.tx(storeName, 'readwrite').clear();
        req.onsuccess = () => resolve();
        req.onerror = (e) => reject(e.target.error);
      } catch (err) { reject(err); }
    });
  }

  clearAll() {
    return Promise.all(Object.keys(STORES).map((s) => this.clear(s)));
  }

  count(storeName) {
    return new Promise((resolve, reject) => {
      try {
        const req = this.tx(storeName).count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = (e) => reject(e.target.error);
      } catch (err) { reject(err); }
    });
  }
}

const db = new Database();

/* ---------- ID generation ---------- */

async function generateDailyId(prefix, storeName) {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const datePart = `${y}${m}${d}`;
  const key = `${prefix}-${datePart}`;

  const settingsKey = `seq_${key}`;
  let seqRec = await db.get('settings', settingsKey);
  let next = seqRec ? seqRec.value + 1 : 1;

  // Guard against collisions with existing records (e.g. after a restored backup).
  let candidate;
  do {
    candidate = `${key}-${String(next).padStart(4, '0')}`;
    const existing = await db.get(storeName, candidate);
    if (!existing) break;
    next += 1;
  } while (true);

  await db.put('settings', { key: settingsKey, value: next });
  return candidate;
}

const generatePatientId = () => generateDailyId('PT', 'patients');
const generatePrescriptionId = () => generateDailyId('RX', 'prescriptions');
