/**
 * print.js
 * Renders a prescription object into a clean, paper-like A4 layout,
 * independent from the editing UI. Used for both the on-screen
 * preview and the actual browser print.
 */

/* ---------- Footer boxes (left / right) ---------- */

function newFooterLine() {
  return { text: '', font: '', size: '', color: '#444444' };
}

/**
 * One-time migration from the old footer options: the "Patient Seeing Time /
 * Availability" field becomes the first Left Footer box, and the two old
 * "Custom Footer" lines become the first Right Footer boxes (keeping their
 * font / size / colour), so nothing the doctor already typed is lost.
 */
function migrateFooterSettings(st) {
  if (!st) return;
  if (!st.footer) st.footer = { migrated: false, left: [], right: [] };
  const f = st.footer;
  if (f.migrated) return;
  const typo = st.printTypography || {};
  const mk = (text, t) => ({ text, font: (t && t.font) || '', size: (t && t.size) || '', color: (t && t.color) || '#444444' });
  const left = [];
  const right = [];
  const availability = (st.doctorProfile && st.doctorProfile.availability) || '';
  if (String(availability).trim()) left.push(mk(availability, typo.availability));
  const cf = st.customFooter || {};
  if (cf.line1 && String(cf.line1).trim()) right.push(mk(cf.line1, typo.customFooterLine1));
  if (cf.line2 && String(cf.line2).trim()) right.push(mk(cf.line2, typo.customFooterLine2));
  f.left = left;
  f.right = right;
  f.migrated = true;
}

function footerLineStyle(l) {
  const parts = [];
  if (l.font) parts.push(`font-family:${l.font}`);
  if (l.size) parts.push(`font-size:${l.size}`);
  if (l.color) parts.push(`color:${l.color}`);
  return parts.length ? ` style="${parts.join(';')}"` : '';
}

function renderFooterLines(lines, cls) {
  return (lines || [])
    .filter((l) => l && String(l.text || '').trim())
    .map((l) => `<div class="${cls}"${footerLineStyle(l)}>${esc(l.text)}</div>`)
    .join('');
}

function esc(str) {
  if (str === null || str === undefined) return '';
  const div = document.createElement('div');
  div.textContent = String(str);
  return div.innerHTML;
}

/**
 * Builds an inline style attribute string from a doctor-profile field's
 * saved print typography preference. Font/size default to '' (inherit —
 * no override, so the existing print CSS keeps deciding), color always
 * has a value (defaulted to match the current print CSS exactly), so an
 * untouched preference reproduces today's appearance with no visible
 * change. Print-only: this string is never used anywhere in the app UI.
 */
function printFieldStyle(typography, key) {
  const t = (typography && typography[key]) || {};
  const parts = [];
  if (t.font) parts.push(`font-family:${t.font}`);
  if (t.size) parts.push(`font-size:${t.size}`);
  if (t.color) parts.push(`color:${t.color}`);
  return parts.length ? ` style="${parts.join(';')}"` : '';
}

/**
 * Prepends "Dr. " exactly once, regardless of whether the doctor already
 * typed a "Dr." / "Dr" / "DR." prefix into their profile name in Settings.
 * Used everywhere the doctor's name is rendered with a title.
 */
function formatDoctorTitle(name) {
  const trimmed = (name || '').trim();
  if (!trimmed) return '';
  let stripped = trimmed.replace(/^dr\.\s*/i, '');
  if (stripped === trimmed) {
    // No literal "Dr." (with period) at the start — only strip a bare "Dr"
    // if it's followed by whitespace, so names like "Drishti" are left alone.
    stripped = trimmed.replace(/^dr(?=\s)\s*/i, '');
  }
  stripped = stripped.trim();
  return stripped ? `Dr. ${stripped}` : '';
}

