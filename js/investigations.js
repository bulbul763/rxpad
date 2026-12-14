/**
 * investigations.js
 * DEMO investigation list, organized by category, plus search/import helpers.
 */

const DEMO_INVESTIGATIONS = [
  ['CBC', 'Hematology'], ['ESR', 'Hematology'], ['Peripheral Blood Film', 'Hematology'],
  ['Blood Grouping', 'Hematology'], ['PT/INR', 'Hematology'], ['APTT', 'Hematology'],
  ['CRP', 'Biochemistry'], ['RBS', 'Diabetes'], ['FBS', 'Diabetes'],
  ['2HAB', 'Diabetes'], ['HbA1c', 'Diabetes'], ['Serum Creatinine', 'Renal Function'],
  ['Urea', 'Renal Function'], ['S. Electrolytes', 'Renal Function'], ['eGFR', 'Renal Function'],
  ['SGPT', 'Liver Function'], ['SGOT', 'Liver Function'], ['Serum Bilirubin', 'Liver Function'],
  ['Alkaline Phosphatase', 'Liver Function'], ['Serum Albumin', 'Liver Function'],
  ['TSH', 'Thyroid'], ['FT3', 'Thyroid'], ['FT4', 'Thyroid'],
  ['Troponin-I', 'Cardiac'], ['CK-MB', 'Cardiac'], ['Lipid Profile', 'Cardiac'], ['ECG', 'Cardiac'], ['Echocardiography', 'Cardiac'],
  ['Chest X-ray P/A View', 'Imaging'], ['USG of Whole Abdomen', 'Imaging'], ['USG of KUB', 'Imaging'], ['CT Brain', 'Imaging'], ['CT Chest', 'Imaging'],
  ['MRI Brain', 'Imaging'], ['MRI Spine', 'Imaging'], ['X-ray Knee Joint', 'Imaging'],
  ['EEG', 'Neurology'], ['Nerve Conduction Study', 'Neurology'],
  ['ICT for Malaria', 'Infectious Disease'], ['Widal Test', 'Infectious Disease'],
  ['Dengue NS1', 'Infectious Disease'], ['Dengue IgG/IgM', 'Infectious Disease'],
  ['HBsAg', 'Infectious Disease'], ['Anti-HCV', 'Infectious Disease'], ['VDRL', 'Infectious Disease'],
  ['COVID-19 Antigen', 'Infectious Disease'], ['Sputum for AFB', 'Infectious Disease'],
  ['Urine RE', 'Urine'], ['Urine C/S', 'Urine'], ['Urine for Pregnancy Test', 'Urine'],
  ['Stool R/E', 'Stool'], ['Stool for Occult Blood', 'Stool'],
  ['Serum Cortisol', 'Hormonal'], ['Prolactin', 'Hormonal'], ['FSH/LH', 'Hormonal'],
  ['ANA', 'Autoimmune'], ['RA Factor', 'Autoimmune'], ['ASO Titre', 'Autoimmune'], ['Anti-CCP', 'Autoimmune'],
  ['Serum Uric Acid', 'Others'], ['Serum Calcium', 'Others'], ['Vitamin D3', 'Others'], ['Vitamin B12', 'Others']
].map(([name, category]) => ({ name, category }));

/**
 * The same test used to exist under two names (e.g. "RBS (Random Blood Sugar)" and "RBS").
 * Each test now has ONE name. Run on every start-up (it is quick and safe to repeat):
 *  - old built-in names are renamed to the shared name,
 *  - exact duplicates are removed,
 *  - the two tests that were missing are added.
 * Investigations the doctor added themselves ("My Investigations") are never touched.
 */
const INVESTIGATION_RENAMES = [
  ['RBS (Random Blood Sugar)', 'RBS'], ['FBS (Fasting Blood Sugar)', 'FBS'], ['2hr ABF', '2HAB'],
  ['Creatinine', 'Serum Creatinine'], ['Electrolytes (Na/K/Cl)', 'S. Electrolytes'],
  ['SGPT (ALT)', 'SGPT'], ['SGOT (AST)', 'SGOT'], ['Total Bilirubin', 'Serum Bilirubin'],
  ['Free T3', 'FT3'], ['Free T4', 'FT4'], ['CXR (Chest X-ray)', 'Chest X-ray P/A View'],
  ['USG Abdomen', 'USG of Whole Abdomen'], ['Malaria Test (MP/RDT)', 'ICT for Malaria'],
  ['Routine Urine Examination (R/E)', 'Urine RE']
];
const INVESTIGATION_ADDITIONS = [['ASO Titre', 'Autoimmune'], ['USG of KUB', 'Imaging']];

