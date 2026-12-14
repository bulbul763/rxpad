/**
 * custom-items.js
 * "My Items" — a small persistent store for things the doctor types that
 * aren't in the built-in catalogs (diagnoses, history findings, etc.).
 * Kept separate from the built-in lists so re-importing/updating a built-in
 * dataset never overwrites a doctor's own custom entries.
 */

const _myItemsCache = {};

async function getCustomItems(category) {
  if (_myItemsCache[category]) return _myItemsCache[category];
  const all = await db.getAll('myItems');
  const items = all.filter((i) => i.category === category).map((i) => i.text);
  _myItemsCache[category] = items;
  return items;
}

async function saveCustomItem(category, text) {
  const clean = (text || '').trim();
  if (!clean) return;
  const existing = await getCustomItems(category);
  if (existing.some((t) => t.toLowerCase() === clean.toLowerCase())) return;
  await db.put('myItems', { category, text: clean, createdAt: new Date().toISOString() });
  delete _myItemsCache[category];
}

async function deleteCustomItem(id) {
  await db.delete('myItems', id);
  for (const k in _myItemsCache) delete _myItemsCache[k];
}

async function getAllCustomItemsRaw() {
  return db.getAll('myItems');
}

/* ---------- Checklist constants (Previous History / Diagnosis) ---------- */

const DEFAULT_DISEASE_HISTORY_OPTIONS = [
  'Diabetes Mellitus (DM)', 'Hypertension (HTN)', 'Ischemic Heart Disease (IHD)',
  'Bronchial Asthma', 'COPD', 'Tuberculosis', 'Chronic Kidney Disease (CKD)',
  'Chronic Liver Disease (CLD)', 'Stroke / CVA', 'Epilepsy', 'Thyroid Disease',
  'Dyslipidemia', 'Heart Failure', 'Rheumatoid Arthritis', 'Cancer / Malignancy',
  'Previous Surgery'
];

const FAMILY_HISTORY_OPTIONS = [
  'Diabetes Mellitus', 'Hypertension', 'Ischemic Heart Disease', 'Stroke',
  'Bronchial Asthma', 'Tuberculosis', 'Cancer', 'Kidney Disease'
];

const ALLERGY_OPTIONS = [
  'No Known Drug Allergy', 'Penicillin', 'Sulfa', 'NSAIDs', 'Aspirin'
];

const GYNAE_HISTORY_OPTIONS = [
  'PCOS', 'Fibroid', 'Endometriosis', 'Ovarian cyst', 'PID',
  'Abnormal uterine bleeding', 'Infertility', 'Previous ectopic pregnancy',
  'Previous cervical disease', 'Previous gynaecological surgery'
];

async function getGynaeHistoryOptions() {
  const custom = await getCustomItems('gynaeHistoryOption');
  return [...GYNAE_HISTORY_OPTIONS, ...custom];
}

const DIAGNOSIS_CATEGORIES = {
  'Respiratory': ['Pneumonia', 'Pleural Effusion', 'Bronchial Asthma', 'COPD', 'Acute Bronchitis', 'Upper Respiratory Tract Infection', 'Pulmonary Tuberculosis', 'Pulmonary Edema', 'Pneumothorax'],
  'Cardiovascular': ['Hypertension', 'Ischemic Heart Disease', 'Heart Failure', 'Acute Coronary Syndrome', 'Arrhythmia'],
  'Neurology': ['Migraine', 'Epilepsy', 'Stroke / CVA', 'Tension Headache', 'Peripheral Neuropathy', 'Vertigo'],
  'Gastrointestinal': ['Gastritis', 'Peptic Ulcer Disease', 'GERD', 'Gastroenteritis', 'Hepatitis', 'Fatty Liver Disease'],
  'Infectious / Skin': ['Cellulitis', 'Dengue', 'Malaria', 'Typhoid Fever', 'Viral Fever', 'Urinary Tract Infection'],
  'Endocrine / Metabolic': ['Diabetes Mellitus', 'Hypothyroidism', 'Hyperthyroidism', 'Dyslipidemia'],
  'Musculoskeletal': ['Osteoarthritis', 'Rheumatoid Arthritis', 'Low Back Pain', 'Cervical Spondylosis']
};

/* Disease-history checklist is editable via Settings; custom additions are
   stored as myItems category 'diseaseHistoryOption' and merged with the
   defaults above. */
async function getDiseaseHistoryOptions() {
  const custom = await getCustomItems('diseaseHistoryOption');
  return [...DEFAULT_DISEASE_HISTORY_OPTIONS, ...custom];
}