function formatPreviousHistoryForPrint(ph, styleAttr = '', titleStyle = '') {
  if (!ph) return '';
  const blocks = [];
  if (ph.noDrugHistory) blocks.push(['Drug History', 'No significant drug history']);
  else if (ph.drugHistory && ph.drugHistory.length) blocks.push(['Drug History', ph.drugHistory.join(', ')]);
  if (ph.diseaseHistory && ph.diseaseHistory.length) blocks.push(['Disease History', ph.diseaseHistory.join(', ')]);
  if (ph.familyHistory && ph.familyHistory.length) {
    let text = ph.familyHistory.join(', ');
    if (ph.familyHistoryDetails) text += ` — ${ph.familyHistoryDetails}`;
    blocks.push(['Family History', text]);
  } else if (ph.familyHistoryDetails) {
    blocks.push(['Family History', ph.familyHistoryDetails]);
  }
  if (ph.allergyHistory && ph.allergyHistory.length) blocks.push(['Allergy History', ph.allergyHistory.join(', ')]);
  if (ph.otherHistory) blocks.push(['Other History', ph.otherHistory]);

  if (ph.obGyn) {
    const og = ph.obGyn;
    const parts = [];
    if (og.lmp) parts.push(`LMP: ${formatDate(new Date(og.lmp))}`);
    if (og.pregnancyStatus) parts.push(`Pregnancy status: ${og.pregnancyStatus}`);
    const gpal = [];
    if (og.gravida) gpal.push(`G${og.gravida}`);
    if (og.para) gpal.push(`P${og.para}`);
    if (og.abortions) gpal.push(`A${og.abortions}`);
    if (og.living) gpal.push(`L${og.living}`);
    if (gpal.length) parts.push(gpal.join(' '));
    if (og.menstrualCycle) parts.push(`Menstrual cycle: ${og.menstrualCycle}${og.cycleDuration ? ' (' + og.cycleDuration + ')' : ''}`);
    if (og.flow) parts.push(`Flow: ${og.flow}`);
    if (og.dysmenorrhea) parts.push(`Dysmenorrhea: ${og.dysmenorrhea}`);
    if (og.menopause) parts.push(`Menopause: ${og.menopause}`);
    if (og.gynaeHistory && og.gynaeHistory.length) parts.push(`Gynae history: ${og.gynaeHistory.join(', ')}`);
    if (og.obstetricOther) parts.push(og.obstetricOther);
    if (parts.length) blocks.push(['Obstetric & Gynaecological History', parts.join(' | ')]);
  }

  if (!blocks.length) return '';
  return `<div class="print-section-title"${titleStyle}>Previous History</div>` +
    blocks.map(([label, text]) => `<div class="print-oe-block"${styleAttr}><div class="print-oe-title">${esc(label)}</div><div class="print-oe-lines"><span class="oe-field">${esc(text)}</span></div></div>`).join('');
}

function formatOEForPrint(examination, styleAttr = '') {
  if (!examination) return '';
  let html = '';
  OE_SECTION_ORDER.forEach((key) => {
    const section = examination[key];
    if (!section || !section.enabled) return;
    const def = OE_SECTIONS[key];
    const lines = [];
    def.fields.forEach((f) => {
      const val = section.values ? section.values[f.key] : null;
      if (!val || (Array.isArray(val) && val.length === 0)) return;
      let display = Array.isArray(val) ? val.join(', ') : val;
      if (f.key === 'height') display = `${display} ${section.values.heightUnit || 'in'}`;
      lines.push(`<span class="oe-field"><b>${esc(f.label)}:</b> ${esc(display)}</span>`);
    });
    if (lines.length === 0) return;
    html += `<div class="print-oe-block"${styleAttr}><div class="print-oe-title">${esc(def.label)}</div><div class="print-oe-lines">${lines.join('')}</div></div>`;
  });
  if (examination.other && examination.other.trim()) {
    html += `<div class="print-oe-block"${styleAttr}><div class="print-oe-title">Other</div><div class="print-oe-lines"><span class="oe-field">${esc(examination.other)}</span></div></div>`;
  }
  return html;
}

/* Minimal thin-line Rod-of-Asclepius watermark, used when no custom image
   is uploaded. No fill, no colour, no gradients — safe at very low opacity. */
const BUILTIN_WATERMARK_SVG = `<svg viewBox="0 0 100 220" xmlns="http://www.w3.org/2000/svg">
  <line x1="50" y1="14" x2="50" y2="208" stroke="#1a1a1a" stroke-width="1.6" fill="none"/>
  <path d="M50,34 C22,54 22,76 50,96 C78,116 78,138 50,158 C22,178 22,196 50,206" stroke="#1a1a1a" stroke-width="1.6" fill="none"/>
  <path d="M50,10 L41,26 L59,26 Z" fill="#1a1a1a"/>
</svg>`;

const WATERMARK_SIZE_MM = { small: 40, medium: 70, large: 110 };

