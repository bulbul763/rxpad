/**
 * templates.js
 * Advice templates (Bengali + English) and the structured O/E
 * (on-examination) sections used by the app.
 */

// The old built-in advice list. It is no longer offered: these entries are deleted
// from the database on start-up (see removeLegacyAdvice). The new built-in advice
// lives in advice-catalog.js, grouped by disease.
const LEGACY_DEMO_ADVICE = [
  'নিয়মিত ঔষধ খাবেন।',
  'পর্যাপ্ত পানি পান করবেন।',
  'ভারী কাজ করবেন না।',
  'পর্যাপ্ত বিশ্রাম নেবেন।',
  'ধূমপান থেকে বিরত থাকবেন।',
  'লবণ কম খাবেন।',
  'তেল ও চর্বিযুক্ত খাবার এড়িয়ে চলবেন।',
  '১৫ দিন পরে আসবেন।',
  '৭ দিন পরে ফলোআপ করবেন।',
  'প্রয়োজনে দ্রুত যোগাযোগ করবেন।',
  'Take medications regularly.',
  'Avoid strenuous activity.',
  'Drink plenty of water.',
  'Get adequate rest.',
  'Follow up after 7 days.',
  'Follow up after 15 days.',
  'Contact immediately if symptoms worsen.'
];

/** Removes the previous built-in advice from the database; anything the doctor typed themselves is kept. */
async function removeLegacyAdvice() {
  const all = await db.getAll('adviceTemplates');
  for (const a of all) {
    if (LEGACY_DEMO_ADVICE.includes(a.text)) await db.delete('adviceTemplates', a.id);
  }
  invalidateAdviceCache();
}

let _adviceCache = null;
async function getAllAdviceCached() {
  if (!_adviceCache) _adviceCache = await db.getAll('adviceTemplates');
  return _adviceCache;
}
function invalidateAdviceCache() { _adviceCache = null; }

// The doctor's working copy of the disease advice: [{ id, title, items: [{ id, text }] }].
// Starts from BUILTIN_ADVICE; edited in Settings -> Advice or from the Rx screen; saved in settings.adviceCatalog.
const ADVICE_CATALOG = [];

