/**
 * bangla.js
 * Converts the Rx schedule / duration / meal-instruction values (kept
 * internally in their existing English/numeric form for compatibility)
 * into Bangla for on-screen preview and the printed prescription.
 *
 * Internal storage is never changed by this file — it only formats a
 * display string from the existing values.
 */

const BANGLA_DIGITS = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };

function toBanglaDigits(str) {
  return String(str).replace(/[0-9]/g, (d) => BANGLA_DIGITS[d]);
}

const SCHEDULE_WORD_MAP = {
  'OD': 'দিনে ১ বার',
  'BD': 'দিনে ২ বার',
  'TDS': 'দিনে ৩ বার',
  'QID': 'দিনে ৪ বার',
  'HS': 'রাতে শোবার আগে',
  'SOS': 'প্রয়োজনে',
  'STAT': 'অবিলম্বে',
  'PRN': 'প্রয়োজন অনুযায়ী'
};

function scheduleToBangla(schedule) {
  if (!schedule) return '';
  const trimmed = schedule.trim();
  const upper = trimmed.toUpperCase();
  if (SCHEDULE_WORD_MAP[upper]) return SCHEDULE_WORD_MAP[upper];
  // Numeric patterns like 1+0+1, 1/2+0+1 — convert digits only, keep + and / as-is.
  if (/^[\d/+ ]+$/.test(trimmed)) return toBanglaDigits(trimmed);
  // Free-text custom schedule — leave exactly as the doctor typed it.
  return trimmed;
}

const DURATION_UNIT_WORD = { day: 'দিন', days: 'দিন', week: 'সপ্তাহ', weeks: 'সপ্তাহ', month: 'মাস', months: 'মাস' };

function durationToBangla(duration) {
  if (!duration) return '';
  const trimmed = duration.trim();
  if (/^continue$/i.test(trimmed)) return 'চলবে';
  const m = trimmed.match(/^(\d+)\s*(day|days|week|weeks|month|months)$/i);
  if (m) {
    const num = toBanglaDigits(m[1]);
    const unit = DURATION_UNIT_WORD[m[2].toLowerCase()] || m[2];
    return `${num} ${unit}`;
  }
  // Free-text custom duration — leave as typed.
  return trimmed;
}

const MEAL_WORD_MAP = {
  'Before Meal': 'খাবার আগে',
  'After Meal': 'খাবার পরে',
  'With Meal': 'খাবারের সাথে',
  'Empty Stomach': 'খালি পেটে',
  'Any Time': 'যেকোনো সময়',
  'Bedtime': 'রাতে শোবার আগে'
};

function mealToBangla(meal) {
  if (!meal) return '';
  if (MEAL_WORD_MAP[meal]) return MEAL_WORD_MAP[meal];
  // "Custom" placeholder or free-text custom meal instruction — leave as typed.
  return meal;
}

// Separator between schedule, duration, meal and route on the Rx preview and the printed prescription.
const RX_PART_SEPARATOR = ' ------ ';

function buildRxBanglaLine(med) {
  const parts = [
    scheduleToBangla(med.schedule),
    durationToBangla(med.duration),
    mealToBangla(med.meal),
    med.route && med.route !== 'Oral' ? med.route : ''
  ].filter(Boolean);
  return parts.join(RX_PART_SEPARATOR);
}