function renderWatermark(settings) {
  const wm = settings.watermark;
  if (!wm || !wm.enabled) return '';
  const opacity = Math.max(0, Math.min(20, Number(wm.opacity) || 5)) / 100;
  const sizeMm = WATERMARK_SIZE_MM[wm.size] || WATERMARK_SIZE_MM.medium;

  // The watermark layer exactly covers the page box and is clipped to it, and the
  // image is positioned with flexbox rather than top:50% + transform. Print
  // pagination ignores transforms, so the old approach could make a large
  // watermark look like it overflowed the page and spill onto a blank 2nd page.
  let alignStyle;
  switch (wm.position) {
    case 'top-right': alignStyle = 'align-items:flex-start; justify-content:flex-end; padding:10mm;'; break;
    case 'bottom-right': alignStyle = 'align-items:flex-end; justify-content:flex-end; padding:10mm;'; break;
    case 'bottom-center': alignStyle = 'align-items:flex-end; justify-content:center; padding:10mm;'; break;
    case 'center':
    default: alignStyle = 'align-items:center; justify-content:center;'; break;
  }

  const content = wm.image
    ? `<img src="${wm.image}" alt="" style="width:${sizeMm}mm; max-height:100%; object-fit:contain; display:block;" />`
    : `<div style="width:${sizeMm}mm;">${BUILTIN_WATERMARK_SVG}</div>`;

  return `<div class="print-watermark" style="position:absolute; top:0; right:0; bottom:0; left:0; box-sizing:border-box; overflow:hidden; display:flex; ${alignStyle} opacity:${opacity}; pointer-events:none; z-index:0; -webkit-print-color-adjust:exact; print-color-adjust:exact;">${content}</div>`;
}

