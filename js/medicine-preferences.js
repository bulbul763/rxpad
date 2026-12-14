/**
 * medicine-preferences.js
 * Remembers a doctor's manually corrected dose/schedule/duration/meal/route
 * for a specific medicine, so selecting that same medicine again pre-fills
 * the corrected values instead of the generic built-in defaults.
 *
 * Keyed by a CONTENT-DERIVED identity (brand + generic + strength + form),
 * not the medicine record's raw autoIncrement id. The id is an IndexedDB
 * insertion-order key, not a stable identity for a given real-world
 * medicine — a future re-migration of the bundled dataset (see
 * seedMedicinesIfEmpty()) deletes and re-inserts built-in records, which
 * would assign them new ids and silently orphan any preference keyed by
 * the old one. The brand+generic+strength+form combination is what
 * actually identifies "this specific medicine" the way a doctor means it,
 * and stays valid across re-migrations, so preferences never quietly stop
 * matching.
 *
 * This never touches the medicines store or the built-in dataset — it's a
 * separate, additive layer purely for prescribing defaults.
 */

function medicineIdentityKey(med) {
  if (!med) return '';
  return [med.brandName, med.genericName, med.strength, med.dosageForm]
    .map((v) => (v || '').trim().toLowerCase())
    .join('|');
}

async function getMedicinePreference(med) {
  const key = medicineIdentityKey(med);
  if (!key.replace(/\|/g, '')) return null;
  try {
    return await db.get('medicinePreferences', key);
  } catch (err) {
    return null;
  }
}

async function saveMedicinePreference(med, fields) {
  const key = medicineIdentityKey(med);
  if (!key.replace(/\|/g, '')) return;
  await db.put('medicinePreferences', {
    key,
    dose: fields.dose || '',
    schedule: fields.schedule || '',
    duration: fields.duration || '',
    meal: fields.meal || '',
    route: fields.route || '',
    updatedAt: new Date().toISOString()
  });
}
