/**
 * treatment-templates.js
 * Doctor-authored, diagnosis-keyed treatment templates. Purely additive —
 * these never generate treatment on their own and never modify a saved
 * prescription; loading a template just deep-copies its items into the
 * current prescription's editable Rx.
 *
 * Template shape:
 * {
 *   id, diagnosis, medicines: [...], advice: [...], investigations: [...],
 *   createdAt, updatedAt
 * }
 * medicines/advice/investigations use exactly the same item shape as a
 * prescription's own fields, so loading is a plain deep copy.
 */

let _templateCache = null;

async function getAllTemplatesCached() {
  if (!_templateCache) _templateCache = await db.getAll('treatmentTemplates');
  return _templateCache;
}

function invalidateTemplateCache() { _templateCache = null; }

async function getTemplateForDiagnosis(diagnosisName) {
  const all = await getAllTemplatesCached();
  const target = (diagnosisName || '').trim().toLowerCase();
  return all.find((t) => (t.diagnosis || '').trim().toLowerCase() === target) || null;
}

async function saveTemplate(template) {
  // template.id present -> update in place; otherwise create new.
  const record = {
    ...(template.id ? { id: template.id } : {}),
    diagnosis: (template.diagnosis || '').trim(),
    medicines: JSON.parse(JSON.stringify(template.medicines || [])),
    advice: JSON.parse(JSON.stringify(template.advice || [])),
    investigations: JSON.parse(JSON.stringify(template.investigations || [])),
    createdAt: template.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  const id = await db.put('treatmentTemplates', record);
  invalidateTemplateCache();
  return id;
}

async function deleteTemplateById(id) {
  await db.delete('treatmentTemplates', id);
  invalidateTemplateCache();
}

async function duplicateTemplateById(id) {
  const all = await getAllTemplatesCached();
  const src = all.find((t) => t.id === id);
  if (!src) return null;
  const clone = {
    diagnosis: `${src.diagnosis} (copy)`,
    medicines: JSON.parse(JSON.stringify(src.medicines || [])),
    advice: JSON.parse(JSON.stringify(src.advice || [])),
    investigations: JSON.parse(JSON.stringify(src.investigations || []))
  };
  return saveTemplate(clone);
}