function renderPrintPrescription(prescription, patient, settings) {
  const doctor = settings.doctorProfile || {};
  const rxSettings = settings.prescriptionSettings || {};
  const typo = settings.printTypography || {};

  const headerHtml = `
    <header class="print-header">
      <div class="print-doctor-identity">
        ${doctor.logo && doctor.showLogo !== false ? `<div class="print-logo-wrap"><img class="print-logo" src="${doctor.logo}" alt="Clinic logo" /></div>` : ''}
        <div class="print-doctor-info">
          <div class="print-doctor-name"${printFieldStyle(typo, 'doctorName')}>${esc(doctor.name || 'Doctor Name')}</div>
          ${doctor.qualifications ? `<div class="print-doctor-quals"${printFieldStyle(typo, 'qualifications')}>${esc(doctor.qualifications)}</div>` : ''}
          ${doctor.specialization ? `<div class="print-doctor-spec"${printFieldStyle(typo, 'specialization')}>${esc(doctor.specialization)}</div>` : ''}
          ${doctor.regNumber ? `<div class="print-doctor-reg"${printFieldStyle(typo, 'regNumber')}>BMDC Reg. No: ${esc(doctor.regNumber)}</div>` : ''}
        </div>
      </div>
      <div class="print-clinic-info">
        ${doctor.clinicName ? `<div class="print-clinic-name"${printFieldStyle(typo, 'clinicName')}>${esc(doctor.clinicName)}</div>` : ''}
        ${doctor.clinicAddress ? `<div${printFieldStyle(typo, 'clinicAddress')}>${esc(doctor.clinicAddress)}</div>` : ''}
        ${doctor.phone ? `<div${printFieldStyle(typo, 'phone')}>${esc(doctor.phone)}</div>` : ''}
        ${doctor.email ? `<div${printFieldStyle(typo, 'email')}>${esc(doctor.email)}</div>` : ''}
        ${doctor.website ? `<div${printFieldStyle(typo, 'website')}>${esc(doctor.website)}</div>` : ''}
      </div>
    </header>`;

  const p = prescription.patient || {};
  const vitals = [];
  if (p.weight) vitals.push(`<span class="print-meta-item"><span class="print-meta-label">Weight:</span> ${esc(p.weight)} ${esc(p.weightUnit || 'kg')}</span>`);
  if (p.height) vitals.push(`<span class="print-meta-item"><span class="print-meta-label">Height:</span> ${esc(p.height)} cm</span>`);
  if (p.bpSystolic || p.bpDiastolic) vitals.push(`<span class="print-meta-item"><span class="print-meta-label">BP:</span> ${esc(p.bpSystolic)}/${esc(p.bpDiastolic)} mmHg</span>`);
  if (p.pulse) vitals.push(`<span class="print-meta-item"><span class="print-meta-label">Pulse:</span> ${esc(p.pulse)} bpm</span>`);
  if (p.spo2) vitals.push(`<span class="print-meta-item"><span class="print-meta-label">SpO₂:</span> ${esc(p.spo2)} %</span>`);
  if (p.temperature) vitals.push(`<span class="print-meta-item"><span class="print-meta-label">Temp:</span> ${esc(p.temperature)} °F</span>`);

  const patientBarHtml = `
    <section class="print-patient-card">
      <div class="print-patient-bar"${printFieldStyle(typo, 'patientBar')}>
        <span class="print-meta-item print-meta-name"><span class="print-meta-label">Patient:</span> <strong>${esc(p.name)}</strong></span>
        <span class="print-meta-item"><span class="print-meta-label">Age:</span> ${esc(p.age)}${p.age ? ' ' + esc(p.ageUnit || 'years') : ''}</span>
        <span class="print-meta-item"><span class="print-meta-label">Sex:</span> ${esc(p.sex)}</span>
        ${rxSettings.showPatientId !== false ? `<span class="print-meta-item"><span class="print-meta-label">Patient ID:</span> ${esc(patient ? patient.id : '')}</span>` : ''}
        <span class="print-meta-item"><span class="print-meta-label">Date:</span> ${esc(formatDate(new Date(prescription.createdAt)))}</span>
        ${rxSettings.showTime !== false ? `<span class="print-meta-item"><span class="print-meta-label">Time:</span> ${esc(formatTime(new Date(prescription.createdAt)))}</span>` : ''}
        ${rxSettings.showPrescriptionId !== false ? `<span class="print-meta-item print-meta-rxid"><span class="print-meta-label">Rx ID:</span> ${esc(prescription.id)}</span>` : ''}
      </div>
      ${vitals.length ? `<div class="print-patient-bar print-vitals-bar"${printFieldStyle(typo, 'patientBar')}>${vitals.join('')}</div>` : ''}
    </section>`;

  const ccLines = (prescription.cc || [])
    .map((c) => `<div class="print-cc-line"${printFieldStyle(typo, 'ccText')}><span class="print-bullet">•</span><span>${esc(c.text)}${c.duration ? ` <span class="print-duration">— ${esc(c.duration)} ${esc(c.unit || '')}</span>` : ''}</span></div>`)
    .join('');

  const invLines = (prescription.investigations || [])
    .map((i) => `<div class="print-inv-line"${printFieldStyle(typo, 'investigationText')}><span class="print-bullet">•</span><span>${esc(typeof i === 'string' ? i : i.name)}</span></div>`)
    .join('');

  const stStyle = printFieldStyle(typo, 'sectionTitle');
  const oeHtml = formatOEForPrint(prescription.examination, printFieldStyle(typo, 'examinationText'));
  const prevHxHtml = formatPreviousHistoryForPrint(prescription.previousHistory, printFieldStyle(typo, 'historyText'), stStyle);
  const dxHtml = (prescription.diagnosis || []).length
    ? `<div class="print-dx-block"><div class="print-section-title"${stStyle}>Diagnosis</div><div class="print-dx-line"${printFieldStyle(typo, 'diagnosisText')}>${prescription.diagnosis.map((d) => `<span class="print-dx-item">▸ ${esc(d)}${(prescription.diagnosisUncertain || []).includes(d) ? ' <span class="print-dx-uncertain">(?)</span>' : ''}</span>`).join('')}</div></div>`
    : '';

  const leftColHtml = `
    <div class="print-col-left">
      <div class="print-col-left-top">
        ${ccLines ? `<div class="print-section-block"><div class="print-section-title"${stStyle}>C/C</div>${ccLines}</div>` : ''}
        ${prevHxHtml ? `<div class="print-section-block">${prevHxHtml}</div>` : ''}
        ${oeHtml ? `<div class="print-section-block"><div class="print-section-title"${stStyle}>O/E</div>${oeHtml}</div>` : ''}
        ${invLines ? `<div class="print-section-block"><div class="print-section-title"${stStyle}>Investigations</div>${invLines}</div>` : ''}
      </div>
      ${dxHtml}
    </div>`;

  const medHtml = (prescription.medicines || [])
    .map((m, idx) => `
      <div class="print-medicine">
        <div class="print-med-name"${printFieldStyle(typo, 'medicineName')}><span class="print-med-num">${idx + 1}.</span>${m.dosageForm ? `<span class="print-med-form">${esc(shortDosageForm(m.dosageForm))}</span>` : ''}<span class="print-med-brand">${esc(m.brandName)}${m.strength ? ` <span class="print-med-strength">${esc(m.strength)}</span>` : ''}</span>${m.genericName ? ` <span class="print-med-generic"${printFieldStyle(typo, 'medicineGeneric')}>(${esc(m.genericName)})</span>` : ''}</div>
        <div class="print-med-detail"${printFieldStyle(typo, 'medicineDetail')}>${esc(buildRxBanglaLine(m))}</div>
        ${m.instructions ? `<div class="print-med-instructions"${printFieldStyle(typo, 'medicineInstructions')}>${esc(m.instructions)}</div>` : ''}
      </div>`)
    .join('');

  const adviceHtml = (prescription.advice || []).length
    ? `<div class="print-advice-block"><div class="print-section-title"${stStyle}>Advice</div>${(prescription.advice || []).map((a) => `<div class="print-advice-line"${printFieldStyle(typo, 'adviceText')}><span class="print-bullet">•</span><span>${esc(a)}</span></div>`).join('')}</div>`
    : '';

  const fu = prescription.followUp || {};
  const followUpHtml = String(fu.number || '').trim()
    ? `<div class="print-followup-box"><div class="print-section-title"${stStyle}>Follow up</div><div class="print-followup-line"${printFieldStyle(typo, 'adviceText')}>${esc(toBanglaDigits(String(fu.number).trim()))} ${esc(fu.unit || 'দিন')} পরে আসবেন।</div></div>`
    : '';

  const rightColHtml = `
    <div class="print-col-right">
      <div class="print-rx-header">
        <span class="print-rx-symbol">℞</span>
      </div>
      <div class="print-med-list">
        ${medHtml || '<div class="print-empty-note">No medicines prescribed.</div>'}
      </div>
      ${adviceHtml}
      ${followUpHtml}
    </div>`;

  if (!settings.footer || !settings.footer.migrated) migrateFooterSettings(settings);
  const rightFooterLinesHtml = renderFooterLines(settings.footer.right, 'print-signature-sub');
  const hasSignatureImg = Boolean(doctor.signature && doctor.showSignature !== false);
  const fallbackSignatureLabel = (hasSignatureImg && !rightFooterLinesHtml && doctor.name)
    ? `<div class="print-signature-sub">${esc(formatDoctorTitle(doctor.name))}</div>`
    : '';
  const footerHtml = `
    <footer class="print-footer">
      <div class="print-footer-left">
        ${renderFooterLines(settings.footer.left, 'print-footer-note')}
      </div>
      <div class="print-footer-right print-signature-area">
        ${hasSignatureImg ? `<img class="print-signature-img" src="${doctor.signature}" alt="Signature" />` : ''}
        ${(hasSignatureImg || rightFooterLinesHtml) ? `<div class="print-signature-rule"></div>` : ''}
        ${rightFooterLinesHtml || fallbackSignatureLabel}
      </div>
    </footer>`;

  return `
    <div class="print-page">
      ${renderWatermark(settings)}
      <div class="print-content-layer">
        ${headerHtml}
        ${patientBarHtml}
        <div class="print-body">
          ${leftColHtml}
          ${rightColHtml}
        </div>
        ${footerHtml}
      </div>
    </div>`;
}

function buildShareText(prescription, patient) {
  const p = prescription.patient || {};
  const lines = [];
  lines.push(`Prescription ${prescription.id}`);
  lines.push(`Patient: ${p.name || ''} (${p.age || ''} / ${p.sex || ''})`);
  lines.push(`Date: ${formatDate(new Date(prescription.createdAt))}`);
  if ((prescription.medicines || []).length) {
    lines.push('');
    lines.push('Rx:');
    prescription.medicines.forEach((m, i) => {
      lines.push(`${i + 1}. ${m.brandName} ${m.strength || ''} - ${m.schedule || ''} x ${m.duration || ''}`);
    });
  }
  if ((prescription.advice || []).length) {
    lines.push('');
    lines.push('Advice:');
    prescription.advice.forEach((a) => lines.push(`- ${a}`));
  }
  return lines.join('\n');
}

function formatDate(date) {
  if (!(date instanceof Date) || isNaN(date)) return '';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
}

function formatTime(date) {
  if (!(date instanceof Date) || isNaN(date)) return '';
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
}

async function printPrescription(prescription, patient, settings) {
  const html = renderPrintPrescription(prescription, patient, settings);
  const container = document.getElementById('print-root');
  container.innerHTML = html;
  window.print();
}