function newAdviceId() {
  return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function builtinAdviceGroups(legacyEdits) {
  return BUILTIN_ADVICE.map((g, gi) => {
    const edited = legacyEdits && Array.isArray(legacyEdits[g.title]) && legacyEdits[g.title].length === g.items.length ? legacyEdits[g.title] : g.items;
    return { id: `b${gi}`, title: g.title, items: edited.map((text, ii) => ({ id: `b${gi}_${ii}`, text })) };
  });
}

/** Fills ADVICE_CATALOG from the saved settings (or the built-in list the first time). */
function loadAdviceCatalog(settings) {
  const saved = settings && settings.adviceCatalog;
  let groups;
  if (Array.isArray(saved)) {
    groups = saved
      .filter((g) => g && typeof g.title === 'string' && Array.isArray(g.items))
      .map((g) => ({ id: g.id || newAdviceId(), title: g.title, items: g.items.filter((it) => it && typeof it.text === 'string').map((it) => ({ id: it.id || newAdviceId(), text: it.text })) }));
  } else {
    groups = builtinAdviceGroups(settings && settings.adviceCatalogEdits);
  }
  ADVICE_CATALOG.splice(0, ADVICE_CATALOG.length, ...groups);
}

function getCatalogAdviceFlat() {
  return ADVICE_CATALOG.flatMap((g) => g.items.map((it) => ({ text: it.text, heading: g.title, gid: g.id, iid: it.id })));
}

// Built-in (disease-grouped) advice + the doctor's own typed advice.
async function searchAdvice(query, limit = 20) {
  const custom = await getAllAdviceCached();
  const catalog = getCatalogAdviceFlat();
  const seen = new Set(catalog.map((a) => a.text.toLowerCase()));
  const pool = [...catalog, ...custom.filter((a) => !seen.has(a.text.toLowerCase()))];
  const q = query.trim().toLowerCase();
  if (!q) return pool.slice(0, limit);
  return pool.filter((a) => a.text.toLowerCase().includes(q) || (a.heading || '').toLowerCase().includes(q)).slice(0, limit);
}

async function addCustomAdvice(text) {
  const clean = (text || '').trim();
  if (!clean) return;
  const all = await getAllAdviceCached();
  if (all.some((a) => a.text.toLowerCase() === clean.toLowerCase())) return;
  await db.put('adviceTemplates', { text: clean });
  invalidateAdviceCache();
}

/* ---------- Common chief-complaint suggestions ---------- */

const COMMON_COMPLAINTS = [
  'Fever', 'Headache', 'Cough', 'Shortness of breath', 'Chest pain', 'Abdominal pain',
  'Vomiting', 'Diarrhea', 'Dizziness', 'Weakness', 'Back pain', 'Joint pain',
  'Numbness', 'Seizure', 'Loss of consciousness', 'Sore throat', 'Constipation',
  'Nausea', 'Palpitation', 'Burning micturition', 'Loss of appetite', 'Weight loss'
];

/* ---------- Structured O/E templates ---------- */
/* Each section: key, label, and a list of fields.
   Field types: 'text' (free text), 'select' (predefined + custom), 'chips' (multi-select tags) */

const OE_SECTIONS = {
  general: {
    label: 'General Examination',
    fields: [
      { key: 'appearance', label: 'General Appearance', type: 'select', options: ['Ill looking', 'Well looking', 'Toxic looking', 'Cachexic'] },
      { key: 'consciousness', label: 'Consciousness', type: 'select', options: ['Conscious', 'Drowsy', 'Unconscious'] },
      { key: 'orientation', label: 'Orientation', type: 'select', options: ['Oriented', 'Disoriented'] },
      { key: 'pallor', label: 'Pallor', type: 'select', options: ['Absent', 'Present'] },
      { key: 'jaundice', label: 'Jaundice', type: 'select', options: ['Absent', 'Present'] },
      { key: 'cyanosis', label: 'Cyanosis', type: 'select', options: ['Absent', 'Present'] },
      { key: 'clubbing', label: 'Clubbing', type: 'select', options: ['Absent', 'Present'] },
      { key: 'lymphNodes', label: 'Lymph Nodes', type: 'select', options: ['Not palpable', 'Palpable'] },
      { key: 'edema', label: 'Edema', type: 'select', options: ['Absent', 'Present'] },
      { key: 'dehydration', label: 'Dehydration', type: 'select', options: ['Absent', 'Mild', 'Moderate', 'Severe'] }
    ]
  },
  vitals: {
    label: 'Vital Signs',
    fields: [
      { key: 'bp', label: 'BP', type: 'bp', unit: 'mmHg' },
      { key: 'pulse', label: 'Pulse', type: 'text', unit: 'bpm', placeholder: '78' },
      { key: 'temperature', label: 'Temperature', type: 'text', unit: '°F', placeholder: '98.6' },
      { key: 'spo2', label: 'SpO2', type: 'text', unit: '%', placeholder: '98' },
      { key: 'rr', label: 'Respiratory Rate', type: 'text', unit: '/min', placeholder: '18' },
      { key: 'weight', label: 'Weight', type: 'text', unit: 'kg', placeholder: '68' },
      { key: 'height', label: 'Height', type: 'height', placeholder: '68' },
      { key: 'bmi', label: 'BMI', type: 'computed', unit: 'kg/m²' }
    ]
  },
  chest: {
    label: 'Respiratory / Chest',
    fields: [
      { key: 'inspection', label: 'Inspection', type: 'select', options: ['Normal'] },
      { key: 'palpation', label: 'Palpation', type: 'select', options: ['Normal'] },
      { key: 'percussion', label: 'Percussion', type: 'select', options: ['Resonant', 'Dull'] },
      { key: 'auscultation', label: 'Auscultation', type: 'chips', options: ['Normal', 'Crepitations', 'Wheeze', 'Rhonchi', 'Reduced air entry', 'Bronchial breath sound'] }
    ]
  },
  cvs: {
    label: 'Cardiovascular (CVS)',
    fields: [
      { key: 'inspection', label: 'Inspection', type: 'select', options: ['Normal'] },
      { key: 'palpation', label: 'Palpation', type: 'select', options: ['Apex beat normal', 'Displaced apex beat'] },
      { key: 'auscultation', label: 'Auscultation', type: 'chips', options: ['S1 S2 normal', 'Murmur', 'Added sound', 'Irregular rhythm'] }
    ]
  },
  abdomen: {
    label: 'Abdomen',
    fields: [
      { key: 'inspection', label: 'Inspection', type: 'select', options: ['Normal', 'Distended', 'Scar mark'] },
      { key: 'palpation', label: 'Palpation', type: 'chips', options: ['Soft', 'Tender', 'Guarding', 'Rigidity', 'Organomegaly'] },
      { key: 'percussion', label: 'Percussion', type: 'select', options: ['Normal', 'Shifting dullness'] },
      { key: 'auscultation', label: 'Auscultation', type: 'select', options: ['Bowel sound normal', 'Bowel sound absent', 'Bowel sound increased'] }
    ]
  },
  cns: {
    label: 'Neurological (CNS)',
    fields: [
      { key: 'higherMental', label: 'Higher Mental Function', type: 'text' },
      { key: 'cranialNerves', label: 'Cranial Nerves', type: 'select', options: ['Intact', 'Deficit present'] },
      { key: 'motorBulk', label: 'Motor - Bulk', type: 'text' },
      { key: 'motorTone', label: 'Motor - Tone', type: 'select', options: ['Normal', 'Increased', 'Decreased'] },
      { key: 'motorPower', label: 'Motor - Power', type: 'text', placeholder: 'e.g. 5/5 all limbs' },
      { key: 'reflexes', label: 'Reflexes', type: 'text' },
      { key: 'sensory', label: 'Sensory', type: 'select', options: ['Intact', 'Impaired'] },
      { key: 'coordination', label: 'Coordination', type: 'select', options: ['Normal', 'Impaired'] },
      { key: 'gait', label: 'Gait', type: 'select', options: ['Normal', 'Abnormal'] },
      { key: 'cerebellar', label: 'Cerebellar', type: 'select', options: ['Normal', 'Abnormal'] },
      { key: 'plantar', label: 'Plantar', type: 'select', options: ['Flexor bilaterally', 'Extensor'] }
    ]
  },
  musculoskeletal: {
    label: 'Musculoskeletal',
    fields: [
      { key: 'inspection', label: 'Inspection', type: 'text' },
      { key: 'swelling', label: 'Swelling', type: 'select', options: ['Absent', 'Present'] },
      { key: 'site', label: 'Site', type: 'text' },
      { key: 'size', label: 'Size', type: 'text' },
      { key: 'shape', label: 'Shape', type: 'text' },
      { key: 'tenderness', label: 'Tenderness', type: 'select', options: ['Absent', 'Present'] },
      { key: 'rom', label: 'Range of Motion', type: 'select', options: ['Full', 'Restricted'] },
      { key: 'deformity', label: 'Deformity', type: 'select', options: ['Absent', 'Present'] }
    ]
  }
};

const OE_SECTION_ORDER = ['general', 'vitals', 'chest', 'cvs', 'abdomen', 'cns', 'musculoskeletal'];
