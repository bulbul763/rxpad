/**
 * medicines.js
 * Search/import helpers for the medicine database.
 *
 * The primary dataset is window.MEDICINE_DATABASE (~40,600 Bangladesh
 * brand/generic/manufacturer/strength/dosage-form records), defined as a
 * plain JS array in assets/medicines-data.js and loaded via a normal
 * <script src="assets/medicines-data.js"> BEFORE this file — never via
 * fetch(). That keeps the whole app working from file:// with no server,
 * no localhost, and no network access at all. It's a point-in-time
 * snapshot, not a live or officially verified feed — treat it as a helpful
 * starting point, not a guaranteed-current source of truth, and re-import
 * an updated CSV/JSON via Settings when you have one.
 *
 * DEMO_MEDICINES below is only a small fallback used if
 * window.MEDICINE_DATABASE isn't present for some reason (e.g. the script
 * tag was removed or renamed).
 */

const DEMO_MEDICINES = [
  { brandName: 'Napa', genericName: 'Paracetamol', strength: '500 mg', dosageForm: 'Tablet', manufacturer: 'Beximco', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['1', '1/2'], defaultSchedule: ['1+1+1', 'SOS'] },
  { brandName: 'Napa Extra', genericName: 'Paracetamol + Caffeine', strength: '500 mg+65 mg', dosageForm: 'Tablet', manufacturer: 'Beximco', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['1'], defaultSchedule: ['SOS'] },
  { brandName: 'Ace', genericName: 'Paracetamol', strength: '500 mg', dosageForm: 'Tablet', manufacturer: 'Square', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['1'], defaultSchedule: ['1+1+1'] },
  { brandName: 'Seclo', genericName: 'Omeprazole', strength: '20 mg', dosageForm: 'Capsule', manufacturer: 'Square', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Before Meal', commonDoses: ['1'], defaultSchedule: ['1+0+0', '1+0+1'] },
  { brandName: 'Losectil', genericName: 'Omeprazole', strength: '20 mg', dosageForm: 'Capsule', manufacturer: 'Incepta', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Before Meal', commonDoses: ['1'], defaultSchedule: ['1+0+0'] },
  { brandName: 'Maxpro', genericName: 'Esomeprazole', strength: '20 mg', dosageForm: 'Tablet', manufacturer: 'Renata', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Before Meal', commonDoses: ['1'], defaultSchedule: ['1+0+0'] },
  { brandName: 'Amdocal', genericName: 'Amlodipine', strength: '5 mg', dosageForm: 'Tablet', manufacturer: 'ACME', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Any Time', commonDoses: ['1'], defaultSchedule: ['0+0+1', '1+0+0'] },
  { brandName: 'Amlocard', genericName: 'Amlodipine', strength: '5 mg', dosageForm: 'Tablet', manufacturer: 'Square', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Any Time', commonDoses: ['1'], defaultSchedule: ['1+0+0'] },
  { brandName: 'Amoxin', genericName: 'Amoxicillin', strength: '500 mg', dosageForm: 'Capsule', manufacturer: 'ACI', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['1'], defaultSchedule: ['1+1+1'] },
  { brandName: 'Amodis', genericName: 'Metronidazole', strength: '400 mg', dosageForm: 'Tablet', manufacturer: 'Square', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['1'], defaultSchedule: ['1+1+1'] },
  { brandName: 'Azin', genericName: 'Azithromycin', strength: '500 mg', dosageForm: 'Tablet', manufacturer: 'Square', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Before Meal', commonDoses: ['1'], defaultSchedule: ['1+0+0'] },
  { brandName: 'Ceevit', genericName: 'Vitamin C', strength: '250 mg', dosageForm: 'Tablet', manufacturer: 'Square', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['1'], defaultSchedule: ['0+1+0'] },
  { brandName: 'Cef-3', genericName: 'Cefixime', strength: '200 mg', dosageForm: 'Tablet', manufacturer: 'ACME', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['1'], defaultSchedule: ['1+0+1'] },
  { brandName: 'Ciprocin', genericName: 'Ciprofloxacin', strength: '500 mg', dosageForm: 'Tablet', manufacturer: 'Square', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['1'], defaultSchedule: ['1+0+1'] },
  { brandName: 'Dexorange', genericName: 'Iron + Folic Acid + B12', strength: 'Syrup', dosageForm: 'Syrup', manufacturer: 'Franco-Indian', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['10 ml'], defaultSchedule: ['1+0+1'] },
  { brandName: 'Fexo', genericName: 'Fexofenadine', strength: '120 mg', dosageForm: 'Tablet', manufacturer: 'Square', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Any Time', commonDoses: ['1'], defaultSchedule: ['0+0+1'] },
  { brandName: 'Flexibact', genericName: 'Levofloxacin', strength: '500 mg', dosageForm: 'Tablet', manufacturer: 'ACI', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['1'], defaultSchedule: ['1+0+0'] },
  { brandName: 'Monas', genericName: 'Montelukast', strength: '10 mg', dosageForm: 'Tablet', manufacturer: 'Beacon', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Bedtime', commonDoses: ['1'], defaultSchedule: ['0+0+1'] },
  { brandName: 'Napa Syrup', genericName: 'Paracetamol', strength: '120 mg/5 ml', dosageForm: 'Syrup', manufacturer: 'Beximco', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['5 ml'], defaultSchedule: ['SOS'] },
  { brandName: 'Opton', genericName: 'Omeprazole', strength: '20 mg', dosageForm: 'Capsule', manufacturer: 'ACME', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Before Meal', commonDoses: ['1'], defaultSchedule: ['1+0+0'] },
  { brandName: 'Osartil', genericName: 'Olmesartan', strength: '20 mg', dosageForm: 'Tablet', manufacturer: 'Square', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Any Time', commonDoses: ['1'], defaultSchedule: ['1+0+0'] },
  { brandName: 'Pantonix', genericName: 'Pantoprazole', strength: '40 mg', dosageForm: 'Tablet', manufacturer: 'Beximco', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Before Meal', commonDoses: ['1'], defaultSchedule: ['1+0+0'] },
  { brandName: 'Rivotril', genericName: 'Clonazepam', strength: '0.5 mg', dosageForm: 'Tablet', manufacturer: 'Roche', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Bedtime', commonDoses: ['1/2', '1'], defaultSchedule: ['0+0+1'] },
  { brandName: 'Sergel', genericName: 'Esomeprazole', strength: '20 mg', dosageForm: 'Capsule', manufacturer: 'Healthcare Pharma', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Before Meal', commonDoses: ['1'], defaultSchedule: ['1+0+0'] },
  { brandName: 'Tofen', genericName: 'Ketotifen', strength: '1 mg', dosageForm: 'Tablet', manufacturer: 'Novartis', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['1'], defaultSchedule: ['0+0+1'] },
  { brandName: 'Zimax', genericName: 'Azithromycin', strength: '500 mg', dosageForm: 'Tablet', manufacturer: 'Square', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Before Meal', commonDoses: ['1'], defaultSchedule: ['1+0+0'] },
  { brandName: 'Rineck', genericName: 'Ranitidine', strength: '150 mg', dosageForm: 'Tablet', manufacturer: 'Radiant', country: 'Bangladesh', route: 'Oral', mealInstruction: 'Before Meal', commonDoses: ['1'], defaultSchedule: ['1+0+1'] },
  { brandName: 'Insulin Mixtard', genericName: 'Insulin (Biphasic Isophane)', strength: '100 IU/ml', dosageForm: 'Injection', manufacturer: 'Novo Nordisk', country: 'Bangladesh', route: 'SC', mealInstruction: 'Before Meal', commonDoses: ['as advised'], defaultSchedule: ['Custom'] },
  { brandName: 'Ventolin', genericName: 'Salbutamol', strength: '100 mcg/dose', dosageForm: 'Inhaler', manufacturer: 'GSK', country: 'Bangladesh', route: 'Inhalation', mealInstruction: 'Any Time', commonDoses: ['2 puffs'], defaultSchedule: ['SOS'] },
  { brandName: 'Metfor', genericName: 'Metformin', strength: '500 mg', dosageForm: 'Tablet', manufacturer: 'Beximco', country: 'Bangladesh', route: 'Oral', mealInstruction: 'After Meal', commonDoses: ['1'], defaultSchedule: ['1+0+1'] }
];

const DOSAGE_FORMS = ['Tablet', 'Capsule', 'Syrup', 'Suspension', 'Injection', 'Cream', 'Ointment', 'Gel', 'Drops', 'Inhaler', 'Nebulizer', 'Suppository', 'Powder', 'Solution', 'Other'];
const ROUTES = ['Oral', 'IV', 'IM', 'SC', 'Topical', 'Inhalation', 'Nasal', 'Ophthalmic', 'Otic', 'Rectal', 'Vaginal', 'Sublingual', 'Other'];
const MEAL_INSTRUCTIONS = ['Before Meal', 'After Meal', 'With Meal', 'Empty Stomach', 'Any Time', 'Bedtime', 'Custom'];
const SCHEDULES = ['0+0+1', '0+1+0', '1+0+0', '1+1+0', '1+0+1', '0+1+1', '1+1+1', '1+1+1+1', '1/2+0+1', '1/2+1/2+1/2', 'SOS', 'STAT', 'OD', 'BD', 'TDS', 'QID', 'HS', 'PRN', 'Custom'];
// The updated dataset uses more specific dosage forms (e.g. "Eye Drops", "XR Tablet").
// Add every form found in the bundled data to the dropdown list so existing
// records show their real form instead of silently falling back to "Tablet".
if (typeof window !== 'undefined' && Array.isArray(window.MEDICINE_DATABASE)) {
  const _extraForms = new Set();
  window.MEDICINE_DATABASE.forEach((m) => { if (m.dosageForm && !DOSAGE_FORMS.includes(m.dosageForm)) _extraForms.add(m.dosageForm); });
  const _other = DOSAGE_FORMS.indexOf('Other');
  DOSAGE_FORMS.splice(_other >= 0 ? _other : DOSAGE_FORMS.length, 0, ...Array.from(_extraForms).sort());
}
const DURATIONS = ['1 day', '2 days', '3 days', '5 days', '7 days', '10 days', '14 days', '21 days', '1 month', '2 months', '3 months', 'Continue', 'Custom'];

/**
 * Professional short forms for dosage forms, e.g. "Tab." instead of
 * "TABLET". Only affects display (Rx cards, print, search results) — the
 * underlying dosageForm value stays the full word everywhere it's stored,
 * matched, or selected, so nothing else needs to know about this map.
 */
const DOSAGE_FORM_SHORT = {
  'Tablet': 'Tab.', 'Capsule': 'Cap.', 'Injection': 'Inj.', 'Syrup': 'Syp.',
  'Suspension': 'Susp.', 'Cream': 'Crm.', 'Ointment': 'Oint.', 'Inhaler': 'Inh.',
  'Suppository': 'Supp.', 'Powder': 'Pdr.', 'Solution': 'Soln.', 'Infusion': 'Inf.',
  'Nebulizer': 'Neb.', 'Drops': 'Drops', 'Gel': 'Gel', 'Other': 'Other'
};
function shortDosageForm(form) {
  if (!form) return '';
  if (DOSAGE_FORM_SHORT[form]) return DOSAGE_FORM_SHORT[form];
  // Composite forms from the dataset, e.g. "XR Tablet" -> "XR Tab.", "IV Injection" -> "IV Inj."
  const m = form.match(/^(.*\S)\s+(Tablet|Capsule|Injection|Syrup|Suspension|Cream|Ointment|Inhaler|Suppository|Powder|Solution|Infusion)$/);
  if (m) return `${m[1]} ${DOSAGE_FORM_SHORT[m[2]]}`;
  return form;
}

/**
 * Bump this whenever assets/medicines-data.js's contents change, so
 * existing installs (which already have medicines in IndexedDB from an
 * older bundle) get migrated instead of silently keeping stale data.
 * The old count>0 check used to skip seeding entirely once ANY medicine
 * existed — including the original 30-medicine seed from early versions
 * of this app — which is why upgrades never picked up the full dataset.
 */
const BUILT_IN_MEDICINE_DB_VERSION = 'bd-2026-10-21-40633';

async function seedMedicinesIfEmpty() {
  const bundled = (typeof window !== 'undefined' && Array.isArray(window.MEDICINE_DATABASE)) ? window.MEDICINE_DATABASE : [];
  const versionRec = await db.get('settings', 'medicineDatabaseVersion');
  const installedVersion = versionRec ? versionRec.value : null;

  if (bundled.length > 0 && installedVersion === BUILT_IN_MEDICINE_DB_VERSION) {
    // Already migrated to the current bundle — don't touch anything, keep startup fast.
    const existing = await db.getAll('medicines');
    const customCount = existing.filter((m) => m.isCustom === true).length;
    return { migrated: false, builtInCount: existing.length - customCount, customCount, total: existing.length, source: 'bangladesh' };
  }

  if (bundled.length > 0) {
    // Fresh install OR the bundled dataset version changed since last time.
    const existing = await db.getAll('medicines');
    const customMedicines = existing.filter((m) => m.isCustom === true);
    const builtInToRemove = existing.filter((m) => !m.isCustom);

    if (builtInToRemove.length) {
      await db.bulkDelete('medicines', builtInToRemove.map((m) => m.id));
    }

    const chunkSize = 2000;
    for (let i = 0; i < bundled.length; i += chunkSize) {
      await db.bulkPut('medicines', bundled.slice(i, i + chunkSize));
    }

    await db.put('settings', { key: 'medicineDatabaseVersion', value: BUILT_IN_MEDICINE_DB_VERSION });
    invalidateMedicineCache();

    console.log('Built-in medicines:', bundled.length);
    console.log('Old built-in records replaced:', builtInToRemove.length);
    console.log('Custom medicines preserved:', customMedicines.length);

    return { migrated: true, builtInCount: bundled.length, customCount: customMedicines.length, total: bundled.length + customMedicines.length, source: 'bangladesh' };
  }

  // No bundled dataset script present at all (e.g. assets/medicines-data.js
  // missing or failed to load). Only fall back to the small demo list if
  // the store is completely empty — never clobber existing data just
  // because the bundle happens to be unavailable on this particular load.
  const existingCount = await db.count('medicines');
  if (existingCount === 0) {
    console.warn('Built-in medicine database not found (expected window.MEDICINE_DATABASE from assets/medicines-data.js). Falling back to a small demo list. Make sure assets/medicines-data.js is present and loaded before medicines.js in index.html.');
    await db.bulkPut('medicines', DEMO_MEDICINES.map((m) => ({ ...m, favorite: false })));
    return { migrated: true, builtInCount: DEMO_MEDICINES.length, customCount: 0, total: DEMO_MEDICINES.length, source: 'demo' };
  }

  const existing = await db.getAll('medicines');
  const customCount = existing.filter((m) => m.isCustom === true).length;
  return { migrated: false, builtInCount: existing.length - customCount, customCount, total: existing.length, source: 'unknown' };
}

/* In-memory cache so autocomplete stays fast against a 20,000+ record store. */
let _medicineCache = null;
async function getAllMedicinesCached() {
  if (!_medicineCache) _medicineCache = await db.getAll('medicines');
  return _medicineCache;
}
function invalidateMedicineCache() { _medicineCache = null; }

async function searchMedicines(query, limit = 20) {
  const all = await getAllMedicinesCached();
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored = all
    .map((m) => {
      const brand = m.brandName.toLowerCase();
      const generic = (m.genericName || '').toLowerCase();
      let score = -1;
      if (brand.startsWith(q) || generic.startsWith(q)) score = 2;
      else if (brand.includes(q) || generic.includes(q)) score = 1;
      if (score >= 0) {
        if (m.favorite) score += 0.5;
        if (m.isCustom) score += 0.3;
      }
      return { m, score };
    })
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score || a.m.brandName.localeCompare(b.m.brandName))
    .slice(0, limit)
    .map((x) => x.m);
  return scored;
}

async function importMedicinesFromJSON(jsonArray) {
  if (!Array.isArray(jsonArray)) throw new Error('Expected a JSON array of medicine records.');
  const cleaned = jsonArray
    .filter((r) => r && r.brandName)
    .map((r) => ({
      brandName: String(r.brandName).trim(),
      genericName: String(r.genericName || '').trim(),
      strength: String(r.strength || '').trim(),
      dosageForm: String(r.dosageForm || 'Tablet').trim(),
      manufacturer: String(r.manufacturer || '').trim(),
      country: String(r.country || '').trim(),
      route: String(r.route || 'Oral').trim(),
      mealInstruction: String(r.mealInstruction || '').trim(),
      commonDoses: Array.isArray(r.commonDoses) ? r.commonDoses : [],
      defaultSchedule: Array.isArray(r.defaultSchedule) ? r.defaultSchedule : [],
      favorite: false
    }));
  await db.bulkPut('medicines', cleaned);
  invalidateMedicineCache();
  return cleaned.length;
}

function parseCSV(text) {
  // Minimal RFC4180-style CSV parser: handles quoted fields, embedded
  // commas/newlines inside quotes, and doubled "" escapes.
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { inQuotes = false; }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\r') {
      // skip, handled by \n
    } else if (c === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
    } else {
      field += c;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }

  const cleanedRows = rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
  if (cleanedRows.length < 2) return [];
  const headers = cleanedRows[0].map((h) => h.trim());
  return cleanedRows.slice(1).map((cells) => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = (cells[i] || '').trim(); });
    return obj;
  });
}

async function importMedicinesFromCSV(text) {
  const rows = parseCSV(text);
  return importMedicinesFromJSON(rows);
}