/** Same test under different spellings counts as one (S. Creatinine = Creatinine = Serum Creatinine). */
function normInvKey(name) { return String(name || '').toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]+/g, ''); }
const INV_ALIAS = (() => {
  const m = {};
  INVESTIGATION_RENAMES.forEach(([oldName, newName]) => { m[normInvKey(oldName)] = newName; });
  ['S. Creatinine', 'S.Creatinine', 'Creatinine (Serum)'].forEach((n) => { m[normInvKey(n)] = 'Serum Creatinine'; });
  ['Urine R/E', 'Urine R/E (Routine)', 'Routine Urine Examination'].forEach((n) => { m[normInvKey(n)] = 'Urine RE'; });
  ['2hr ABF', '2 HAB', '2HABF'].forEach((n) => { m[normInvKey(n)] = '2HAB'; });
  return m;
})();
function canonicalInv(name) { const t = String(name || '').trim(); return INV_ALIAS[normInvKey(t)] || t; }


async function normalizeBuiltInInvestigations() {
  let all = await db.getAll('investigations');
  const low = (x) => String(x || '').trim().toLowerCase();
  const isMine = (i) => i.category === 'My Investigations';
  const find = (name) => all.find((i) => low(i.name) === low(name));

  // 1. exact duplicates (keep the first)
  const seen = new Set();
  for (const i of all) {
    const k = low(i.name);
    if (seen.has(k)) await db.delete('investigations', i.id); else seen.add(k);
  }
  all = await db.getAll('investigations');

  // 2. old built-in names -> the shared name
  for (const [oldName, newName] of INVESTIGATION_RENAMES) {
    const old = find(oldName);
    if (!old || isMine(old)) continue;
    if (find(newName)) await db.delete('investigations', old.id);
    else await db.put('investigations', { ...old, name: newName });
    all = await db.getAll('investigations');
  }

  // 3. tests that were missing
  for (const [name, category] of INVESTIGATION_ADDITIONS) {
    if (!find(name)) await db.put('investigations', { name, category });
  }
  all = await db.getAll('investigations');

  // 4. the doctor's own spelling of a built-in test (e.g. "S. Creatinine") would show up twice: drop it,
  //    since the same test is already available under the shared name.
  for (const i of all) {
    if (!isMine(i)) continue;
    const shared = canonicalInv(i.name);
    if (low(shared) !== low(i.name) && all.some((x) => !isMine(x) && low(x.name) === low(shared))) {
      await db.delete('investigations', i.id);
    }
  }
  invalidateInvestigationCache();
}

async function seedInvestigationsIfEmpty() {
  const count = await db.count('investigations');
  if (count === 0) {
    await db.bulkPut('investigations', DEMO_INVESTIGATIONS);
  }
}

let _investigationCache = null;
async function getAllInvestigationsCached() {
  if (!_investigationCache) _investigationCache = await db.getAll('investigations');
  return _investigationCache;
}
function invalidateInvestigationCache() { _investigationCache = null; }

async function searchInvestigations(query, limit = 20) {
  const all = await getAllInvestigationsCached();
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored = all
    .map((inv) => {
      const name = inv.name.toLowerCase();
      let score = -1;
      if (name.startsWith(q)) score = 2;
      else if (name.split(/\s+/).some((w) => w.startsWith(q))) score = 1.5;
      else if (name.includes(q)) score = 1;
      return { inv, score };
    })
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score || a.inv.name.localeCompare(b.inv.name))
    .slice(0, limit)
    .map((x) => x.inv);
  return scored;
}

async function importInvestigationsFromJSON(jsonArray) {
  if (!Array.isArray(jsonArray)) throw new Error('Expected a JSON array of investigation records.');
  const cleaned = jsonArray
    .filter((r) => r && r.name)
    .map((r) => ({ name: String(r.name).trim(), category: String(r.category || 'Others').trim() }));
  await db.bulkPut('investigations', cleaned);
  invalidateInvestigationCache();
  return cleaned.length;
}

async function importInvestigationsFromCSV(text) {
  const rows = parseCSV(text);
  return importInvestigationsFromJSON(rows);
}

async function addCustomInvestigation(name, category) {
  const clean = (name || '').trim();
  if (!clean) return;
  const all = await getAllInvestigationsCached();
  if (all.some((i) => i.name.toLowerCase() === clean.toLowerCase())) return;
  await db.put('investigations', { name: clean, category: category || 'My Investigations' });
  invalidateInvestigationCache();
}
