/**
 * app.js
 * Main application controller: state, rendering, and event wiring.
 */

const state = {
  settings: null,
  usage: { cc: new Map(), inv: new Map() },
  currentPatient: null,       // saved patient record, or null until first save
  currentPrescription: null,  // working prescription object (in-memory)
  currentSettingsPane: 'doctor',
  historyPatientFilter: null,
  saveTimer: null,
  savedOnce: false
};

const PRINT_TYPOGRAPHY_FIELDS = [
  { key: 'doctorName', label: 'Doctor Name', inputId: 'settings-doctor-name', type: 'text' },
  { key: 'qualifications', label: 'Qualifications', inputId: 'settings-doctor-quals', type: 'text', placeholder: 'MBBS, FCPS…' },
  { key: 'specialization', label: 'Specialization', inputId: 'settings-doctor-spec', type: 'text' },
  { key: 'regNumber', label: 'BMDC Registration No.', inputId: 'settings-doctor-reg', type: 'text' },
  { key: 'clinicName', label: 'Clinic / Hospital Name', inputId: 'settings-clinic-name', type: 'text' },
  { key: 'clinicAddress', label: 'Clinic Address', inputId: 'settings-clinic-address', type: 'text' },
  { key: 'phone', label: 'Phone', inputId: 'settings-phone', type: 'text' },
  { key: 'email', label: 'Email', inputId: 'settings-email', type: 'text' },
  { key: 'website', label: 'Website', inputId: 'settings-website', type: 'text' }
];
// Print-only typography for the BODY of the prescription (everything below the
// header). Same font / size / colour controls as the header & footer fields.
// Colour defaults match the existing print CSS, so an untouched setting looks identical.
const PRINT_BODY_FIELDS = [
  { key: 'patientBar', label: 'Patient Info Line (Name, Age, Sex, Date…)' },
  { key: 'sectionTitle', label: 'Section Headings (C/C, Investigations, Diagnosis, Advice…)' },
  { key: 'ccText', label: 'Chief Complaints (C/C)' },
  { key: 'historyText', label: 'Previous History' },
  { key: 'examinationText', label: 'Examination (O/E)' },
  { key: 'investigationText', label: 'Investigations' },
  { key: 'diagnosisText', label: 'Diagnosis' },
  { key: 'medicineName', label: 'Medicine Name & Strength' },
  { key: 'medicineGeneric', label: 'Medicine Generic Name' },
  { key: 'medicineDetail', label: 'Medicine Schedule / Duration / Meal / Route' },
  { key: 'medicineInstructions', label: 'Medicine Extra Instructions' },
  { key: 'adviceText', label: 'Advice' }
];
const PRINT_FONT_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'Georgia, serif', label: 'Georgia' },
  { value: '"Times New Roman", serif', label: 'Times New Roman' },
  { value: 'Arial, sans-serif', label: 'Arial' },
  { value: 'Helvetica, sans-serif', label: 'Helvetica' },
  { value: 'Verdana, sans-serif', label: 'Verdana' }
];
const PRINT_SIZE_OPTIONS = ['', '9px', '10px', '11px', '12px', '13px', '14px', '16px', '18px', '20px'];

const DEFAULT_SETTINGS = {
  doctorProfile: {
    name: '', qualifications: '', specialization: '', regNumber: '',
    clinicName: '', clinicAddress: '', phone: '', email: '', website: '', availability: '',
    logo: '', signature: '', showLogo: true, showSignature: true
  },
  prescriptionSettings: {
    paperSize: 'A4', fontSize: 'normal', showPatientId: true,
    showPrescriptionId: true, showTime: true, showSignature: true
  },
  medicineSettings: { defaultRoute: 'Oral', defaultMeal: 'After Meal', defaultDuration: '5 days' },
  recents: { medicine: [] },
  watermark: { enabled: false, image: '', opacity: 5, position: 'center', size: 'medium' },
  // Print-only per-field typography for the doctor-profile block. Colors
  // default to the exact hex the print CSS already uses for each field, so
  // an untouched picker reproduces today's appearance exactly. Font/size
  // default to '' (inherit / no override) rather than a hardcoded value,
  // since those already vary sensibly by field in the existing print CSS.
  printTypography: {
    doctorName: { font: '', size: '', color: '#1a1a1a' },
    qualifications: { font: '', size: '', color: '#333333' },
    specialization: { font: '', size: '', color: '#333333' },
    regNumber: { font: '', size: '', color: '#333333' },
    clinicName: { font: '', size: '', color: '#333333' },
    clinicAddress: { font: '', size: '', color: '#333333' },
    phone: { font: '', size: '', color: '#333333' },
    email: { font: '', size: '', color: '#333333' },
    website: { font: '', size: '', color: '#333333' },
    availability: { font: '', size: '', color: '#444444' },
    customFooterLine1: { font: '', size: '', color: '#444444' },
    customFooterLine2: { font: '', size: '', color: '#444444' },
    patientBar: { font: '', size: '', color: '#1a1a1a' },
    sectionTitle: { font: '', size: '', color: '#000000' },
    ccText: { font: '', size: '', color: '#1a1a1a' },
    historyText: { font: '', size: '', color: '#1a1a1a' },
    examinationText: { font: '', size: '', color: '#1a1a1a' },
    investigationText: { font: '', size: '', color: '#1a1a1a' },
    diagnosisText: { font: '', size: '', color: '#1a1a1a' },
    medicineName: { font: '', size: '', color: '#1a1a1a' },
    medicineGeneric: { font: '', size: '', color: '#444444' },
    medicineDetail: { font: '', size: '', color: '#1a1a1a' },
    medicineInstructions: { font: '', size: '', color: '#444444' },
    adviceText: { font: '', size: '', color: '#1a1a1a' }
  },
  // Edits the doctor made to built-in disease advice from the Rx screen: { 'HTN': [line, line, line], ... }
  adviceCatalog: null, // the doctor's editable disease-advice list (null = still the built-in list)
  adviceCatalogEdits: {}, // legacy, folded into adviceCatalog on first load
  customFooter: { line1: '', line2: '' }, // legacy; migrated into footer.right on first load
  // Printed footer boxes. Each side is a list of { text, font, size, color }.
  footer: { migrated: false, left: [], right: [] },
  theme: 'light'
};

/* ---------------------------------------------------------------- */
/* Init                                                              */
/* ---------------------------------------------------------------- */

document.addEventListener('DOMContentLoaded', init);

async function init() {
  try {
    await db.open();
  } catch (err) {
    showFatalError('Could not open local database: ' + err.message);
    return;
  }

  try {
    const [medSeed] = await Promise.all([
      seedMedicinesIfEmpty(),
      seedInvestigationsIfEmpty().then(normalizeBuiltInInvestigations),
      removeLegacyAdvice()
    ]);

    const settingsRec = await db.get('settings', 'app');
    state.settings = settingsRec ? deepMerge(DEFAULT_SETTINGS, settingsRec.value) : DEFAULT_SETTINGS;
    migrateFooterSettings(state.settings);
    loadAdviceCatalog(state.settings);
    applyTheme();

    buildOEUI();
    await buildPreviousHistoryUI();
    await buildDiagnosisUI();
    wireTopbar();
    renderTenantSessionUI();
    wireShortcuts();
    wireAutoCapitalize();
    wirePatientSection();
    wireCC();
    wireInvestigations();
    wireMedicines();
    wireAdvice();
    wireFollowUp();
    buildInvQuickPicks();
    wireSaveAsTreatment();
    wireSettingsView();
    wireTemplateEditor();
    wirePatientsView();
    wirePatientModal();
    wireHistoryView();
    wirePrintPreview();
    wireMobilePanelCollapse();

    startClock();
    await newPrescription(false);
    renderDoctorNameInTopbar();
    window.addEventListener('popstate', () => { applyRouteFromLocation(); });

    if (medSeed && medSeed.migrated) {
      if (medSeed.source === 'bangladesh') {
        toast(`Medicine database ready: ${medSeed.builtInCount.toLocaleString()} built-in medicines${medSeed.customCount ? ` + ${medSeed.customCount.toLocaleString()} custom` : ''}.`);
      } else if (medSeed.source === 'demo') {
        toast('Could not find the built-in medicine database (assets/medicines-data.js) — using a small demo list instead.');
      }
    }

    await applyRouteFromLocation();
  } catch (err) {
    console.error('Startup error:', err);
    showFatalError('The app hit an error while starting up: ' + err.message + ' — check the browser console for details.');
  }
}

function showFatalError(msg) {
  document.body.innerHTML = `<div class="fatal-error"><h2>Something went wrong</h2><p>${esc(msg)}</p><p>Try reloading the page or <a href="/login">signing in again</a>.</p></div>`;
}

function deepMerge(base, override) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const k in override) {
    if (override[k] && typeof override[k] === 'object' && !Array.isArray(override[k]) && base[k]) {
      out[k] = deepMerge(base[k], override[k]);
    } else {
      out[k] = override[k];
    }
  }
  return out;
}

/* ---------------------------------------------------------------- */
/* Clock / date                                                      */
/* ---------------------------------------------------------------- */

function startClock() {
  const tick = () => {
    const now = new Date();
    document.getElementById('clock-date').textContent = formatDate(now);
    document.getElementById('clock-time').textContent = formatTime(now);
  };
  tick();
  setInterval(tick, 1000 * 15);
}

/* ---------------------------------------------------------------- */
/* Views                                                             */
/* ---------------------------------------------------------------- */

const PANE_TO_ROUTE = {
  shortcuts: '/settings/shortcuts',
  doctor: '/settings/doctor',
  display: '/settings/display',
  bodytext: '/settings/bodytext',
  watermark: '/settings/watermark',
  database: '/settings/database',
  meddb: '/settings/meddb',
  templates: '/templates',
  advice: '/advice',
  customitems: '/custom-items'
};

const ROUTE_TO_PANE = {
  '/settings': 'doctor',
  '/settings/shortcuts': 'shortcuts',
  '/settings/doctor': 'doctor',
  '/settings/display': 'display',
  '/settings/bodytext': 'bodytext',
  '/settings/watermark': 'watermark',
  '/settings/database': 'database',
  '/settings/meddb': 'meddb',
  '/settings/templates': 'templates',
  '/settings/advice': 'advice',
  '/settings/customitems': 'customitems',
  '/settings/custom-items': 'customitems',
  '/templates': 'templates',
  '/advice': 'advice',
  '/custom-items': 'customitems'
};

function showView(name) {
  ['main', 'patients', 'history', 'settings'].forEach((v) => {
    document.getElementById(`view-${v}`).classList.toggle('hidden', v !== name);
  });
  const topbar = document.getElementById('topbar');
  if (topbar) {
    topbar.classList.toggle('rx-actions-hidden', name !== 'main');
  }
}

function getCurrentRxRoute() {
  const rxId = state.currentPrescription && state.currentPrescription.id;
  return rxId ? `/rx/${encodeURIComponent(rxId)}` : '/rx';
}

function navigateTo(pathname, { replace = false } = {}) {
  if (window.location.pathname !== pathname) {
    if (replace) window.history.replaceState(null, '', pathname);
    else window.history.pushState(null, '', pathname);
  }
  return applyRouteFromLocation();
}

async function openPrescriptionById(id) {
  const rx = await db.get('prescriptions', id);
  if (!rx) {
    toast(`Prescription "${id}" was not found.`);
    return false;
  }
  state.currentPrescription = ensureBackwardCompat(rx);
  state.currentPatient = rx.patientId ? await db.get('patients', rx.patientId) : null;
  state.savedOnce = true;
  renderAll();
  document.getElementById('topbar-rx-id').textContent = `Rx: ${rx.id}`;
  document.getElementById('topbar-patient-id').textContent = `Patient: ${rx.patientId || '(new)'}`;
  setSaveStatus('Loaded from history');
  return true;
}

async function applyRouteFromLocation() {
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/rx';
  const searchParams = new URLSearchParams(window.location.search);

  // /patients, /patients/register, /patients/:patientId
  if (pathname === '/patients') {
    closePatientModal(false);
    showView('patients');
    document.title = 'Registered Patients — RxPad';
    await renderPatientsList();
    return;
  }

  if (pathname === '/patients/register') {
    showView('patients');
    document.title = 'Register Patient — RxPad';
    await renderPatientsList();
    openPatientModal(null, { selectOnSave: false, returnRoute: '/patients' });
    return;
  }

  const patEditMatch = pathname.match(/^\/patients\/([^/]+)$/);
  if (patEditMatch) {
    const pid = decodeURIComponent(patEditMatch[1]);
    showView('patients');
    await renderPatientsList();
    const patient = await db.get('patients', pid);
    if (patient) {
      document.title = `Patient ${patient.name} — RxPad`;
      openPatientModal(patient, { selectOnSave: false, returnRoute: '/patients' });
    } else {
      toast(`Patient "${pid}" not found.`);
      window.history.replaceState(null, '', '/patients');
    }
    return;
  }

  // /history or /history/patient/:patientId
  if (pathname === '/history') {
    state.historyPatientFilter = null;
    showView('history');
    document.title = 'Prescription History — RxPad';
    await renderHistoryList();
    return;
  }

  const patHistMatch = pathname.match(/^\/history\/patient\/([^/]+)$/);
  if (patHistMatch) {
    const patientId = decodeURIComponent(patHistMatch[1]);
    state.historyPatientFilter = patientId;
    showView('history');
    document.title = `Patient History (${patientId}) — RxPad`;
    await renderHistoryList(patientId);
    return;
  }

  // Settings & top-level clinical catalog routes (/settings/*, /templates, /advice, /custom-items)
  if (ROUTE_TO_PANE[pathname]) {
    const pane = ROUTE_TO_PANE[pathname];
    state.currentSettingsPane = pane;
    showView('settings');
    loadSettingsIntoForm();
    renderMyItemsSettings();
    renderTemplatesSettings();
    showSettingsPane(pane);
    document.title = `${pane === 'templates' ? 'Treatment Templates' : pane === 'advice' ? 'Advice by Disease' : pane === 'customitems' ? 'My Custom Items' : 'Settings'} — RxPad`;
    return;
  }

  // /rx/:rxId
  const rxMatch = pathname.match(/^\/rx\/([^/]+)$/);
  if (rxMatch) {
    const rxId = decodeURIComponent(rxMatch[1]);
    if (!state.currentPrescription || state.currentPrescription.id !== rxId) {
      const ok = await openPrescriptionById(rxId);
      if (!ok) {
        window.history.replaceState(null, '', '/rx');
      }
    }
    showView('main');
    document.title = state.currentPrescription && state.currentPrescription.id
      ? `Rx ${state.currentPrescription.id} — RxPad`
      : 'RxPad — Prescription Writer';
    return;
  }

  // Default /rx (supports optional ?patientId=PT-... to pre-select a registered patient)
  if (pathname !== '/rx') {
    window.history.replaceState(null, '', '/rx');
  }
  const qPatientId = searchParams.get('patientId');
  if (qPatientId) {
    const p = await db.get('patients', qPatientId);
    if (p) {
      await selectExistingPatient(p);
    }
    window.history.replaceState(null, '', '/rx');
  }
  showView('main');
  document.title = 'RxPad — Prescription Writer';
}

/* ---------------------------------------------------------------- */
/* Topbar                                                            */
/* ---------------------------------------------------------------- */

function wireTopbar() {
  document.getElementById('btn-new').addEventListener('click', async () => {
    await newPrescription(true);
    await navigateTo('/rx');
  });
  document.getElementById('btn-save').addEventListener('click', () => saveCurrentPrescription(true));
  document.getElementById('btn-print').addEventListener('click', () => openPrintPreview());
  document.getElementById('btn-patients').addEventListener('click', () => navigateTo('/patients'));
  document.getElementById('btn-history').addEventListener('click', () => navigateTo('/history'));
  document.getElementById('btn-settings').addEventListener('click', () => {
    navigateTo(PANE_TO_ROUTE[state.currentSettingsPane] || '/settings/doctor');
  });
  document.getElementById('btn-back-main').addEventListener('click', () => navigateTo(getCurrentRxRoute()));
  document.getElementById('btn-back-main-2').addEventListener('click', () => navigateTo(getCurrentRxRoute()));
  document.getElementById('btn-back-main-patients').addEventListener('click', () => navigateTo(getCurrentRxRoute()));
  document.getElementById('btn-theme').addEventListener('click', toggleTheme);
  document.getElementById('btn-logout').addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {}
    window.location.href = '/login';
  });
  const exitImpBtn = document.getElementById('btn-exit-impersonate');
  if (exitImpBtn) {
    exitImpBtn.addEventListener('click', async () => {
      try {
        await fetch('/api/admin/stop-impersonate', { method: 'POST', credentials: 'same-origin' });
      } catch {}
      window.location.href = '/admin';
    });
  }
}

function renderTenantSessionUI() {
  const sess = window.RX_SESSION;
  if (!sess) return;
  const badge = document.getElementById('topbar-tenant-badge');
  if (badge && sess.tenant) {
    badge.textContent = sess.tenant.clinicName
      ? `${sess.tenant.clinicName} (${sess.tenant.email})`
      : sess.tenant.email;
    badge.classList.remove('hidden');
  }
  const adminBtn = document.getElementById('btn-admin');
  if (adminBtn && sess.user && sess.user.role === 'admin') {
    adminBtn.classList.remove('hidden');
  }
  const impBanner = document.getElementById('impersonation-banner');
  const impLabel = document.getElementById('impersonation-label');
  if (impBanner && sess.impersonating && sess.tenant) {
    impLabel.textContent = `Admin Impersonation Mode: Managing tenant "${sess.tenant.fullName}" (${sess.tenant.email})`;
    impBanner.classList.remove('hidden');
  }
}

function renderDoctorNameInTopbar() {
  const name = state.settings.doctorProfile.name;
  document.getElementById('topbar-doctor-name').textContent = name ? formatDoctorTitle(name) : 'Set up doctor profile in Settings';
}

function toggleTheme() {
  state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  persistSettings();
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme || 'light');
}

function wireShortcuts() {
  document.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl) {
      if (e.key === 'n') { e.preventDefault(); newPrescription(true); return; }
      if (e.key === 's') { e.preventDefault(); saveCurrentPrescription(true); return; }
      if (e.key === 'p') { e.preventDefault(); openPrintPreview(); return; }
      if (e.key === 'k') { e.preventDefault(); document.getElementById('med-input').focus(); return; }
    }
    if (e.key === 'Escape') {
      const printOverlay = document.getElementById('print-preview-overlay');
      const shareOverlay = document.getElementById('share-overlay');
      const patientOverlay = document.getElementById('patient-modal-overlay');
      if (!printOverlay.classList.contains('hidden')) { printOverlay.classList.add('hidden'); return; }
      if (!shareOverlay.classList.contains('hidden')) { shareOverlay.classList.add('hidden'); return; }
      if (patientOverlay && !patientOverlay.classList.contains('hidden')) { closePatientModal(true); return; }
      const settingsView = document.getElementById('view-settings');
      if (settingsView && settingsView.classList.contains('settings-drawer-open')) { setSettingsDrawerOpen(false); return; }
      document.querySelectorAll('.dropdown:not(.hidden)').forEach((d) => d.classList.add('hidden'));
    }
  });
}

/* ---------------------------------------------------------------- */
/* Prescription lifecycle                                            */
/* ---------------------------------------------------------------- */

function blankExamination() {
  const ex = { other: '' };
  OE_SECTION_ORDER.forEach((k) => { ex[k] = { enabled: false, values: {} }; });
  return ex;
}

function blankPreviousHistory() {
  return {
    noDrugHistory: false,
    drugHistory: [],
    diseaseHistory: [],
    familyHistory: [],
    familyHistoryDetails: '',
    allergyHistory: [],
    otherHistory: '',
    obGyn: blankObGyn()
  };
}

/**
 * UI-only visibility state for the Previous History toggle chips — mirrors
 * the O/E section pattern. Never persisted; recomputed from the actual
 * data whenever a prescription is freshly loaded (see renderAll()), then
 * left alone so a doctor's manual expand/collapse during editing isn't
 * fought by re-renders triggered by their own field edits.
 */
let phSectionsOpen = { drug: false, disease: false, family: false, allergy: false, obGyn: false, other: false };

function obGynHasData(og) {
  if (!og) return false;
  return !!(og.lmp || og.pregnancyStatus || og.gravida || og.para || og.abortions || og.living ||
    og.menstrualCycle || og.cycleDuration || og.flow || og.dysmenorrhea || og.menopause ||
    og.obstetricOther || (og.gynaeHistory && og.gynaeHistory.length));
}

function computePhSectionsOpen(ph) {
  return {
    drug: !!ph.noDrugHistory || ph.drugHistory.length > 0,
    disease: ph.diseaseHistory.length > 0,
    family: ph.familyHistory.length > 0 || !!ph.familyHistoryDetails,
    allergy: ph.allergyHistory.length > 0,
    obGyn: obGynHasData(ph.obGyn),
    other: !!ph.otherHistory
  };
}

function blankObGyn() {
  return {
    lmp: '',
    pregnancyStatus: '',
    menstrualCycle: '',
    cycleDuration: '',
    flow: '',
    dysmenorrhea: '',
    menopause: '',
    gravida: '',
    para: '',
    abortions: '',
    living: '',
    obstetricOther: '',
    gynaeHistory: []
  };
}

function ensureBackwardCompat(rx) {
  if (!rx.previousHistory) rx.previousHistory = blankPreviousHistory();
  if (!rx.previousHistory.obGyn) rx.previousHistory.obGyn = blankObGyn();
  if (!rx.diagnosis) rx.diagnosis = [];
  if (!rx.diagnosisUncertain) rx.diagnosisUncertain = [];
  if (!rx.followUp) rx.followUp = { number: '', unit: 'দিন' };
  if (!rx.adviceSrc) rx.adviceSrc = [];
  OE_SECTION_ORDER.forEach((k) => { if (!rx.examination[k]) rx.examination[k] = { enabled: false, values: {} }; });
  return rx;
}

async function newPrescription(checkUnsaved) {
  if (checkUnsaved && state.currentPrescription && hasContent(state.currentPrescription)) {
    await saveCurrentPrescription(false);
  }

  // Re-rank the quick lists from the saved history, once per new prescription.
  await refreshUsage();
  buildCCQuickPicks();
  buildInvQuickPicks();

  state.currentPatient = null;
  state.savedOnce = false;
  state.currentPrescription = {
    id: null, // assigned on first save
    patientId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    patient: { name: '', age: '', ageUnit: 'years', sex: '', phone: '', address: '', weight: '', weightUnit: 'kg', height: '', bpSystolic: '', bpDiastolic: '', pulse: '', spo2: '', temperature: '' },
    cc: [],
    examination: blankExamination(),
    investigations: [],
    diagnosis: [],
    diagnosisUncertain: [],
    previousHistory: blankPreviousHistory(),
    medicines: [],
    advice: [],
    followUp: { number: '', unit: 'দিন' },
    adviceSrc: [],
    doctorNotes: ''
  };

  clearPatientForm();
  renderAll();
  renderSelectedPatientPill();
  setSaveStatus('New prescription — not yet saved');
  document.getElementById('topbar-rx-id').textContent = 'Rx: (unsaved)';
  document.getElementById('topbar-patient-id').textContent = 'Patient: (new)';
  document.getElementById('patient-name').focus();
}

function hasContent(rx) {
  return !!(rx.patient.name || rx.cc.length || rx.investigations.length || rx.medicines.length || rx.advice.length || (rx.followUp && rx.followUp.number));
}

async function saveCurrentPrescription(showToast) {
  const rx = state.currentPrescription;
  syncPatientFormIntoState();

  if (!rx.patient.name || !rx.patient.name.trim()) {
    if (showToast) toast('Enter a patient name before saving.');
    return false;
  }

  setSaveStatus('Saving...');

  // Resolve / create patient record
  if (!state.currentPatient) {
    const patientId = await generatePatientId();
    state.currentPatient = {
      id: patientId,
      name: rx.patient.name,
      age: rx.patient.age,
      ageUnit: rx.patient.ageUnit,
      sex: rx.patient.sex,
      phone: rx.patient.phone,
      address: rx.patient.address,
      createdAt: new Date().toISOString()
    };
  } else {
    state.currentPatient.name = rx.patient.name;
    state.currentPatient.age = rx.patient.age;
    state.currentPatient.ageUnit = rx.patient.ageUnit;
    state.currentPatient.sex = rx.patient.sex;
    state.currentPatient.phone = rx.patient.phone;
    state.currentPatient.address = rx.patient.address;
  }
  await db.put('patients', state.currentPatient);

  if (!rx.id) {
    rx.id = await generatePrescriptionId();
  }
  rx.patientId = state.currentPatient.id;
  rx.updatedAt = new Date().toISOString();

  await db.put('prescriptions', rx);
  state.savedOnce = true;

  document.getElementById('topbar-rx-id').textContent = `Rx: ${rx.id}`;
  document.getElementById('topbar-patient-id').textContent = `Patient: ${state.currentPatient.id}`;
  renderSelectedPatientPill();
  if (window.location.pathname === '/rx') {
    window.history.replaceState(null, '', `/rx/${encodeURIComponent(rx.id)}`);
  }
  setSaveStatus('✓ Saved locally at ' + formatTime(new Date()));
  if (showToast) toast('Prescription saved.');
  return true;
}

function scheduleAutosave() {
  setSaveStatus('Saving...');
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => saveCurrentPrescription(false), 900);
}

function setSaveStatus(text) {
  document.getElementById('save-status').textContent = text;
}

/* ---------------------------------------------------------------- */
/* Keyboard-nav helper for popup autocomplete dropdowns              */
/* ---------------------------------------------------------------- */

function highlightFirstNavItem(box) {
  const first = box.querySelector('[data-nav]');
  if (first) first.classList.add('dd-active');
}

/**
 * Attaches Up/Down/Enter/Escape handling to an input+dropdown pair.
 * Call once per pair at wiring time; the dropdown's innerHTML can be
 * replaced freely afterwards (each keystroke re-queries live children).
 * Dropdown items must carry data-nav to be counted as selectable.
 * onEnterFallback (optional) runs on Enter only when no suggestion is
 * highlighted — e.g. to add whatever free text the doctor typed.
 */
function attachDropdownNav(inputEl, dropdownEl, onEnterFallback) {
  inputEl.addEventListener('keydown', (e) => {
    const items = dropdownEl.classList.contains('hidden') ? [] : [...dropdownEl.querySelectorAll('[data-nav]')];
    if (items.length) {
      let idx = items.findIndex((it) => it.classList.contains('dd-active'));
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        idx = (idx + 1) % items.length;
        items.forEach((it) => it.classList.remove('dd-active'));
        items[idx].classList.add('dd-active');
        items[idx].scrollIntoView({ block: 'nearest' });
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        idx = idx <= 0 ? items.length - 1 : idx - 1;
        items.forEach((it) => it.classList.remove('dd-active'));
        items[idx].classList.add('dd-active');
        items[idx].scrollIntoView({ block: 'nearest' });
        return;
      }
      if (e.key === 'Enter' && idx >= 0) { e.preventDefault(); items[idx].click(); return; }
      if (e.key === 'Escape') { dropdownEl.classList.add('hidden'); return; }
    }
    if (e.key === 'Enter' && onEnterFallback) { e.preventDefault(); onEnterFallback(); }
  });
}

/* ---------------------------------------------------------------- */
/* Patient section                                                   */
/* ---------------------------------------------------------------- */

function wirePatientSection() {
  const fields = ['name', 'age', 'sex', 'phone', 'address', 'weight', 'height', 'bp-sys', 'bp-dia', 'pulse', 'spo2', 'temperature'];
  fields.forEach((f) => {
    const el = document.getElementById(`patient-${f}`);
    if (!el) return;
    el.addEventListener('input', () => { syncPatientFormIntoState(); scheduleAutosave(); });
  });
  document.getElementById('patient-weight-unit').addEventListener('change', () => { syncPatientFormIntoState(); scheduleAutosave(); });
  document.getElementById('patient-age-unit').addEventListener('change', () => { syncPatientFormIntoState(); scheduleAutosave(); });
  document.getElementById('patient-sex').addEventListener('change', () => { syncPatientFormIntoState(); updateObGynVisibility(); });

  // Enter-to-advance: Name -> Age -> Sex -> Mobile -> C/C, mirroring the
  // clinical entry order. Enter never submits anything (there's no <form>).
  const advanceOnEnter = (fromId, toId) => {
    const el = document.getElementById(fromId);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); document.getElementById(toId).focus(); }
    });
  };
  advanceOnEnter('patient-name', 'patient-age');
  advanceOnEnter('patient-age', 'patient-sex');
  advanceOnEnter('patient-sex', 'patient-phone');
  advanceOnEnter('patient-phone', 'cc-input');

  document.getElementById('toggle-more-patient-info').addEventListener('click', () => {
    document.getElementById('patient-more-info').classList.toggle('hidden');
  });

  const searchInput = document.getElementById('patient-search');
  const searchDropdown = document.getElementById('patient-search-results');
  attachDropdownNav(searchInput, searchDropdown);

  const renderPatientSearchDropdown = async () => {
    const q = searchInput.value.trim();
    const dropdown = document.getElementById('patient-search-results');
    const patients = await db.getAll('patients');
    patients.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));

    let matches;
    let headingHtml = '';
    if (!q) {
      matches = patients.slice(0, 8);
      headingHtml = matches.length ? '<div class="dropdown-section-label">Registered Patients</div>' : '';
    } else {
      const ql = q.toLowerCase();
      matches = patients.filter((p) =>
        (p.name || '').toLowerCase().includes(ql) ||
        (p.id || '').toLowerCase().includes(ql) ||
        (p.phone || '').toLowerCase().includes(ql) ||
        (p.address || '').toLowerCase().includes(ql)
      ).slice(0, 10);
    }

    const itemsHtml = matches.map((p) => {
      const meta = [p.id, p.age ? `${p.age} ${p.ageUnit || 'y'}` : '', p.sex || '', p.phone || 'no phone'].filter(Boolean).join(' · ');
      return `<div class="dropdown-item" data-nav data-id="${esc(p.id)}"><b>${esc(p.name)}</b> <span class="muted">${esc(meta)}</span></div>`;
    }).join('');

    const emptyHtml = matches.length ? '' : '<div class="dropdown-item muted">No matching registered patients</div>';
    const registerActionHtml = `<div class="dropdown-item" data-nav data-register-new="1"><b>+ Register ${q ? `"${esc(q)}"` : 'new patient'}</b> <span class="muted">Create patient record &amp; select</span></div>`;

    dropdown.innerHTML = headingHtml + itemsHtml + emptyHtml + registerActionHtml;
    highlightFirstNavItem(dropdown);
    dropdown.classList.remove('hidden');

    dropdown.querySelectorAll('.dropdown-item[data-id]').forEach((item) => {
      item.addEventListener('click', async () => {
        const patient = await db.get('patients', item.dataset.id);
        await selectExistingPatient(patient);
        dropdown.classList.add('hidden');
        searchInput.value = '';
      });
    });

    const regRow = dropdown.querySelector('.dropdown-item[data-register-new]');
    if (regRow) {
      regRow.addEventListener('click', () => {
        dropdown.classList.add('hidden');
        const initialName = searchInput.value.trim();
        searchInput.value = '';
        openPatientModal(null, { selectOnSave: true, prefillName: initialName });
      });
    }
  };

  searchInput.addEventListener('focus', () => { renderPatientSearchDropdown(); });
  searchInput.addEventListener('input', debounce(renderPatientSearchDropdown, 150));

  document.getElementById('btn-register-patient-inline').addEventListener('click', () => {
    openPatientModal(null, { selectOnSave: true });
  });
  document.getElementById('btn-browse-patients-inline').addEventListener('click', () => {
    navigateTo('/patients');
  });
  document.getElementById('btn-clear-selected-patient').addEventListener('click', async () => {
    await newPrescription(false);
    if (window.location.pathname !== '/rx') {
      window.history.replaceState(null, '', '/rx');
    }
    toast('Started a fresh walk-in prescription.');
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#patient-search-wrap')) {
      document.getElementById('patient-search-results').classList.add('hidden');
    }
  });
}

function renderSelectedPatientPill() {
  const pill = document.getElementById('selected-patient-pill');
  const textEl = document.getElementById('selected-patient-pill-text');
  if (!pill || !textEl) return;
  if (state.currentPatient && state.currentPatient.id) {
    const extras = [];
    if (state.currentPatient.bloodGroup) extras.push(state.currentPatient.bloodGroup);
    if (state.currentPatient.notes) extras.push(state.currentPatient.notes);
    textEl.textContent = `Registered: ${state.currentPatient.id} — ${state.currentPatient.name}${extras.length ? ` (${extras.join(' · ')})` : ''}`;
    pill.classList.remove('hidden');
  } else {
    pill.classList.add('hidden');
  }
}

async function selectExistingPatient(patient) {
  if (!patient) return;
  if (state.currentPrescription && hasContent(state.currentPrescription) && state.currentPatient?.id !== patient.id) {
    await saveCurrentPrescription(false);
  }
  state.currentPatient = patient;
  state.savedOnce = false;
  state.currentPrescription = {
    id: null,
    patientId: patient.id,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    patient: { name: patient.name, age: patient.age, ageUnit: patient.ageUnit || 'years', sex: patient.sex, phone: patient.phone, address: patient.address, weight: '', weightUnit: 'kg', height: '', bpSystolic: '', bpDiastolic: '', pulse: '', spo2: '', temperature: '' },
    cc: [],
    examination: blankExamination(),
    investigations: [],
    diagnosis: [],
    diagnosisUncertain: [],
    previousHistory: blankPreviousHistory(),
    medicines: [],
    advice: [],
    followUp: { number: '', unit: 'দিন' },
    adviceSrc: [],
    doctorNotes: ''
  };
  renderAll();
  document.getElementById('topbar-patient-id').textContent = `Patient: ${patient.id}`;
  document.getElementById('topbar-rx-id').textContent = 'Rx: (unsaved)';
  setSaveStatus(`Selected ${patient.name} — ready for new Rx`);
  toast(`Selected ${patient.name} (${patient.id}) for a new prescription.`);
  const ccInput = document.getElementById('cc-input');
  if (ccInput) ccInput.focus();
}

/* ---------------------------------------------------------------- */
/* Registered Patients Directory & Registration Modal               */
/* ---------------------------------------------------------------- */

let patientModalOptions = { selectOnSave: true, returnRoute: null };

function wirePatientsView() {
  document.getElementById('patients-search').addEventListener('input', debounce(() => renderPatientsList(), 180));
  document.getElementById('btn-register-patient-view').addEventListener('click', () => {
    navigateTo('/patients/register');
  });
}

async function renderPatientsList() {
  const [patients, prescriptions] = await Promise.all([
    db.getAll('patients'),
    db.getAll('prescriptions')
  ]);

  const rxCountByPatient = new Map();
  const lastVisitByPatient = new Map();
  prescriptions.forEach((rx) => {
    if (!rx.patientId) return;
    rxCountByPatient.set(rx.patientId, (rxCountByPatient.get(rx.patientId) || 0) + 1);
    const prev = lastVisitByPatient.get(rx.patientId);
    if (!prev || new Date(rx.createdAt) > new Date(prev)) {
      lastVisitByPatient.set(rx.patientId, rx.createdAt);
    }
  });

  patients.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));

  const q = document.getElementById('patients-search').value.trim().toLowerCase();
  const filtered = q
    ? patients.filter((p) =>
        (p.name || '').toLowerCase().includes(q) ||
        (p.id || '').toLowerCase().includes(q) ||
        (p.phone || '').toLowerCase().includes(q) ||
        (p.address || '').toLowerCase().includes(q)
      )
    : patients;

  document.getElementById('patients-total-count').textContent = `Total Registered Patients: ${patients.length}`;
  const tbody = document.getElementById('patients-rows');

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-hint">No registered patients found. Click "+ Register Patient" to add one.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((p, idx) => {
    const ageSex = [p.age ? `${p.age} ${p.ageUnit || 'years'}` : '', p.sex || ''].filter(Boolean).join(' · ') || '—';
    const bloodNotes = [p.bloodGroup ? `Blood: ${p.bloodGroup}` : '', p.notes || ''].filter(Boolean).join(' · ') || '—';
    const rxCount = rxCountByPatient.get(p.id) || 0;
    const lastVisit = lastVisitByPatient.get(p.id);
    return `
      <tr>
        <td>${idx + 1}</td>
        <td><code>${esc(p.id)}</code></td>
        <td><strong>${esc(p.name)}</strong>${p.address ? `<div class="muted" style="font-size:11.5px;">${esc(p.address)}</div>` : ''}</td>
        <td>${esc(ageSex)}</td>
        <td>${esc(p.phone || '—')}</td>
        <td style="max-width:220px;font-size:12px;">${esc(bloodNotes)}</td>
        <td>${rxCount}${lastVisit ? `<div class="muted" style="font-size:11px;">Last: ${esc(formatDate(new Date(lastVisit)))}</div>` : ''}</td>
        <td class="history-actions">
          <button type="button" class="link-btn" data-pat-act="new-rx" data-id="${esc(p.id)}">+ New Rx</button>
          <button type="button" class="link-btn" data-pat-act="edit" data-id="${esc(p.id)}">Edit</button>
          <button type="button" class="link-btn" data-pat-act="history" data-id="${esc(p.id)}">History</button>
          <button type="button" class="link-btn danger" data-pat-act="delete" data-id="${esc(p.id)}">Delete</button>
        </td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('button[data-pat-act]').forEach((btn) => {
    btn.addEventListener('click', () => handlePatientRowAction(btn.dataset.patAct, btn.dataset.id));
  });
}

async function handlePatientRowAction(action, id) {
  const patient = await db.get('patients', id);
  if (!patient) return;

  if (action === 'new-rx') {
    await selectExistingPatient(patient);
    await navigateTo('/rx');
  } else if (action === 'edit') {
    await navigateTo(`/patients/${encodeURIComponent(id)}`);
  } else if (action === 'history') {
    await navigateTo(`/history/patient/${encodeURIComponent(id)}`);
  } else if (action === 'delete') {
    if (!confirm(`Delete registered patient "${patient.name}" (${patient.id})? Existing prescriptions will remain in history.`)) return;
    await db.delete('patients', id);
    if (state.currentPatient && state.currentPatient.id === id) {
      state.currentPatient = null;
      renderSelectedPatientPill();
    }
    toast(`Deleted patient ${patient.name}.`);
    await renderPatientsList();
  }
}

function wirePatientModal() {
  document.getElementById('patient-modal-close').addEventListener('click', () => closePatientModal(true));
  document.getElementById('patient-modal-cancel').addEventListener('click', () => closePatientModal(true));
  document.getElementById('patient-modal-form').addEventListener('submit', savePatientModalForm);
}

function openPatientModal(patient = null, options = {}) {
  patientModalOptions = {
    selectOnSave: options.selectOnSave !== undefined ? options.selectOnSave : true,
    returnRoute: options.returnRoute || null
  };

  const isEdit = !!(patient && patient.id);
  document.getElementById('patient-modal-title').textContent = isEdit ? `Edit Patient — ${patient.id}` : 'Register New Patient';
  document.getElementById('pm-id').value = isEdit ? patient.id : '';
  document.getElementById('pm-name').value = isEdit ? (patient.name || '') : (options.prefillName || '');
  document.getElementById('pm-phone').value = isEdit ? (patient.phone || '') : '';
  document.getElementById('pm-age').value = isEdit ? (patient.age || '') : '';
  document.getElementById('pm-age-unit').value = isEdit ? (patient.ageUnit || 'years') : 'years';
  document.getElementById('pm-sex').value = isEdit ? (patient.sex || '') : '';
  document.getElementById('pm-blood').value = isEdit ? (patient.bloodGroup || '') : '';
  document.getElementById('pm-address').value = isEdit ? (patient.address || '') : '';
  document.getElementById('pm-notes').value = isEdit ? (patient.notes || '') : '';

  const selectWrap = document.getElementById('pm-select-on-save-wrap');
  const selectCheck = document.getElementById('pm-select-on-save');
  selectCheck.checked = Boolean(patientModalOptions.selectOnSave);
  selectWrap.classList.toggle('hidden', patientModalOptions.returnRoute === '/patients');

  document.getElementById('patient-modal-overlay').classList.remove('hidden');
  document.getElementById('pm-name').focus();
}

function closePatientModal(syncRoute = true) {
  const overlay = document.getElementById('patient-modal-overlay');
  if (!overlay || overlay.classList.contains('hidden')) return;
  overlay.classList.add('hidden');
  if (syncRoute && patientModalOptions.returnRoute && window.location.pathname !== patientModalOptions.returnRoute) {
    window.history.replaceState(null, '', patientModalOptions.returnRoute);
    document.title = 'Registered Patients — RxPad';
  }
}

async function savePatientModalForm(e) {
  e.preventDefault();
  const existingId = document.getElementById('pm-id').value.trim();
  const name = document.getElementById('pm-name').value.trim();
  if (!name) {
    toast('Patient full name is required.');
    document.getElementById('pm-name').focus();
    return;
  }

  const prev = existingId ? await db.get('patients', existingId) : null;
  const now = new Date().toISOString();
  const record = {
    ...(prev || {}),
    id: existingId || await generatePatientId(),
    name,
    phone: document.getElementById('pm-phone').value.trim(),
    age: document.getElementById('pm-age').value.trim(),
    ageUnit: document.getElementById('pm-age-unit').value,
    sex: document.getElementById('pm-sex').value,
    bloodGroup: document.getElementById('pm-blood').value,
    address: document.getElementById('pm-address').value.trim(),
    notes: document.getElementById('pm-notes').value.trim(),
    createdAt: prev?.createdAt || now,
    updatedAt: now
  };

  await db.put('patients', record);
  const shouldSelect = document.getElementById('pm-select-on-save').checked && patientModalOptions.returnRoute !== '/patients';
  closePatientModal(true);

  if (shouldSelect) {
    await selectExistingPatient(record);
    if (window.location.pathname !== '/rx') {
      await navigateTo('/rx');
    }
  } else {
    if (state.currentPatient && state.currentPatient.id === record.id) {
      state.currentPatient = record;
      fillPatientForm({ ...state.currentPrescription.patient, ...record });
      renderSelectedPatientPill();
    }
    toast(existingId ? `Updated patient ${record.name}.` : `Registered patient ${record.name} (${record.id}).`);
    if (!document.getElementById('view-patients').classList.contains('hidden')) {
      await renderPatientsList();
    }
  }
}

function clearPatientForm() {
  ['name', 'age', 'sex', 'phone', 'address', 'weight', 'height', 'bp-sys', 'bp-dia', 'pulse', 'spo2', 'temperature'].forEach((f) => {
    const el = document.getElementById(`patient-${f}`);
    if (el) el.value = '';
  });
  document.getElementById('patient-weight-unit').value = 'kg';
  document.getElementById('patient-age-unit').value = 'years';
}

function fillPatientForm(p) {
  document.getElementById('patient-name').value = p.name || '';
  document.getElementById('patient-age').value = p.age || '';
  document.getElementById('patient-age-unit').value = p.ageUnit || 'years';
  document.getElementById('patient-sex').value = p.sex || '';
  document.getElementById('patient-phone').value = p.phone || '';
  document.getElementById('patient-address').value = p.address || '';
  document.getElementById('patient-weight').value = p.weight || '';
  document.getElementById('patient-weight-unit').value = p.weightUnit || 'kg';
  document.getElementById('patient-height').value = p.height || '';
  document.getElementById('patient-bp-sys').value = p.bpSystolic || '';
  document.getElementById('patient-bp-dia').value = p.bpDiastolic || '';
  document.getElementById('patient-pulse').value = p.pulse || '';
  document.getElementById('patient-spo2').value = p.spo2 || '';
  document.getElementById('patient-temperature').value = p.temperature || '';
}

function syncPatientFormIntoState() {
  const rx = state.currentPrescription;
  rx.patient.name = document.getElementById('patient-name').value;
  rx.patient.age = document.getElementById('patient-age').value;
  rx.patient.ageUnit = document.getElementById('patient-age-unit').value;
  rx.patient.sex = document.getElementById('patient-sex').value;
  rx.patient.phone = document.getElementById('patient-phone').value;
  rx.patient.address = document.getElementById('patient-address').value;
  rx.patient.weight = document.getElementById('patient-weight').value;
  rx.patient.weightUnit = document.getElementById('patient-weight-unit').value;
  rx.patient.height = document.getElementById('patient-height').value;
  rx.patient.bpSystolic = document.getElementById('patient-bp-sys').value;
  rx.patient.bpDiastolic = document.getElementById('patient-bp-dia').value;
  rx.patient.pulse = document.getElementById('patient-pulse').value;
  rx.patient.spo2 = document.getElementById('patient-spo2').value;
  rx.patient.temperature = document.getElementById('patient-temperature').value;
}

/* ---------------------------------------------------------------- */
/* Chief Complaints                                                  */
/* ---------------------------------------------------------------- */

// Common symptoms offered as quick tick boxes under the C/C input.
const QUICK_SYMPTOMS = [
  'Fever', 'Fatigue', 'Weight loss', 'Chills', 'Night sweats', 'Headache', 'Cough', 'Sore throat',
  'Shortness of breath', 'Runny or stuffy nose', 'Dizziness', 'Tinnitus', 'Nausea', 'Vomiting',
  'Diarrhea', 'Constipation', 'Abdominal pain', 'Heartburn', 'Bloating', 'Chest pain', 'Back pain',
  'Joint pain', 'Muscle weakness', 'Muscle cramps', 'Rashes', 'Itching', 'Bruises', 'Swelling',
  'Jaundice', 'Fainting'
];
const CC_UNITS = ['days', 'weeks', 'months', 'years', 'hours'];

/* ---- Quick lists: always 30 items, the most-used first ---- */
const QUICK_LIST_SIZE = 30;
const QUICK_CC_PINNED = ['Fever', 'Cough'];                              // always at the top
const QUICK_INV_MAX = 50;  // investigation quick list grows (as you use your own) up to this many
const QUICK_CUSTOM_MIN_USES = 3; // something the doctor typed must be used this often to earn a place

/** How often each complaint / investigation appears in the saved prescriptions. */
async function refreshUsage() {
  const all = await db.getAll('prescriptions');
  const cc = new Map();
  const inv = new Map();
  const bump = (map, raw, keyFn, seen) => {
    const name = String(raw || '').trim();
    if (!name) return;
    const key = keyFn(name);
    if (!key || seen.has(key)) return;   // count a prescription once per item
    seen.add(key);
    const e = map.get(key) || { count: 0, variants: new Map() };
    e.count += 1;
    e.variants.set(name, (e.variants.get(name) || 0) + 1);
    map.set(key, e);
  };
  all.forEach((rx) => {
    const seenCC = new Set();
    (rx.cc || []).forEach((c) => bump(cc, c.text, (n) => n.toLowerCase(), seenCC));
    const seenInv = new Set();
    (rx.investigations || []).forEach((i) => bump(inv, canonicalInv(invName(i)), normInvKey, seenInv));
  });
  state.usage = { cc, inv };
}

function buildQuickList(defaults, pinned, usage) {
  const key = (x) => x.toLowerCase();
  const pinnedKeys = new Set(pinned.map(key));
  const cand = new Map();
  defaults.forEach((d, i) => cand.set(key(d), { name: d, count: (usage.get(key(d)) || {}).count || 0, order: i }));
  usage.forEach((e, k) => {
    if (cand.has(k) || e.count < QUICK_CUSTOM_MIN_USES) return;
    const best = [...e.variants.entries()].sort((a, b) => b[1] - a[1])[0][0];
    cand.set(k, { name: best, count: e.count, order: Infinity });
  });
  const rest = [...cand.entries()]
    .filter(([k]) => !pinnedKeys.has(k))
    .map(([, v]) => v)
    .sort((a, b) => b.count - a.count || a.order - b.order || a.name.localeCompare(b.name));
  const top = pinned.map((p) => defaults.find((d) => key(d) === key(p)) || p);
  return [...top, ...rest.slice(0, QUICK_LIST_SIZE - top.length).map((v) => v.name)];
}

function getQuickCC() { return buildQuickList(QUICK_SYMPTOMS, QUICK_CC_PINNED, (state.usage && state.usage.cc) || new Map()); }

function buildCCQuickPicks() {
  const wrap = document.getElementById('cc-quick');
  wrap.innerHTML = getQuickCC().map((s) => `<label class="qp-item"><input type="checkbox" data-qp="${esc(s)}" /> ${esc(s)}</label>`).join('');
  wrap.querySelectorAll('[data-qp]').forEach((cb) => cb.addEventListener('change', () => {
    const items = state.currentPrescription.cc;
    const key = cb.dataset.qp.toLowerCase();
    if (cb.checked) {
      if (!items.some((c) => (c.text || '').trim().toLowerCase() === key)) items.push({ text: cb.dataset.qp, duration: '', unit: 'days' });
    } else {
      state.currentPrescription.cc = items.filter((c) => (c.text || '').trim().toLowerCase() !== key);
    }
    renderCC();
    scheduleAutosave();
  }));
}

function syncCCQuickPicks() {
  const have = new Set((state.currentPrescription.cc || []).map((c) => (c.text || '').trim().toLowerCase()));
  document.querySelectorAll('#cc-quick [data-qp]').forEach((cb) => { cb.checked = have.has(cb.dataset.qp.toLowerCase()); });
}

function wireCC() {
  buildCCQuickPicks();
  document.getElementById('cc-add-btn').addEventListener('click', () => addComplaint());
  const input = document.getElementById('cc-input');
  const box = document.getElementById('cc-suggestions');
  attachDropdownNav(input, box, () => addComplaint());
  input.addEventListener('input', debounce(() => {
    const q = input.value.trim().toLowerCase();
    if (!q) { box.classList.add('hidden'); return; }
    const matches = COMMON_COMPLAINTS.filter((c) => c.toLowerCase().includes(q)).slice(0, 6);
    box.innerHTML = matches.map((c) => `<div class="dropdown-item" data-nav data-val="${esc(c)}">${esc(c)}</div>`).join('');
    highlightFirstNavItem(box);
    box.classList.toggle('hidden', matches.length === 0);
    box.querySelectorAll('.dropdown-item').forEach((item) => {
      item.addEventListener('click', () => { input.value = item.dataset.val; box.classList.add('hidden'); input.focus(); });
    });
  }, 150));
  document.getElementById('cc-duration').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addComplaint(); } });
}

function addComplaint() {
  const input = document.getElementById('cc-input');
  const duration = document.getElementById('cc-duration');
  const unit = document.getElementById('cc-unit');
  const text = input.value.trim();
  if (!text) return;
  state.currentPrescription.cc.push({ text, duration: duration.value.trim(), unit: unit.value });
  input.value = ''; duration.value = '';
  document.getElementById('cc-suggestions').classList.add('hidden');
  renderCC();
  scheduleAutosave();
  input.focus();
}

function renderCC() {
  const list = document.getElementById('cc-list');
  const items = state.currentPrescription.cc;
  // Every added complaint is editable in place: rename it, or add / change its duration.
  list.innerHTML = items.map((c, i) => `
    <div class="chip-row cc-row" data-idx="${i}">
      <input type="text" class="inline-edit cc-edit-text" data-idx="${i}" value="${esc(c.text)}" title="Click to edit" />
      <input type="text" class="inline-edit cc-edit-duration" data-idx="${i}" value="${esc(c.duration || '')}" placeholder="Duration" title="Add or change the duration" />
      <select class="inline-edit cc-edit-unit" data-idx="${i}" title="Duration unit">
        ${CC_UNITS.map((u) => `<option ${u === (c.unit || 'days') ? 'selected' : ''}>${u}</option>`).join('')}
      </select>
      <button class="icon-btn remove-cc" data-idx="${i}" title="Remove">✕</button>
    </div>`).join('') || '<div class="empty-hint">No complaints added yet.</div>';
  list.querySelectorAll('.cc-edit-text').forEach((el) => {
    el.addEventListener('input', () => { items[+el.dataset.idx].text = el.value; scheduleAutosave(); });
    el.addEventListener('change', () => {
      const idx = +el.dataset.idx;
      items[idx].text = el.value.trim();
      if (!items[idx].text) items.splice(idx, 1);
      renderCC();
      scheduleAutosave();
    });
  });
  list.querySelectorAll('.cc-edit-duration').forEach((el) => el.addEventListener('input', () => { items[+el.dataset.idx].duration = el.value.trim(); scheduleAutosave(); }));
  list.querySelectorAll('.cc-edit-unit').forEach((el) => el.addEventListener('change', () => { items[+el.dataset.idx].unit = el.value; scheduleAutosave(); }));
  list.querySelectorAll('.remove-cc').forEach((btn) => {
    btn.addEventListener('click', () => { items.splice(+btn.dataset.idx, 1); renderCC(); scheduleAutosave(); });
  });
  syncCCQuickPicks();
}

/* ---------------------------------------------------------------- */
/* O/E                                                                */
/* ---------------------------------------------------------------- */

function buildOEUI() {
  const toggleWrap = document.getElementById('oe-section-toggles');
  const panelsWrap = document.getElementById('oe-panels');

  toggleWrap.innerHTML = OE_SECTION_ORDER.map((key) => {
    const def = OE_SECTIONS[key];
    return `<label class="oe-toggle"><input type="checkbox" data-section="${key}" /> ${esc(def.label)}</label>`;
  }).join('');

  panelsWrap.innerHTML = OE_SECTION_ORDER.map((key) => {
    const def = OE_SECTIONS[key];
    const fieldsHtml = def.fields.map((f) => renderOEFieldControl(key, f)).join('');
    return `<div class="oe-panel hidden" data-panel="${key}">
      <div class="oe-panel-title">${esc(def.label)}</div>
      <div class="oe-panel-fields">${fieldsHtml}</div>
    </div>`;
  }).join('') + `<div class="oe-panel-other">
      <label class="field-label">Other</label>
      <textarea id="oe-other" rows="2" placeholder="Any other examination findings..."></textarea>
    </div>`;

  toggleWrap.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const key = cb.dataset.section;
      state.currentPrescription.examination[key].enabled = cb.checked;
      document.querySelector(`.oe-panel[data-panel="${key}"]`).classList.toggle('hidden', !cb.checked);
      scheduleAutosave();
    });
  });

  document.getElementById('oe-other').addEventListener('input', (e) => {
    state.currentPrescription.examination.other = e.target.value;
    scheduleAutosave();
  });

  panelsWrap.querySelectorAll('[data-oe-input]').forEach(wireOEFieldEvents);
  panelsWrap.querySelectorAll('[data-oe-height-unit]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const { section, field } = sel.dataset;
      const heightEl = document.getElementById(`oe-${section}-${field}`);
      const values = state.currentPrescription.examination[section].values;
      const oldUnit = values[`${field}Unit`] || 'in';
      const newUnit = sel.value;
      const current = parseFloat(heightEl.value);
      if (!isNaN(current) && oldUnit !== newUnit) {
        const converted = newUnit === 'cm' ? current * 2.54 : current / 2.54;
        heightEl.value = String(Math.round(converted * 10) / 10);
        setOEValue(section, field, heightEl.value);
      }
      values[`${field}Unit`] = newUnit;
      recalcVitalsBMI();
      scheduleAutosave();
    });
  });
}

function renderOEFieldControl(sectionKey, field) {
  const id = `oe-${sectionKey}-${field.key}`;
  if (field.type === 'text') {
    const inputHtml = `<input type="text" id="${id}" data-oe-input data-section="${sectionKey}" data-field="${field.key}" data-type="text" placeholder="${esc(field.placeholder || '')}" />`;
    return `<div class="oe-field-row">
      <label class="field-label" for="${id}">${esc(field.label)}</label>
      ${field.unit ? `<div class="unit-input">${inputHtml}<span class="unit-suffix">${esc(field.unit)}</span></div>` : inputHtml}
    </div>`;
  }
  if (field.type === 'bp') {
    return `<div class="oe-field-row">
      <label class="field-label">${esc(field.label)}</label>
      <div class="unit-input bp-input">
        <input type="text" class="bp-num" id="${id}-sys" data-oe-input data-section="${sectionKey}" data-field="${field.key}" data-type="bp" placeholder="120" />
        <span>/</span>
        <input type="text" class="bp-num" id="${id}-dia" data-oe-input data-section="${sectionKey}" data-field="${field.key}" data-type="bp" placeholder="80" />
        <span class="unit-suffix">${esc(field.unit || 'mmHg')}</span>
      </div>
    </div>`;
  }
  if (field.type === 'height') {
    return `<div class="oe-field-row">
      <label class="field-label" for="${id}">${esc(field.label)}</label>
      <div class="unit-input">
        <input type="text" id="${id}" data-oe-input data-section="${sectionKey}" data-field="${field.key}" data-type="height" placeholder="${esc(field.placeholder || '')}" />
        <select class="unit-select" id="${id}-unit" data-oe-height-unit data-section="${sectionKey}" data-field="${field.key}">
          <option value="in">in</option>
          <option value="cm">cm</option>
        </select>
      </div>
    </div>`;
  }
  if (field.type === 'computed') {
    return `<div class="oe-field-row">
      <label class="field-label">${esc(field.label)}</label>
      <div class="unit-input"><span id="${id}" class="computed-value">—</span><span class="unit-suffix">${esc(field.unit || '')}</span></div>
    </div>`;
  }
  if (field.type === 'select') {
    const opts = ['', ...field.options].map((o) => `<option value="${esc(o)}">${esc(o || '— select —')}</option>`).join('')
      + `<option value="__custom__">✎ Custom / Other…</option>`;
    return `<div class="oe-field-row">
      <label class="field-label" for="${id}">${esc(field.label)}</label>
      <select id="${id}" data-oe-input data-section="${sectionKey}" data-field="${field.key}" data-type="select">${opts}</select>
      <input type="text" class="oe-custom-text hidden" data-oe-custom data-section="${sectionKey}" data-field="${field.key}" placeholder="Type custom finding..." />
    </div>`;
  }
  if (field.type === 'chips') {
    const chips = field.options.map((o) => `<button type="button" class="chip-option" data-section="${sectionKey}" data-field="${field.key}" data-val="${esc(o)}">${esc(o)}</button>`).join('');
    return `<div class="oe-field-row oe-field-row-chips">
      <label class="field-label">${esc(field.label)}</label>
      <div class="chip-options" data-oe-input data-section="${sectionKey}" data-field="${field.key}" data-type="chips">${chips}</div>
      <input type="text" class="oe-custom-text" data-oe-custom data-section="${sectionKey}" data-field="${field.key}" placeholder="Add custom finding + Enter" />
    </div>`;
  }
  return '';
}

function wireOEFieldEvents(el) {
  const type = el.dataset.type;
  const section = el.dataset.section;
  const field = el.dataset.field;

  if (type === 'text') {
    el.addEventListener('input', () => {
      setOEValue(section, field, el.value);
      if (section === 'vitals' && (field === 'weight' || field === 'height')) recalcVitalsBMI();
      scheduleAutosave();
    });
  } else if (type === 'bp') {
    el.addEventListener('input', () => {
      const sysEl = document.getElementById(`oe-${section}-${field}-sys`);
      const diaEl = document.getElementById(`oe-${section}-${field}-dia`);
      const combined = (sysEl.value || diaEl.value) ? `${sysEl.value}/${diaEl.value}` : '';
      setOEValue(section, field, combined);
      scheduleAutosave();
    });
  } else if (type === 'height') {
    el.addEventListener('input', () => {
      setOEValue(section, field, el.value);
      if (section === 'vitals' && field === 'height') recalcVitalsBMI();
      scheduleAutosave();
    });
  } else if (type === 'select') {
    el.addEventListener('change', () => {
      const customInput = document.querySelector(`[data-oe-custom][data-section="${section}"][data-field="${field}"]`);
      if (el.value === '__custom__') {
        customInput.classList.remove('hidden');
        customInput.focus();
      } else {
        customInput.classList.add('hidden');
        setOEValue(section, field, el.value);
        scheduleAutosave();
      }
    });
  } else if (type === 'chips') {
    el.querySelectorAll('.chip-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.classList.toggle('active');
        const active = [...el.querySelectorAll('.chip-option.active')].map((b) => b.dataset.val);
        setOEValue(section, field, active);
        scheduleAutosave();
      });
    });
  }
}

document.addEventListener('input', (e) => {
  if (e.target.matches('[data-oe-custom]')) {
    const { section, field } = e.target.dataset;
    const select = document.querySelector(`select[data-section="${section}"][data-field="${field}"]`);
    if (select) {
      setOEValue(section, field, e.target.value);
    } else {
      // chips custom addition handled on Enter
    }
  }
});
document.addEventListener('keydown', (e) => {
  if (e.target.matches('[data-oe-custom]') && e.key === 'Enter') {
    e.preventDefault();
    const { section, field } = e.target.dataset;
    const chipWrap = document.querySelector(`.chip-options[data-section="${section}"][data-field="${field}"]`);
    if (chipWrap && e.target.value.trim()) {
      const val = e.target.value.trim();
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'chip-option active'; btn.dataset.section = section; btn.dataset.field = field; btn.dataset.val = val;
      btn.textContent = val;
      chipWrap.appendChild(btn);
      btn.addEventListener('click', () => {
        btn.remove();
        const active = [...chipWrap.querySelectorAll('.chip-option.active')].map((b) => b.dataset.val);
        setOEValue(section, field, active);
        scheduleAutosave();
      });
      const active = [...chipWrap.querySelectorAll('.chip-option.active')].map((b) => b.dataset.val);
      setOEValue(section, field, active);
      e.target.value = '';
      scheduleAutosave();
    }
  }
});

function setOEValue(section, field, value) {
  state.currentPrescription.examination[section].values[field] = value;
}

function renderOE() {
  const ex = state.currentPrescription.examination;
  OE_SECTION_ORDER.forEach((key) => {
    const enabled = !!ex[key].enabled;
    document.querySelector(`input[data-section="${key}"]`).checked = enabled;
    document.querySelector(`.oe-panel[data-panel="${key}"]`).classList.toggle('hidden', !enabled);
    const def = OE_SECTIONS[key];
    def.fields.forEach((f) => {
      const val = ex[key].values[f.key];
      const id = `oe-${key}-${f.key}`;
      if (f.type === 'text') {
        const el = document.getElementById(id); if (el) el.value = val || '';
      } else if (f.type === 'bp') {
        const [sys, dia] = (val || '').split('/');
        const sysEl = document.getElementById(`${id}-sys`); if (sysEl) sysEl.value = sys || '';
        const diaEl = document.getElementById(`${id}-dia`); if (diaEl) diaEl.value = dia || '';
      } else if (f.type === 'height') {
        const el = document.getElementById(id); if (el) el.value = val || '';
        const unitEl = document.getElementById(`${id}-unit`);
        if (unitEl) unitEl.value = ex[key].values[`${f.key}Unit`] || 'in';
      } else if (f.type === 'computed') {
        // populated by recalcVitalsBMI() below, not from stored data directly
      } else if (f.type === 'select') {
        const el = document.getElementById(id);
        const customInput = document.querySelector(`[data-oe-custom][data-section="${key}"][data-field="${f.key}"]`);
        if (el) {
          if (val && !f.options.includes(val)) {
            el.value = '__custom__';
            if (customInput) { customInput.classList.remove('hidden'); customInput.value = val; }
          } else {
            el.value = val || '';
            if (customInput) { customInput.classList.add('hidden'); customInput.value = ''; }
          }
        }
      } else if (f.type === 'chips') {
        document.querySelectorAll(`.chip-option[data-section="${key}"][data-field="${f.key}"]`).forEach((btn) => {
          btn.classList.toggle('active', Array.isArray(val) && val.includes(btn.dataset.val));
        });
      }
    });
  });
  document.getElementById('oe-other').value = ex.other || '';
  recalcVitalsBMI();
}

function recalcVitalsBMI() {
  if (!state.currentPrescription) return;
  const values = state.currentPrescription.examination.vitals.values;
  const w = parseFloat(values.weight);
  let h = parseFloat(values.height);
  const heightUnit = values.heightUnit || 'in';
  if (!isNaN(h) && heightUnit === 'in') h = h * 2.54;
  const bmiEl = document.getElementById('oe-vitals-bmi');
  if (w > 0 && h > 0) {
    values.bmi = (w / Math.pow(h / 100, 2)).toFixed(1);
    if (bmiEl) bmiEl.textContent = values.bmi;
  } else {
    values.bmi = '';
    if (bmiEl) bmiEl.textContent = '—';
  }
}

/* ---------------------------------------------------------------- */
/* Previous History                                                   */
/* ---------------------------------------------------------------- */

async function buildPreviousHistoryUI() {
  const diseaseOptions = await getDiseaseHistoryOptions();
  const familyOptions = [...FAMILY_HISTORY_OPTIONS, ...(await getCustomItems('familyHistoryOption'))];
  const allergyOptions = [...ALLERGY_OPTIONS, ...(await getCustomItems('allergyOption'))];
  const gynaeOptions = await getGynaeHistoryOptions();

  document.getElementById('ph-disease-checklist').innerHTML = diseaseOptions.map((d) =>
    `<label class="checklist-item"><input type="checkbox" data-ph-disease value="${esc(d)}" /> ${esc(d)}</label>`
  ).join('');
  document.getElementById('ph-family-checklist').innerHTML = familyOptions.map((f) =>
    `<label class="checklist-item"><input type="checkbox" data-ph-family value="${esc(f)}" /> ${esc(f)}</label>`
  ).join('');
  document.getElementById('ph-allergy-checklist').innerHTML = allergyOptions.map((a) =>
    `<label class="checklist-item"><input type="checkbox" data-ph-allergy value="${esc(a)}" /> ${esc(a)}</label>`
  ).join('');
  document.getElementById('ph-gynae-checklist').innerHTML = gynaeOptions.map((g) =>
    `<label class="checklist-item"><input type="checkbox" data-ph-gynae value="${esc(g)}" /> ${esc(g)}</label>`
  ).join('');

  document.querySelectorAll('[data-ph-disease]').forEach((cb) => cb.addEventListener('change', () => {
    toggleArrayValue(state.currentPrescription.previousHistory.diseaseHistory, cb.value, cb.checked);
    scheduleAutosave();
  }));
  document.querySelectorAll('[data-ph-family]').forEach((cb) => cb.addEventListener('change', () => {
    toggleArrayValue(state.currentPrescription.previousHistory.familyHistory, cb.value, cb.checked);
    scheduleAutosave();
  }));
  document.querySelectorAll('[data-ph-allergy]').forEach((cb) => cb.addEventListener('change', () => {
    toggleArrayValue(state.currentPrescription.previousHistory.allergyHistory, cb.value, cb.checked);
    scheduleAutosave();
  }));
  document.querySelectorAll('[data-ph-gynae]').forEach((cb) => cb.addEventListener('change', () => {
    toggleArrayValue(state.currentPrescription.previousHistory.obGyn.gynaeHistory, cb.value, cb.checked);
    scheduleAutosave();
  }));

  document.getElementById('ph-no-drug-history').addEventListener('change', (e) => {
    state.currentPrescription.previousHistory.noDrugHistory = e.target.checked;
    scheduleAutosave();
  });

  const drugInput = document.getElementById('ph-drug-input');
  const drugBox = document.getElementById('ph-drug-suggestions');
  attachDropdownNav(drugInput, drugBox, () => { if (drugInput.value.trim()) { addDrugHistoryItem(drugInput.value.trim()); drugInput.value = ''; drugBox.classList.add('hidden'); } });
  drugInput.addEventListener('input', debounce(async () => {
    const q = drugInput.value.trim();
    if (!q) { drugBox.classList.add('hidden'); return; }
    const results = await searchMedicines(q, 8);
    drugBox.innerHTML = results.map((m) => `<div class="dropdown-item" data-nav data-name="${esc(m.brandName)}">${esc(m.brandName)} ${esc(m.strength || '')}</div>`).join('')
      || `<div class="dropdown-item" data-nav data-name="${esc(q)}">Add "${esc(q)}"</div>`;
    highlightFirstNavItem(drugBox);
    drugBox.classList.remove('hidden');
    drugBox.querySelectorAll('.dropdown-item').forEach((item) => {
      item.addEventListener('click', () => { addDrugHistoryItem(item.dataset.name); drugInput.value = ''; drugBox.classList.add('hidden'); });
    });
  }, 150));

  document.getElementById('ph-disease-other-add').addEventListener('click', async () => {
    const el = document.getElementById('ph-disease-other');
    const val = el.value.trim();
    if (!val) return;
    await saveCustomItem('diseaseHistoryOption', val);
    toggleArrayValue(state.currentPrescription.previousHistory.diseaseHistory, val, true);
    el.value = '';
    await buildPreviousHistoryUI();
    renderPreviousHistory();
    scheduleAutosave();
  });

  document.getElementById('ph-allergy-other-add').addEventListener('click', async () => {
    const el = document.getElementById('ph-allergy-other');
    const val = el.value.trim();
    if (!val) return;
    await saveCustomItem('allergyOption', val);
    toggleArrayValue(state.currentPrescription.previousHistory.allergyHistory, val, true);
    el.value = '';
    await buildPreviousHistoryUI();
    renderPreviousHistory();
    scheduleAutosave();
  });

  document.getElementById('ph-family-details').addEventListener('input', (e) => {
    state.currentPrescription.previousHistory.familyHistoryDetails = e.target.value;
    scheduleAutosave();
  });
  document.getElementById('ph-other-history').addEventListener('input', (e) => {
    state.currentPrescription.previousHistory.otherHistory = e.target.value;
    scheduleAutosave();
  });

  // Obstetric & Gynaecological History
  document.getElementById('ph-lmp').addEventListener('input', (e) => {
    state.currentPrescription.previousHistory.obGyn.lmp = e.target.value;
    updateObGynVisibility();
    scheduleAutosave();
  });
  [['ph-gravida', 'gravida'], ['ph-para', 'para'], ['ph-abortions', 'abortions'], ['ph-living', 'living'],
   ['ph-cycle-duration', 'cycleDuration'], ['ph-obstetric-other', 'obstetricOther']].forEach(([id, field]) => {
    document.getElementById(id).addEventListener('input', (e) => {
      state.currentPrescription.previousHistory.obGyn[field] = e.target.value;
      scheduleAutosave();
    });
  });
  [['ph-menstrual-cycle', 'menstrualCycle'], ['ph-flow', 'flow'], ['ph-dysmenorrhea', 'dysmenorrhea'], ['ph-menopause', 'menopause']].forEach(([id, field]) => {
    document.getElementById(id).addEventListener('change', (e) => {
      state.currentPrescription.previousHistory.obGyn[field] = e.target.value;
      scheduleAutosave();
    });
  });
  document.querySelectorAll('input[name="ph-pregnancy-status"]').forEach((radio) => radio.addEventListener('change', () => {
    state.currentPrescription.previousHistory.obGyn.pregnancyStatus = radio.value;
    scheduleAutosave();
  }));
  document.getElementById('ph-gynae-other-add').addEventListener('click', async () => {
    const el = document.getElementById('ph-gynae-other');
    const val = el.value.trim();
    if (!val) return;
    await saveCustomItem('gynaeHistoryOption', val);
    toggleArrayValue(state.currentPrescription.previousHistory.obGyn.gynaeHistory, val, true);
    el.value = '';
    await buildPreviousHistoryUI();
    renderPreviousHistory();
    scheduleAutosave();
  });

  document.querySelectorAll('[data-ph-toggle]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const key = cb.dataset.phToggle;
      phSectionsOpen[key] = cb.checked;
      const panel = document.querySelector(`[data-ph-panel="${key}"]`);
      if (panel) panel.classList.toggle('hidden', !cb.checked);
    });
  });

  document.getElementById('prevhx-toggle').addEventListener('click', () => {
    if (window.matchMedia('(max-width: 767px)').matches) return;
    togglePanelCollapse('prevhx-toggle', 'prevhx-body');
  });

  renderPreviousHistory();
}

function toggleArrayValue(arr, value, shouldInclude) {
  const idx = arr.indexOf(value);
  if (shouldInclude && idx === -1) arr.push(value);
  else if (!shouldInclude && idx !== -1) arr.splice(idx, 1);
}

function addDrugHistoryItem(text) {
  const list = state.currentPrescription.previousHistory.drugHistory;
  if (list.some((d) => d.toLowerCase() === text.toLowerCase())) return;
  list.push(text);
  renderPreviousHistory();
  scheduleAutosave();
}

function togglePanelCollapse(toggleId, bodyId) {
  const body = document.getElementById(bodyId);
  const toggle = document.getElementById(toggleId);
  const collapsed = body.classList.toggle('hidden');
  const caret = toggle ? toggle.querySelector('.panel-caret') : null;
  if (caret) {
    caret.textContent = collapsed ? '▸' : '▾';
  }
}

function wireMobilePanelCollapse() {
  const mq = window.matchMedia('(max-width: 767px)');
  const panels = [...document.querySelectorAll('[data-mobile-collapsible]')];

  const syncPanelsForViewport = () => {
    const isMobile = mq.matches;
    panels.forEach((panel) => {
      panel.classList.toggle('mobile-collapsed', isMobile);
    });
    if (isMobile) {
      const prevBody = document.getElementById('prevhx-body');
      if (prevBody) prevBody.classList.remove('hidden');
    }
  };

  panels.forEach((panel) => {
    const title = panel.querySelector(':scope > .panel-title');
    if (!title) return;
    title.addEventListener('click', () => {
      if (!mq.matches) return;
      panel.classList.toggle('mobile-collapsed');
    });
  });

  syncPanelsForViewport();
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', syncPanelsForViewport);
  } else if (typeof mq.addListener === 'function') {
    mq.addListener(syncPanelsForViewport);
  }
}

function renderPreviousHistory() {
  if (!state.currentPrescription) return;
  const ph = state.currentPrescription.previousHistory;

  document.querySelectorAll('[data-ph-toggle]').forEach((cb) => {
    const key = cb.dataset.phToggle;
    cb.checked = !!phSectionsOpen[key];
    const panel = document.querySelector(`[data-ph-panel="${key}"]`);
    if (panel) panel.classList.toggle('hidden', !phSectionsOpen[key]);
  });

  document.getElementById('ph-no-drug-history').checked = !!ph.noDrugHistory;
  document.querySelectorAll('[data-ph-disease]').forEach((cb) => { cb.checked = ph.diseaseHistory.includes(cb.value); });
  document.querySelectorAll('[data-ph-family]').forEach((cb) => { cb.checked = ph.familyHistory.includes(cb.value); });
  document.querySelectorAll('[data-ph-allergy]').forEach((cb) => { cb.checked = ph.allergyHistory.includes(cb.value); });
  document.getElementById('ph-family-details').value = ph.familyHistoryDetails || '';
  document.getElementById('ph-other-history').value = ph.otherHistory || '';

  const drugList = document.getElementById('ph-drug-list');
  drugList.innerHTML = ph.drugHistory.map((d, i) => `<div class="chip-row" data-idx="${i}"><span>${esc(d)}</span><button class="icon-btn remove-drughx" data-idx="${i}">✕</button></div>`).join('') || '<div class="empty-hint">No prior/current medications recorded.</div>';
  drugList.querySelectorAll('.remove-drughx').forEach((btn) => btn.addEventListener('click', () => { ph.drugHistory.splice(+btn.dataset.idx, 1); renderPreviousHistory(); scheduleAutosave(); }));

  const og = ph.obGyn;
  document.getElementById('ph-lmp').value = og.lmp || '';
  document.getElementById('ph-gravida').value = og.gravida || '';
  document.getElementById('ph-para').value = og.para || '';
  document.getElementById('ph-abortions').value = og.abortions || '';
  document.getElementById('ph-living').value = og.living || '';
  document.getElementById('ph-menstrual-cycle').value = og.menstrualCycle || '';
  document.getElementById('ph-cycle-duration').value = og.cycleDuration || '';
  document.getElementById('ph-flow').value = og.flow || '';
  document.getElementById('ph-dysmenorrhea').value = og.dysmenorrhea || '';
  document.getElementById('ph-menopause').value = og.menopause || '';
  document.getElementById('ph-obstetric-other').value = og.obstetricOther || '';
  document.querySelectorAll('input[name="ph-pregnancy-status"]').forEach((radio) => { radio.checked = radio.value === og.pregnancyStatus; });
  document.querySelectorAll('[data-ph-gynae]').forEach((cb) => { cb.checked = og.gynaeHistory.includes(cb.value); });

  updateObGynVisibility();
}

/**
 * Shows/hides the Obstetric & Gynaecological History subsection based on
 * sex, puts a subtle red attention indicator on LMP for female patients,
 * and reveals the Pregnancy Status picker only when LMP is >30 days old —
 * never auto-selecting an answer, per the "don't assume pregnancy" rule.
 */
function updateObGynVisibility() {
  if (!state.currentPrescription) return;
  const isFemale = state.currentPrescription.patient.sex === 'Female';

  const toggleLabel = document.getElementById('obgyn-toggle-label');
  const toggleCheckbox = document.querySelector('[data-ph-toggle="obGyn"]');
  const section = document.getElementById('obgyn-subsection');

  if (toggleLabel) toggleLabel.classList.toggle('hidden', !isFemale);

  if (!isFemale) {
    // Not applicable for male patients — force the chip off and the panel
    // closed. Any previously entered data is untouched, just not shown.
    phSectionsOpen.obGyn = false;
    if (toggleCheckbox) toggleCheckbox.checked = false;
    if (section) section.classList.add('hidden');
  } else if (section && toggleCheckbox) {
    // Female: panel visibility follows the chip, same as every other
    // Previous History category.
    section.classList.toggle('hidden', !phSectionsOpen.obGyn);
    toggleCheckbox.checked = !!phSectionsOpen.obGyn;
  }

  const lmpWrap = document.getElementById('lmp-field-wrap');
  if (lmpWrap) lmpWrap.classList.toggle('lmp-attention', isFemale);

  const pregBox = document.getElementById('pregnancy-status-box');
  if (!pregBox) return;
  let showPregBox = false;
  if (isFemale) {
    const lmpVal = state.currentPrescription.previousHistory.obGyn.lmp;
    if (lmpVal) {
      const lmpDate = new Date(lmpVal);
      if (!isNaN(lmpDate.getTime())) {
        const diffDays = (Date.now() - lmpDate.getTime()) / 86400000;
        if (diffDays > 30) showPregBox = true;
      }
    }
  }
  pregBox.classList.toggle('hidden', !showPregBox);
}

/* ---------------------------------------------------------------- */
/* Diagnosis                                                          */
/* ---------------------------------------------------------------- */

async function buildDiagnosisUI() {
  const custom = await getCustomItems('diagnosis');
  const categories = { ...DIAGNOSIS_CATEGORIES };
  if (custom.length) categories['My Diagnoses'] = custom;
  const templates = await getAllTemplatesCached();
  const templateNames = new Set(templates.map((t) => (t.diagnosis || '').trim().toLowerCase()));

  const wrap = document.getElementById('diagnosis-categories');
  wrap.innerHTML = Object.entries(categories).map(([cat, items]) => `
    <div class="diagnosis-category" data-category="${esc(cat)}">
      <div class="diagnosis-category-title">${esc(cat)}</div>
      <div class="checklist-grid">
        ${items.map((d) => `<label class="checklist-item" data-dx-item="${esc(d.toLowerCase())}"><input type="checkbox" data-dx value="${esc(d)}" /> ${esc(d)}${templateNames.has(d.trim().toLowerCase()) ? ' <span class="tpl-badge">Treatment available</span>' : ''}</label>`).join('')}
      </div>
    </div>`).join('');

  wrap.querySelectorAll('[data-dx]').forEach((cb) => cb.addEventListener('change', () => {
    toggleArrayValue(state.currentPrescription.diagnosis, cb.value, cb.checked);
    renderDiagnosisSelected();
    scheduleAutosave();
  }));

  document.getElementById('diagnosis-search').addEventListener('input', debounce((e) => {
    const q = e.target.value.trim().toLowerCase();
    if (q) {
      const catWrap = document.getElementById('diagnosis-categories');
      const toggle = document.getElementById('diagnosis-toggle');
      if (catWrap.classList.contains('hidden')) {
        catWrap.classList.remove('hidden');
        const caret = toggle ? toggle.querySelector('.panel-caret') : null;
        if (caret) caret.textContent = '▾';
      }
    }
    wrap.querySelectorAll('.diagnosis-category').forEach((catEl) => {
      let anyVisible = false;
      catEl.querySelectorAll('.checklist-item').forEach((item) => {
        const match = !q || item.dataset.dxItem.includes(q);
        item.classList.toggle('hidden', !match);
        if (match) anyVisible = true;
      });
      catEl.classList.toggle('hidden', !anyVisible);
    });
  }, 120));

  document.getElementById('diagnosis-custom-add').addEventListener('click', async () => {
    const el = document.getElementById('diagnosis-custom-input');
    const val = el.value.trim();
    if (!val) return;
    await saveCustomItem('diagnosis', val);
    toggleArrayValue(state.currentPrescription.diagnosis, val, true);
    el.value = '';
    document.getElementById('diagnosis-search').value = '';
    await buildDiagnosisUI();
    renderDiagnosis();
    scheduleAutosave();
  });

  document.getElementById('diagnosis-toggle').addEventListener('click', () => {
    if (window.matchMedia('(max-width: 767px)').matches) return;
    togglePanelCollapse('diagnosis-toggle', 'diagnosis-categories');
  });

  renderDiagnosis();
}

function renderDiagnosis() {
  if (!state.currentPrescription) return;
  const dx = state.currentPrescription.diagnosis;
  document.querySelectorAll('[data-dx]').forEach((cb) => { cb.checked = dx.includes(cb.value); });
  renderDiagnosisSelected();
}

function renderDiagnosisSelected() {
  if (!state.currentPrescription) return;
  const rx = state.currentPrescription;
  const dx = rx.diagnosis;
  // "Not confirmed" flags only make sense for diagnoses that are still selected.
  rx.diagnosisUncertain = (rx.diagnosisUncertain || []).filter((d) => dx.includes(d));
  const wrap = document.getElementById('diagnosis-selected');
  wrap.innerHTML = dx.map((d, i) => `<div class="chip-row" data-idx="${i}"><span>${esc(d)}</span><label class="dx-uncertain" title="Tick if this diagnosis is not confirmed — prints (?) after it"><input type="checkbox" class="dx-uncertain-cb" data-idx="${i}" ${rx.diagnosisUncertain.includes(d) ? 'checked' : ''} /><span>(?)</span></label><button class="icon-btn remove-dx" data-idx="${i}">✕</button></div>`).join('') || '<div class="empty-hint">No diagnosis selected yet.</div>';
  wrap.querySelectorAll('.dx-uncertain-cb').forEach((cb) => cb.addEventListener('change', () => {
    toggleArrayValue(rx.diagnosisUncertain, dx[+cb.dataset.idx], cb.checked);
    scheduleAutosave();
  }));
  wrap.querySelectorAll('.remove-dx').forEach((btn) => btn.addEventListener('click', () => {
    const val = dx[+btn.dataset.idx];
    dx.splice(+btn.dataset.idx, 1);
    document.querySelectorAll(`[data-dx][value="${CSS.escape(val)}"]`).forEach((cb) => { cb.checked = false; });
    renderDiagnosisSelected();
    scheduleAutosave();
  }));
  renderSavedTreatmentsBanner();
}

async function renderSavedTreatmentsBanner() {
  if (!state.currentPrescription) return;
  const banner = document.getElementById('saved-treatments-banner');
  if (!banner) return;
  const dx = state.currentPrescription.diagnosis;
  if (!dx.length) { banner.innerHTML = ''; banner.classList.add('hidden'); return; }

  const matches = [];
  for (const name of dx) {
    const tpl = await getTemplateForDiagnosis(name);
    if (tpl) matches.push(tpl);
  }
  if (!matches.length) { banner.innerHTML = ''; banner.classList.add('hidden'); return; }

  banner.classList.remove('hidden');
  banner.innerHTML = `<div class="saved-tpl-title">Saved treatments available</div>` +
    matches.map((t) => `
      <div class="saved-tpl-row">
        <span>${esc(t.diagnosis)} — ${t.medicines.length} medicine${t.medicines.length === 1 ? '' : 's'}${t.advice.length ? `, ${t.advice.length} advice` : ''}${t.investigations.length ? `, ${t.investigations.length} investigation${t.investigations.length === 1 ? '' : 's'}` : ''}</span>
        <button class="btn btn-small load-tpl-btn" data-id="${t.id}">Review &amp; Load</button>
      </div>`).join('');

  banner.querySelectorAll('.load-tpl-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = matches.find((t) => t.id === Number(btn.dataset.id));
      if (tpl) loadTreatmentTemplate(tpl);
    });
  });
}

async function loadTreatmentTemplate(tpl) {
  const rx = state.currentPrescription;
  let addedMeds = 0, skippedMeds = 0, addedAdvice = 0, addedInv = 0;

  for (const m of tpl.medicines) {
    const dupIdx = rx.medicines.findIndex((existing) =>
      existing.brandName.toLowerCase() === m.brandName.toLowerCase() && (existing.strength || '') === (m.strength || ''));
    if (dupIdx !== -1) {
      const addAnyway = confirm(`"${m.brandName} ${m.strength || ''}" is already in this prescription.\n\nOK = add it again anyway\nCancel = skip (keep the existing one)`);
      if (!addAnyway) { skippedMeds++; continue; }
    }
    rx.medicines.push(JSON.parse(JSON.stringify(m)));
    addedMeds++;
  }
  for (const a of tpl.advice) {
    if (!rx.advice.includes(a)) { rx.advice.push(a); addedAdvice++; }
  }
  for (const inv of tpl.investigations) {
    const name = typeof inv === 'string' ? inv : inv.name;
    if (!rx.investigations.some((i) => (typeof i === 'string' ? i : i.name).toLowerCase() === name.toLowerCase())) {
      rx.investigations.push(inv); addedInv++;
    }
  }

  renderMedicines();
  renderAdvice();
  renderInvestigations();
  scheduleAutosave();
  toast(`Loaded from: ${tpl.diagnosis} treatment template (${addedMeds} medicine${addedMeds === 1 ? '' : 's'} added${skippedMeds ? `, ${skippedMeds} skipped` : ''}). Review before printing.`);
}

/* ---------------------------------------------------------------- */
/* Save as Treatment (from the prescription screen)                  */
/* Reuses the existing saveTemplate()/getTemplateForDiagnosis()      */
/* functions and the same treatmentTemplates store — no new storage. */
/* ---------------------------------------------------------------- */

let saveTreatmentQueue = [];

function wireSaveAsTreatment() {
  document.getElementById('save-as-treatment-btn').addEventListener('click', openSaveAsTreatment);
  document.getElementById('save-treatment-close').addEventListener('click', closeSaveTreatmentOverlay);
}

function openSaveAsTreatment() {
  const dx = state.currentPrescription.diagnosis;
  if (!dx.length) {
    toast('Please select at least one diagnosis before saving this treatment.');
    return;
  }
  document.getElementById('save-treatment-overlay').classList.remove('hidden');
  if (dx.length === 1) {
    saveTreatmentQueue = [dx[0]];
    processNextSaveTreatmentDiagnosis();
  } else {
    renderDiagnosisPickerStep(dx);
  }
}

function closeSaveTreatmentOverlay() {
  document.getElementById('save-treatment-overlay').classList.add('hidden');
  saveTreatmentQueue = [];
}

function renderDiagnosisPickerStep(dxList) {
  document.getElementById('save-treatment-title').textContent = 'Save Treatment For';
  const body = document.getElementById('save-treatment-body');
  body.innerHTML = `
    <div class="stp-radio-list">
      ${dxList.map((d, i) => `<label class="checkbox-row"><input type="radio" name="stp-dx-pick" value="${esc(d)}" ${i === 0 ? 'checked' : ''} /> ${esc(d)}</label>`).join('')}
      <label class="checkbox-row"><input type="radio" name="stp-dx-pick" value="__all__" /> Save for all selected diagnoses</label>
    </div>
    <div class="stp-actions">
      <button id="stp-continue" class="btn btn-primary">Continue</button>
    </div>`;
  document.getElementById('stp-continue').addEventListener('click', () => {
    const picked = body.querySelector('input[name="stp-dx-pick"]:checked').value;
    saveTreatmentQueue = picked === '__all__' ? [...dxList] : [picked];
    processNextSaveTreatmentDiagnosis();
  });
}

async function processNextSaveTreatmentDiagnosis() {
  if (!saveTreatmentQueue.length) { closeSaveTreatmentOverlay(); return; }
  const name = saveTreatmentQueue[0];
  const existing = await getTemplateForDiagnosis(name);
  if (existing) {
    renderTreatmentConflictStep(name, existing);
  } else {
    renderSaveTreatmentConfirmStep(name, null);
  }
}

function renderTreatmentConflictStep(name, existing) {
  document.getElementById('save-treatment-title').textContent = 'Treatment Already Exists';
  const body = document.getElementById('save-treatment-body');
  body.innerHTML = `
    <p>A treatment template for "<b>${esc(name)}</b>" already exists (${existing.medicines.length} medicine${existing.medicines.length === 1 ? '' : 's'}).</p>
    <p class="muted">What would you like to do?</p>
    <div class="stp-actions stp-actions-col">
      <button id="stp-update" class="btn btn-primary">Update Existing</button>
      <button id="stp-another" class="btn">Save as Another Treatment</button>
    </div>`;
  document.getElementById('stp-update').addEventListener('click', () => renderSaveTreatmentConfirmStep(name, existing.id));
  document.getElementById('stp-another').addEventListener('click', async () => {
    const suggested = `${name} - Alternative`;
    const newName = prompt('Name for this new treatment (this becomes its own selectable diagnosis label):', suggested);
    if (!newName || !newName.trim()) return;
    await saveCustomItem('diagnosis', newName.trim());
    renderSaveTreatmentConfirmStep(newName.trim(), null);
  });
}

function renderSaveTreatmentConfirmStep(name, existingId) {
  const rx = state.currentPrescription;
  document.getElementById('save-treatment-title').textContent = 'Save Treatment Template';
  const body = document.getElementById('save-treatment-body');
  body.innerHTML = `
    <div class="stp-summary">
      <div class="stp-dx-name">${esc(name)}</div>
      <div class="stp-counts">
        <div>✓ ${rx.medicines.length} medicine${rx.medicines.length === 1 ? '' : 's'}</div>
        <div>✓ ${rx.investigations.length} investigation${rx.investigations.length === 1 ? '' : 's'}</div>
        <div>✓ ${rx.advice.length} advice item${rx.advice.length === 1 ? '' : 's'}</div>
      </div>
      <p class="muted">Save this treatment for future prescriptions?</p>
    </div>
    <div class="stp-actions">
      <button id="stp-save" class="btn btn-primary">Save Treatment</button>
    </div>`;
  document.getElementById('stp-save').addEventListener('click', async () => {
    await saveTemplate({
      id: existingId,
      diagnosis: name,
      medicines: rx.medicines,
      advice: rx.advice,
      investigations: rx.investigations
    });
    await buildDiagnosisUI();
    if (!document.getElementById('view-settings').classList.contains('hidden')) {
      await renderTemplatesSettings();
    }
    toast(`Saved treatment template for "${name}".`);
    saveTreatmentQueue.shift();
    processNextSaveTreatmentDiagnosis();
  });
}

/* ---------------------------------------------------------------- */
/* Investigations                                                    */
/* ---------------------------------------------------------------- */

function wireInvestigations() {
  const input = document.getElementById('inv-input');
  const box = document.getElementById('inv-suggestions');
  attachDropdownNav(input, box, () => { if (input.value.trim()) { addInvestigation(input.value.trim()); input.value = ''; box.classList.add('hidden'); } });
  input.addEventListener('input', debounce(async () => {
    const q = input.value.trim();
    if (!q) { box.classList.add('hidden'); return; }
    const results = await searchInvestigations(q, 10);
    box.innerHTML = results.map((r) => `<div class="dropdown-item" data-nav data-name="${esc(r.name)}"><b>${esc(r.name)}</b> <span class="muted">${esc(r.category)}</span></div>`).join('')
      || `<div class="dropdown-item" data-nav data-name="${esc(q)}">Add "${esc(q)}" as custom investigation</div>`;
    highlightFirstNavItem(box);
    box.classList.remove('hidden');
    box.querySelectorAll('.dropdown-item').forEach((item) => {
      item.addEventListener('click', () => { addInvestigation(item.dataset.name); input.value = ''; box.classList.add('hidden'); input.focus(); });
    });
  }, 150));
}

async function addInvestigation(name) {
  if (state.currentPrescription.investigations.some((i) => (typeof i === 'string' ? i : i.name).toLowerCase() === name.toLowerCase())) return;
  state.currentPrescription.investigations.push(name);
  renderInvestigations();
  scheduleAutosave();
  const exactMatches = await searchInvestigations(name, 50);
  if (!exactMatches.some((i) => i.name.toLowerCase() === name.toLowerCase())) {
    await addCustomInvestigation(name);
  }
}

function renderInvestigations() {
  const list = document.getElementById('inv-list');
  const items = state.currentPrescription.investigations;
  // Every added investigation can be edited in place (click the name and type).
  list.innerHTML = items.map((it, i) => {
    const name = typeof it === 'string' ? it : it.name;
    return `<div class="chip-row" data-idx="${i}"><input type="text" class="inline-edit inv-edit" data-idx="${i}" value="${esc(name)}" title="Click to edit" /><button class="icon-btn remove-inv" data-idx="${i}" title="Remove">✕</button></div>`;
  }).join('') || '<div class="empty-hint">No investigations selected.</div>';
  list.querySelectorAll('.inv-edit').forEach((el) => {
    const idx = +el.dataset.idx;
    const setName = (v) => { if (typeof items[idx] === 'string') items[idx] = v; else items[idx].name = v; };
    el.addEventListener('input', () => { setName(el.value); scheduleAutosave(); });
    el.addEventListener('change', () => {
      const v = el.value.trim();
      if (!v) items.splice(idx, 1); else setName(v);
      renderInvestigations();
      scheduleAutosave();
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } });
  });
  list.querySelectorAll('.remove-inv').forEach((btn) => {
    btn.addEventListener('click', () => { items.splice(+btn.dataset.idx, 1); renderInvestigations(); scheduleAutosave(); });
  });
  syncInvQuickPicks();
}

/* ---------------------------------------------------------------- */
/* Medicines                                                         */
/* ---------------------------------------------------------------- */

function wireMedicines() {
  const input = document.getElementById('med-input');
  const box = document.getElementById('med-suggestions');
  attachDropdownNav(input, box);
  input.addEventListener('input', debounce(async () => {
    const q = input.value.trim();
    if (!q) { renderRecentMedicines(box); return; }
    // No arbitrary 10-result cap — show every matching brand so the doctor can
    // pick the exact product/manufacturer. 700 is a performance safety ceiling
    // only (a single broad letter can otherwise match 20,000+ records and
    // freeze the dropdown); every named generic/brand in practice returns far
    // fewer matches than this and is shown in full. The panel scrolls.
    const rawResults = await searchMedicines(q, 700);
    // Collapse only genuine exact duplicates (identical brand+strength+generic+
    // manufacturer) for a cleaner dropdown. Different strengths/manufacturers
    // always stay distinguishable, and the underlying data is never touched.
    const seenKeys = new Set();
    const results = rawResults.filter((m) => {
      const key = `${m.brandName}|${m.strength}|${m.genericName}|${m.manufacturer}`.toLowerCase();
      if (seenKeys.has(key)) return false;
      seenKeys.add(key);
      return true;
    });
    box.innerHTML = results.map((m, idx) => `
      <div class="dropdown-item med-suggestion-item" data-nav data-idx="${idx}">
        <div class="med-sugg-line1"><b>${esc(m.brandName)}</b> ${esc(m.strength || '')}${m.dosageForm ? ` · ${esc(shortDosageForm(m.dosageForm))}` : ''}</div>
        ${m.genericName ? `<div class="med-sugg-line2">${esc(m.genericName)}</div>` : ''}
        ${m.manufacturer ? `<div class="med-sugg-line3">${esc(m.manufacturer)}</div>` : ''}
      </div>`).join('') || '<div class="dropdown-item muted">No matches. Try another spelling, or add as custom below.</div>';
    highlightFirstNavItem(box);
    box.classList.remove('hidden');
    box.querySelectorAll('.dropdown-item[data-idx]').forEach((item) => {
      item.addEventListener('click', async () => {
        // Select the exact clicked record (not a re-query by brand name),
        // so same-brand entries at different strengths/manufacturers can
        // never be confused with each other.
        const med = results[+item.dataset.idx];
        await addMedicineToRx(med);
        input.value = ''; box.classList.add('hidden');
      });
    });
  }, 150));

  input.addEventListener('focus', () => { if (!input.value.trim()) renderRecentMedicines(document.getElementById('med-suggestions')); });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.med-input-wrap')) document.getElementById('med-suggestions').classList.add('hidden');
  });

  document.getElementById('med-add-custom').addEventListener('click', async () => {
    const name = input.value.trim();
    if (!name) return;
    const med = { brandName: name, genericName: '', strength: '', dosageForm: 'Tablet', route: 'Oral', mealInstruction: '', isCustom: true, favorite: false };
    await db.put('medicines', med);
    invalidateMedicineCache();
    await addMedicineToRx(med);
    input.value = '';
    toast(`"${name}" saved to My Medicines and added to this prescription.`);
  });
}

async function renderRecentMedicines(box) {
  const recents = (state.settings.recents && state.settings.recents.medicine) || [];
  if (!recents.length) { box.classList.add('hidden'); return; }
  const all = await getAllMedicinesCached();
  const items = recents.map((b) => all.find((m) => m.brandName === b)).filter(Boolean).slice(0, 6);
  if (!items.length) { box.classList.add('hidden'); return; }
  box.innerHTML = `<div class="dropdown-section-label">Recently Used</div>` + items.map((m) =>
    `<div class="dropdown-item" data-nav data-brand="${esc(m.brandName)}"><b>${esc(m.brandName)}</b> ${esc(m.strength || '')} <span class="muted">${esc(m.genericName || '')}</span></div>`
  ).join('');
  highlightFirstNavItem(box);
  box.classList.remove('hidden');
  box.querySelectorAll('.dropdown-item[data-brand]').forEach((item) => {
    item.addEventListener('click', async () => {
      const all2 = await searchMedicines(item.dataset.brand, 5);
      const med = all2.find((m) => m.brandName === item.dataset.brand) || items.find((m) => m.brandName === item.dataset.brand);
      await addMedicineToRx(med);
      document.getElementById('med-input').value = '';
      box.classList.add('hidden');
    });
  });
}

function trackRecentMedicine(brandName) {
  if (!state.settings.recents) state.settings.recents = { medicine: [] };
  const list = state.settings.recents.medicine.filter((b) => b !== brandName);
  list.unshift(brandName);
  state.settings.recents.medicine = list.slice(0, 8);
  persistSettings();
}

async function addMedicineToRx(med) {
  const ms = state.settings.medicineSettings;
  const pref = await getMedicinePreference(med);
  state.currentPrescription.medicines.push({
    brandName: med.brandName,
    genericName: med.genericName || '',
    strength: med.strength || '',
    dosageForm: med.dosageForm || 'Tablet',
    manufacturer: med.manufacturer || '',
    dose: pref ? pref.dose : ((med.commonDoses && med.commonDoses[0]) || ''),
    schedule: pref ? pref.schedule : ((med.defaultSchedule && med.defaultSchedule[0]) || '1+1+1'),
    duration: pref ? pref.duration : (ms.defaultDuration || '5 days'),
    meal: pref ? pref.meal : (med.mealInstruction || ms.defaultMeal || 'After Meal'),
    route: pref ? pref.route : (med.route || ms.defaultRoute || 'Oral'),
    instructions: ''
  });
  trackRecentMedicine(med.brandName);
  const newIdx = state.currentPrescription.medicines.length - 1;
  renderMedicines();
  scheduleAutosave();
  focusMedField(document.getElementById('med-list'), newIdx, 'schedule');
}

/** Focuses the visible control for a given med-card field (custom text box
 * if it's showing, otherwise the select/text input). Used by the Rx
 * Enter-to-advance chain. */
function focusMedField(wrap, idx, field) {
  const customEl = wrap.querySelector(`.med-${field}-custom[data-idx="${idx}"]`);
  if (customEl && !customEl.classList.contains('hidden')) { customEl.focus(); return; }
  const el = wrap.querySelector(`.med-field[data-field="${field}"][data-idx="${idx}"]:not(.med-schedule-custom):not(.med-duration-custom):not(.med-meal-custom)`);
  if (el) el.focus();
}

const medPrefSaveTimers = {};
function scheduleMedPreferenceSave(idx, meds) {
  clearTimeout(medPrefSaveTimers[idx]);
  medPrefSaveTimers[idx] = setTimeout(() => {
    const m = meds[idx];
    if (m) saveMedicinePreference(m, m);
  }, 600);
}

/**
 * Replaces the medicine identity (brand/generic/strength/form/manufacturer)
 * of an existing Rx card with a newly selected medicine, while preserving
 * dose/schedule/duration/meal/route/instructions — UNLESS the newly
 * selected medicine has its own saved preference, which then takes
 * priority (the doctor has explicitly taught the app that medicine's
 * correct defaults, so that knowledge wins over whatever happened to be
 * on the card being replaced).
 */
async function performMedicineReplace(idx, newMed) {
  const meds = state.currentPrescription.medicines;
  const existing = meds[idx];
  if (!existing) return;
  const pref = await getMedicinePreference(newMed);
  meds[idx] = {
    ...existing,
    brandName: newMed.brandName,
    genericName: newMed.genericName || '',
    strength: newMed.strength || '',
    dosageForm: newMed.dosageForm || existing.dosageForm,
    manufacturer: newMed.manufacturer || '',
    dose: pref ? pref.dose : existing.dose,
    schedule: pref ? pref.schedule : existing.schedule,
    duration: pref ? pref.duration : existing.duration,
    meal: pref ? pref.meal : existing.meal,
    route: pref ? pref.route : existing.route
    // instructions intentionally always preserved from `existing`.
  };
  renderMedicines();
  scheduleAutosave();
}

function renderMedicines() {
  const wrap = document.getElementById('med-list');
  const meds = state.currentPrescription.medicines;
  wrap.innerHTML = meds.map((m, i) => `
    <div class="med-card" data-idx="${i}" draggable="true">
      <div class="med-card-header">
        <span class="med-drag-handle" title="Drag to reorder">⋮⋮</span>
        <span class="med-form-badge" data-idx="${i}">${esc(shortDosageForm(m.dosageForm))}</span>
        <span class="med-name">${i + 1}.
          <input type="text" class="inline-edit med-name-edit" data-idx="${i}" value="${esc(m.brandName)}" size="${Math.max(4, (m.brandName || '').length + 1)}" title="Click to rename this medicine (or type to search another)" />
          <input type="text" class="inline-edit med-strength-edit" data-idx="${i}" value="${esc(m.strength || '')}" size="${Math.max(4, (m.strength || '').length + 1)}" placeholder="strength" title="Click to change the strength" />
          <div class="dropdown med-name-suggestions hidden" data-idx="${i}"></div>
        </span>
        ${m.manufacturer ? `<span class="med-manufacturer">• ${esc(m.manufacturer)}</span>` : ''}
        <div class="med-card-actions">
          <button class="icon-btn change-med-btn" data-idx="${i}" title="Change medicine">⇄</button>
          <button class="icon-btn dup-med" data-idx="${i}" title="Duplicate">⎘</button>
          <button class="icon-btn move-up" data-idx="${i}" title="Move up">↑</button>
          <button class="icon-btn move-down" data-idx="${i}" title="Move down">↓</button>
          <button class="icon-btn remove-med" data-idx="${i}" title="Remove">✕</button>
        </div>
      </div>
      ${m.genericName ? `<div class="med-generic-line muted">${esc(m.genericName)}</div>` : ''}
      <div class="med-replace-row hidden" data-idx="${i}">
        <input type="text" class="med-replace-input" data-idx="${i}" placeholder="Search replacement medicine…" />
        <div class="med-replace-suggestions dropdown hidden"></div>
      </div>
      <div class="med-card-fields">
        <label>Form
          <select class="med-field" data-idx="${i}" data-field="dosageForm">
            ${DOSAGE_FORMS.map((f) => `<option value="${f}" ${f === m.dosageForm ? 'selected' : ''}>${shortDosageForm(f)}</option>`).join('')}
          </select>
        </label>
        <label>Schedule
          <select class="med-field med-schedule-select" data-idx="${i}" data-field="schedule">
            ${SCHEDULES.map((s) => `<option value="${s}" ${(s === m.schedule || (s === 'Custom' && !SCHEDULES.includes(m.schedule))) ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </label>
        <input type="text" class="med-field med-schedule-custom ${SCHEDULES.includes(m.schedule) ? 'hidden' : ''}" data-idx="${i}" data-field="schedule" value="${SCHEDULES.includes(m.schedule) ? '' : esc(m.schedule)}" placeholder="Custom schedule" />
        <label>Duration
          <select class="med-field med-duration-select" data-idx="${i}" data-field="duration">
            ${DURATIONS.map((d) => `<option value="${d}" ${(d === m.duration || (d === 'Custom' && !DURATIONS.includes(m.duration))) ? 'selected' : ''}>${d}</option>`).join('')}
          </select>
        </label>
        <input type="text" class="med-field med-duration-custom ${DURATIONS.includes(m.duration) ? 'hidden' : ''}" data-idx="${i}" data-field="duration" value="${DURATIONS.includes(m.duration) ? '' : esc(m.duration)}" placeholder="Custom duration" />
        <label>Meal
          <select class="med-field med-meal-select" data-idx="${i}" data-field="meal">
            ${MEAL_INSTRUCTIONS.map((mi) => `<option ${(mi === m.meal || (mi === 'Custom' && !MEAL_INSTRUCTIONS.includes(m.meal))) ? 'selected' : ''}>${mi}</option>`).join('')}
          </select>
        </label>
        <input type="text" class="med-field med-meal-custom ${MEAL_INSTRUCTIONS.includes(m.meal) ? 'hidden' : ''}" data-idx="${i}" data-field="meal" value="${MEAL_INSTRUCTIONS.includes(m.meal) ? '' : esc(m.meal)}" placeholder="Custom meal instruction" />
        <label>Route
          <select class="med-field" data-idx="${i}" data-field="route">
            ${ROUTES.map((r) => `<option ${r === m.route ? 'selected' : ''}>${r}</option>`).join('')}
          </select>
        </label>
      </div>
      <input type="text" class="med-field med-instructions" data-idx="${i}" data-field="instructions" value="${esc(m.instructions)}" placeholder="Special instructions (optional)" />
      <div class="med-bangla-preview" data-idx="${i}">${rxPreviewHtml(m)}</div>
    </div>`).join('') || '<div class="empty-hint">No medicines added yet. Search above to add the first one.</div>';

  wrap.querySelectorAll('.med-field').forEach((el) => {
    const idx = +el.dataset.idx, field = el.dataset.field;
    const evt = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      if (field === 'schedule' && el.classList.contains('med-schedule-select')) {
        meds[idx].schedule = el.value;
        const customEl = wrap.querySelector(`.med-schedule-custom[data-idx="${idx}"]`);
        customEl.classList.toggle('hidden', el.value !== 'Custom');
        if (el.value === 'Custom') { customEl.value = ''; customEl.focus(); }
      } else if (field === 'duration' && el.classList.contains('med-duration-select')) {
        meds[idx].duration = el.value;
        const customEl = wrap.querySelector(`.med-duration-custom[data-idx="${idx}"]`);
        customEl.classList.toggle('hidden', el.value !== 'Custom');
        if (el.value === 'Custom') { customEl.value = ''; customEl.focus(); }
      } else if (field === 'meal' && el.classList.contains('med-meal-select')) {
        meds[idx].meal = el.value;
        const customEl = wrap.querySelector(`.med-meal-custom[data-idx="${idx}"]`);
        customEl.classList.toggle('hidden', el.value !== 'Custom');
        if (el.value === 'Custom') { customEl.value = ''; customEl.focus(); }
      } else {
        meds[idx][field] = el.value;
        if (field === 'dosageForm') {
          const badge = wrap.querySelector(`.med-form-badge[data-idx="${idx}"]`);
          if (badge) badge.textContent = shortDosageForm(el.value);
        }
      }
      refreshRxPreview(wrap, meds, idx);
      // Remember manual corrections to dose/schedule/duration/meal/route for
      // this specific medicine, so selecting it again pre-fills them.
      if (['schedule', 'duration', 'meal', 'route'].includes(field)) {
        scheduleMedPreferenceSave(idx, meds);
      }
      scheduleAutosave();
    });

    // Enter-to-advance through the core Rx chain: Schedule -> Duration
    // -> Meal -> (Enter) back to Medicine Search for the next drug.
    if (['schedule', 'duration', 'meal'].includes(field)) {
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const chain = ['schedule', 'duration', 'meal'];
        const pos = chain.indexOf(field);
        if (pos === chain.length - 1) {
          document.getElementById('med-input').focus();
        } else {
          focusMedField(wrap, idx, chain[pos + 1]);
        }
      });
    }
  });

  wrap.querySelectorAll('.remove-med').forEach((btn) => btn.addEventListener('click', () => { meds.splice(+btn.dataset.idx, 1); renderMedicines(); scheduleAutosave(); }));
  wrap.querySelectorAll('.dup-med').forEach((btn) => btn.addEventListener('click', () => { meds.splice(+btn.dataset.idx + 1, 0, { ...meds[+btn.dataset.idx] }); renderMedicines(); scheduleAutosave(); }));
  wrap.querySelectorAll('.move-up').forEach((btn) => btn.addEventListener('click', () => { const i = +btn.dataset.idx; if (i > 0) { [meds[i - 1], meds[i]] = [meds[i], meds[i - 1]]; renderMedicines(); scheduleAutosave(); } }));
  wrap.querySelectorAll('.move-down').forEach((btn) => btn.addEventListener('click', () => { const i = +btn.dataset.idx; if (i < meds.length - 1) { [meds[i + 1], meds[i]] = [meds[i], meds[i + 1]]; renderMedicines(); scheduleAutosave(); } }));

  wrap.querySelectorAll('.change-med-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = btn.dataset.idx;
      const row = wrap.querySelector(`.med-replace-row[data-idx="${idx}"]`);
      if (!row) return;
      row.classList.toggle('hidden');
      if (!row.classList.contains('hidden')) row.querySelector('.med-replace-input').focus();
    });
  });

  wrap.querySelectorAll('.med-replace-input').forEach((input) => {
    const idx = +input.dataset.idx;
    const box = wrap.querySelector(`.med-replace-row[data-idx="${idx}"] .med-replace-suggestions`);
    attachDropdownNav(input, box);
    input.addEventListener('input', debounce(async () => {
      const q = input.value.trim();
      if (!q) { box.classList.add('hidden'); return; }
      const results = await searchMedicines(q, 20);
      box.innerHTML = results.map((m, ri) => `
        <div class="dropdown-item med-suggestion-item" data-nav data-ridx="${ri}">
          <div class="med-sugg-line1"><b>${esc(m.brandName)}</b> ${esc(m.strength || '')}${m.dosageForm ? ` · ${esc(shortDosageForm(m.dosageForm))}` : ''}</div>
          ${m.genericName ? `<div class="med-sugg-line2">${esc(m.genericName)}</div>` : ''}
        </div>`).join('') || '<div class="dropdown-item muted">No matches.</div>';
      highlightFirstNavItem(box);
      box.classList.remove('hidden');
      box.querySelectorAll('.dropdown-item[data-ridx]').forEach((item) => {
        item.addEventListener('click', async () => {
          const newMed = results[+item.dataset.ridx];
          await performMedicineReplace(idx, newMed);
        });
      });
    }, 150));
  });

  wrap.querySelectorAll('.med-bangla-preview').forEach((pv) => wireRxPreview(wrap, meds, +pv.dataset.idx));
  wireMedicineIdentityEditing(wrap, meds);
  wireMedicineDragDrop(wrap, meds);
}

/* ---- Editable name / strength on a medicine card ---- */
function wireMedicineIdentityEditing(wrap, meds) {
  wrap.querySelectorAll('.med-name-edit, .med-strength-edit').forEach((el) => {
    const idx = +el.dataset.idx;
    const isName = el.classList.contains('med-name-edit');
    const box = wrap.querySelector(`.med-name-suggestions[data-idx="${idx}"]`);
    const autosize = () => { el.size = Math.max(4, el.value.length + 1); };
    // Typing just edits the text; the card is not re-rendered so the cursor stays put.
    el.addEventListener('input', async () => {
      autosize();
      meds[idx][isName ? 'brandName' : 'strength'] = el.value;
      scheduleAutosave();
      if (isName) await showMedicineSuggestions(box, el.value, idx, false);
      else box.classList.add('hidden'); // typing a custom strength: get the list out of the way
    });
    // Clicking the strength lists the other strengths / forms of this medicine.
    if (!isName) el.addEventListener('focus', () => showMedicineSuggestions(box, meds[idx].brandName, idx, true));
    el.addEventListener('blur', () => setTimeout(() => box.classList.add('hidden'), 180));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); box.classList.add('hidden'); el.blur(); } });
  });
}

async function showMedicineSuggestions(box, query, idx, sameBrandOnly) {
  const q = (query || '').trim();
  if (!q) { box.classList.add('hidden'); return; }
  let results = await searchMedicines(q, sameBrandOnly ? 60 : 12);
  if (sameBrandOnly) results = results.filter((r) => (r.brandName || '').toLowerCase() === q.toLowerCase());
  if (!results.length) { box.classList.add('hidden'); return; }
  box.innerHTML = results.map((r, ri) => `
    <div class="dropdown-item med-suggestion-item" data-ridx="${ri}">
      <div class="med-sugg-line1"><b>${esc(r.brandName)}</b> ${esc(r.strength || '')}${r.dosageForm ? ` · ${esc(shortDosageForm(r.dosageForm))}` : ''}</div>
      ${r.genericName ? `<div class="med-sugg-line2">${esc(r.genericName)}</div>` : ''}
    </div>`).join('');
  box.classList.remove('hidden');
  box.querySelectorAll('.dropdown-item').forEach((item) => {
    // mousedown (not click) so it runs before the input loses focus and the list closes
    item.addEventListener('mousedown', async (e) => {
      e.preventDefault();
      await performMedicineReplace(idx, results[+item.dataset.ridx]);
    });
  });
}

/* ---- Editable translated line (schedule / duration / meal) ---- */
const RX_EDITABLE_PARTS = [
  { field: 'schedule', text: (m) => scheduleToBangla(m.schedule) },
  { field: 'duration', text: (m) => durationToBangla(m.duration) },
  { field: 'meal', text: (m) => mealToBangla(m.meal) }
];

function rxPreviewHtml(m) {
  const parts = RX_EDITABLE_PARTS
    .map((p) => ({ field: p.field, text: p.text(m) }))
    .filter((p) => p.text)
    .map((p) => `<span class="rx-part" data-field="${p.field}" title="Click to edit">${esc(p.text)}</span>`);
  if (m.route && m.route !== 'Oral') parts.push(`<span class="rx-part-fixed">${esc(m.route)}</span>`);
  return parts.join(`<span class="rx-sep">${esc(RX_PART_SEPARATOR)}</span>`) || '<span class="muted">Click here after choosing a schedule…</span>';
}

function refreshRxPreview(wrap, meds, idx) {
  const pv = wrap.querySelector(`.med-bangla-preview[data-idx="${idx}"]`);
  if (!pv) return;
  pv.innerHTML = rxPreviewHtml(meds[idx]);
  wireRxPreview(wrap, meds, idx);
}

function wireRxPreview(wrap, meds, idx) {
  const pv = wrap.querySelector(`.med-bangla-preview[data-idx="${idx}"]`);
  if (!pv) return;
  pv.querySelectorAll('.rx-part').forEach((span) => span.addEventListener('click', () => startRxPartEdit(span, wrap, meds, idx)));
}

function startRxPartEdit(span, wrap, meds, idx) {
  const field = span.dataset.field;
  const shown = span.textContent;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'rx-part-input';
  input.value = shown;
  input.size = Math.max(4, shown.length + 1);
  span.replaceWith(input);
  input.focus();
  input.select();
  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true;
    const v = input.value.trim();
    if (save && v !== shown) {
      meds[idx][field] = v;
      syncMedControl(wrap, idx, field, v);
      scheduleMedPreferenceSave(idx, meds);
      scheduleAutosave();
    }
    refreshRxPreview(wrap, meds, idx);
  };
  input.addEventListener('input', () => { input.size = Math.max(4, input.value.length + 1); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

/** After a value is typed into the translated line, keep the dropdown + custom box above in step. */
function syncMedControl(wrap, idx, field, value) {
  const cfg = {
    schedule: { list: SCHEDULES, sel: '.med-schedule-select', custom: '.med-schedule-custom' },
    duration: { list: DURATIONS, sel: '.med-duration-select', custom: '.med-duration-custom' },
    meal: { list: MEAL_INSTRUCTIONS, sel: '.med-meal-select', custom: '.med-meal-custom' }
  }[field];
  const sel = wrap.querySelector(`${cfg.sel}[data-idx="${idx}"]`);
  const custom = wrap.querySelector(`${cfg.custom}[data-idx="${idx}"]`);
  if (!sel || !custom) return;
  if (cfg.list.includes(value) && value !== 'Custom') { sel.value = value; custom.classList.add('hidden'); custom.value = ''; }
  else { sel.value = 'Custom'; custom.classList.remove('hidden'); custom.value = value; }
}

function wireMedicineDragDrop(wrap, meds) {
  let dragIdx = null;
  wrap.querySelectorAll('.med-card').forEach((card) => {
    card.addEventListener('dragstart', () => { dragIdx = +card.dataset.idx; card.classList.add('dragging'); });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    card.addEventListener('dragover', (e) => e.preventDefault());
    card.addEventListener('drop', () => {
      const dropIdx = +card.dataset.idx;
      if (dragIdx === null || dragIdx === dropIdx) return;
      const [moved] = meds.splice(dragIdx, 1);
      meds.splice(dropIdx, 0, moved);
      renderMedicines();
      scheduleAutosave();
    });
  });
}

/* ---------------------------------------------------------------- */
/* Advice                                                             */
/* ---------------------------------------------------------------- */

/* The disease-advice list is the doctor's own working copy (edited here or in Settings -> Advice). */
function persistAdviceCatalog() {
  state.settings.adviceCatalog = JSON.parse(JSON.stringify(ADVICE_CATALOG));
  return persistSettings();
}

function findCatalogItem(gid, iid) {
  const g = ADVICE_CATALOG.find((x) => x.id === gid);
  const item = g ? g.items.find((x) => x.id === iid) : null;
  return item ? { g, item } : null;
}

async function updateCatalogAdvice(gid, iid, text) {
  const hit = findCatalogItem(gid, iid);
  if (!hit || hit.item.text === text) return;
  hit.item.text = text;
  await persistAdviceCatalog();
  renderAdviceSettings();
  toast(`Updated in “${hit.g.title}”`);
}

/** Which catalog line each advice line on this prescription came from (null = typed / template). */
function adviceSrcOf(rx) {
  if (!Array.isArray(rx.adviceSrc)) rx.adviceSrc = [];
  const a = rx.adviceSrc;               // always the same array, so splice() on it really edits the prescription
  for (let i = 0; i < a.length; i++) {
    const sr = a[i];
    // older saves used {gi, ii} positions of the built-in list
    if (sr && sr.gi !== undefined && !sr.gid) a[i] = { gid: `b${sr.gi}`, iid: `b${sr.gi}_${sr.ii}` };
  }
  while (a.length < rx.advice.length) a.push(null);
  a.length = rx.advice.length;
  return a;
}

function closeAdviceDiseaseMenu() {
  const menu = document.getElementById('advice-disease-menu');
  const btn = document.getElementById('advice-disease-btn');
  if (menu) menu.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function renderAdviceDiseaseMenu() {
  const menu = document.getElementById('advice-disease-menu');
  if (!menu) return;
  menu.innerHTML = ADVICE_CATALOG.map((g) => `<button type="button" class="adv-disease" data-gid="${esc(g.id)}"><span class="adv-disease-name">${esc(g.title)}</span><span class="adv-disease-mark" data-gid="${esc(g.id)}"></span></button>`).join('')
    || '<div class="empty-hint">No diseases yet — add them in Settings → Advice by Disease.</div>';
  menu.querySelectorAll('.adv-disease').forEach((el) => el.addEventListener('click', () => {
    addDiseaseAdvice(el.dataset.gid);
    closeAdviceDiseaseMenu(); // one click: advice arrives, list closes
  }));
  syncAdviceMenuChecks();
}

function wireAdvice() {
  const input = document.getElementById('advice-input');
  const box = document.getElementById('advice-suggestions');
  const btn = document.getElementById('advice-disease-btn');
  const menu = document.getElementById('advice-disease-menu');
  attachDropdownNav(input, box, () => { if (input.value.trim()) { addAdvice(input.value.trim()); input.value = ''; box.classList.add('hidden'); } });

  // Typing searches DISEASE NAMES only. Clicking one puts all of its advice on the prescription.
  // (If nothing matches, Enter still adds what you typed as your own advice line.)
  input.addEventListener('input', debounce(() => {
    const q = input.value.trim().toLowerCase();
    if (!q) { box.classList.add('hidden'); return; }
    closeAdviceDiseaseMenu();
    const hits = ADVICE_CATALOG
      .filter((g) => g.title.toLowerCase().includes(q))
      .sort((a, b) => (b.title.toLowerCase().startsWith(q) ? 1 : 0) - (a.title.toLowerCase().startsWith(q) ? 1 : 0));
    box.innerHTML = hits.map((g) => `<div class="dropdown-item" data-nav data-gid="${esc(g.id)}">${esc(g.title)}<span class="muted">${g.items.length} advice</span></div>`).join('');
    highlightFirstNavItem(box);
    box.classList.toggle('hidden', !hits.length);
    box.querySelectorAll('.dropdown-item').forEach((item) => {
      item.addEventListener('click', () => {
        addDiseaseAdvice(item.dataset.gid);
        input.value = ''; box.classList.add('hidden');
      });
    });
  }, 120));

  renderAdviceDiseaseMenu();
  btn.addEventListener('click', () => {
    const open = menu.classList.toggle('hidden') === false;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) box.classList.add('hidden');
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.advice-input-wrap')) { closeAdviceDiseaseMenu(); box.classList.add('hidden'); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAdviceDiseaseMenu();
  });
}

function addDiseaseAdvice(gid) {
  const g = ADVICE_CATALOG.find((x) => x.id === gid);
  if (!g) return;
  const rx = state.currentPrescription;
  const src = adviceSrcOf(rx);
  g.items.forEach((it) => {
    if (src.some((s) => s && s.iid === it.id) || rx.advice.includes(it.text)) return;
    rx.advice.push(it.text);
    src.push({ gid: g.id, iid: it.id });
  });
  renderAdvice();
  scheduleAutosave();
}

/** Marks each disease whose advice is already fully on the prescription. */
function syncAdviceMenuChecks() {
  const rx = state.currentPrescription;
  const src = rx ? adviceSrcOf(rx) : [];
  document.querySelectorAll('#advice-disease-menu .adv-disease').forEach((el) => {
    const g = ADVICE_CATALOG.find((x) => x.id === el.dataset.gid);
    if (!g) return;
    const done = g.items.length > 0 && g.items.every((it) => src.some((s) => s && s.iid === it.id));
    el.classList.toggle('done', done);
    el.querySelector('.adv-disease-mark').textContent = done ? '✓' : `+${g.items.length}`;
  });
}

async function addAdvice(text, origin = null) {
  const rx = state.currentPrescription;
  if (rx.advice.includes(text)) return;
  const src = adviceSrcOf(rx);
  rx.advice.push(text);
  src.push(origin);
  renderAdvice();
  scheduleAutosave();
  if (origin) return; // already part of the disease list
  const matches = await searchAdvice(text, 500);
  if (!matches.some((a) => a.text.toLowerCase() === text.toLowerCase())) {
    await addCustomAdvice(text);
  }
}

/** Keeps each disease's advice together (in the order the diseases were added); other lines go last. In place. */
function normalizeAdviceOrder(rx) {
  const src = adviceSrcOf(rx);
  const known = (sr) => (sr && ADVICE_CATALOG.some((g) => g.id === sr.gid) ? sr.gid : null);
  const order = [];
  const buckets = new Map();
  const other = [];
  rx.advice.forEach((_, i) => {
    const gid = known(src[i]);
    if (gid) { if (!buckets.has(gid)) { buckets.set(gid, []); order.push(gid); } buckets.get(gid).push(i); }
    else other.push(i);
  });
  const idx = [...order.flatMap((g) => buckets.get(g)), ...other];
  if (idx.every((v, k) => v === k)) return;
  const texts = idx.map((i) => rx.advice[i]);
  const srcs = idx.map((i) => src[i]);
  rx.advice.splice(0, rx.advice.length, ...texts);
  rx.adviceSrc.splice(0, rx.adviceSrc.length, ...srcs);
}

function renderAdvice() {
  const list = document.getElementById('advice-list');
  const rx = state.currentPrescription;
  normalizeAdviceOrder(rx);
  const items = rx.advice;
  const src = adviceSrcOf(rx);
  const gidOf = (i) => (src[i] && ADVICE_CATALOG.some((g) => g.id === src[i].gid) ? src[i].gid : null);
  const hasDisease = items.some((_, i) => gidOf(i));

  // Each disease is a block: its name above, its advice lines below. (Names are for this screen only; they are not printed.)
  // Every line is editable in place; if it came from a disease, the change is saved into that disease.
  let html = '';
  let open = false;
  let cur;
  items.forEach((a, i) => {
    const gid = gidOf(i);
    if (!open || gid !== cur) {
      if (open) html += '</div>';
      cur = gid;
      open = true;
      const title = gid ? ADVICE_CATALOG.find((g) => g.id === gid).title : 'Other advice';
      html += `<div class="adv-block">${(gid || hasDisease) ? `<div class="adv-block-title"><span>${esc(title)}</span>${gid ? `<button class="icon-btn remove-adv-group" data-gid="${esc(gid)}" title="Remove this disease\'s advice">✕</button>` : ''}</div>` : ''}`;
    }
    html += `<div class="chip-row advice-row" data-idx="${i}"><textarea class="inline-edit advice-edit" data-idx="${i}" rows="1" title="Click to edit">${esc(a)}</textarea><button class="icon-btn remove-advice" data-idx="${i}" title="Remove">✕</button></div>`;
  });
  if (open) html += '</div>';
  list.innerHTML = html || '<div class="empty-hint">No advice added.</div>';

  list.querySelectorAll('.advice-edit').forEach((ta) => {
    const idx = +ta.dataset.idx;
    autoGrowTextarea(ta);
    ta.addEventListener('input', () => { autoGrowTextarea(ta); items[idx] = ta.value; scheduleAutosave(); });
    ta.addEventListener('change', async () => {
      const v = ta.value.trim();
      if (!v) { items.splice(idx, 1); src.splice(idx, 1); }
      else {
        items[idx] = v;
        if (src[idx]) await updateCatalogAdvice(src[idx].gid, src[idx].iid, v);
      }
      renderAdvice();
      scheduleAutosave();
    });
  });
  list.querySelectorAll('.remove-advice').forEach((btn) => btn.addEventListener('click', () => {
    const idx = +btn.dataset.idx;
    items.splice(idx, 1); src.splice(idx, 1);
    renderAdvice(); scheduleAutosave();
  }));
  list.querySelectorAll('.remove-adv-group').forEach((btn) => btn.addEventListener('click', () => {
    for (let i = items.length - 1; i >= 0; i--) {
      if (src[i] && src[i].gid === btn.dataset.gid) { items.splice(i, 1); src.splice(i, 1); }
    }
    renderAdvice(); scheduleAutosave();
  }));
  syncAdviceMenuChecks();
}

/* ---------------------------------------------------------------- */
/* Settings -> Advice by Disease                                      */
/* ---------------------------------------------------------------- */

let advSettingsOpenId = null; // only one disease is open at a time

function wireAdviceSettings() {
  document.getElementById('adv-new-btn').addEventListener('click', async () => {
    const titleEl = document.getElementById('adv-new-title');
    const linesEl = document.getElementById('adv-new-lines');
    const title = titleEl.value.trim();
    if (!title) { toast('Type the disease name first.'); titleEl.focus(); return; }
    const lines = linesEl.value.split('\n').map((l) => l.trim().replace(/^[*•\-]\s*/, '')).filter(Boolean);
    const g = { id: newAdviceId(), title, items: lines.map((text) => ({ id: newAdviceId(), text })) };
    ADVICE_CATALOG.push(g);
    await persistAdviceCatalog();
    titleEl.value = ''; linesEl.value = '';
    advSettingsOpenId = g.id;
    renderAdviceSettings();
    renderAdviceDiseaseMenu();
    toast(`“${title}” added.`);
    const row = document.querySelector(`.adv-s-group[data-gid="${g.id}"]`);
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

function renderAdviceSettings() {
  const list = document.getElementById('adv-settings-list');
  if (!list) return;
  if (!ADVICE_CATALOG.length) { list.innerHTML = '<div class="empty-hint">No diseases yet. Add your first one above.</div>'; return; }
  list.innerHTML = ADVICE_CATALOG.map((g) => {
    const open = g.id === advSettingsOpenId;
    return `
    <div class="adv-s-group ${open ? 'open' : ''}" data-gid="${esc(g.id)}">
      <button type="button" class="adv-s-head" data-gid="${esc(g.id)}" aria-expanded="${open}">
        <span class="adv-s-title">${esc(g.title)}</span>
        <span class="adv-s-count">${g.items.length} advice</span>
        <span class="adv-caret">${open ? '▾' : '▸'}</span>
      </button>
      ${open ? `
      <div class="adv-s-body">
        <label class="adv-s-label">Disease name</label>
        <input type="text" class="adv-s-title-input" value="${esc(g.title)}" />
        <label class="adv-s-label">Advice lines</label>
        ${g.items.map((it) => `<div class="adv-s-row"><textarea class="adv-s-line" data-iid="${esc(it.id)}" rows="1">${esc(it.text)}</textarea><button type="button" class="icon-btn adv-s-del" data-iid="${esc(it.id)}" title="Delete this advice">✕</button></div>`).join('') || '<div class="empty-hint">No advice lines yet.</div>'}
        <div class="adv-s-addrow">
          <textarea class="adv-s-newline" rows="1" placeholder="Add another advice line…"></textarea>
          <button type="button" class="btn btn-small adv-s-add">+ Add advice</button>
        </div>
        <div class="adv-s-footer"><button type="button" class="btn btn-small btn-danger adv-s-delete-group">Delete this disease</button></div>
      </div>` : ''}
    </div>`;
  }).join('');

  list.querySelectorAll('.adv-s-head').forEach((head) => head.addEventListener('click', () => {
    // opening one closes the previous one; clicking the open one closes it
    advSettingsOpenId = advSettingsOpenId === head.dataset.gid ? null : head.dataset.gid;
    renderAdviceSettings();
    const open = list.querySelector('.adv-s-group.open');
    if (open) open.scrollIntoView({ block: 'nearest' });
  }));

  const openGroup = ADVICE_CATALOG.find((x) => x.id === advSettingsOpenId);
  const body = list.querySelector('.adv-s-group.open .adv-s-body');
  if (!openGroup || !body) return;
  body.querySelectorAll('textarea').forEach((ta) => {
    autoGrowTextarea(ta);
    ta.addEventListener('input', () => autoGrowTextarea(ta));
  });
  body.querySelector('.adv-s-title-input').addEventListener('change', async (e) => {
    const v = e.target.value.trim();
    if (!v) { e.target.value = openGroup.title; return; }
    openGroup.title = v;
    await persistAdviceCatalog();
    renderAdviceSettings(); renderAdviceDiseaseMenu();
  });
  body.querySelectorAll('.adv-s-line').forEach((ta) => ta.addEventListener('change', async () => {
    const item = openGroup.items.find((x) => x.id === ta.dataset.iid);
    if (!item) return;
    const v = ta.value.trim();
    if (!v) openGroup.items = openGroup.items.filter((x) => x.id !== item.id); else item.text = v;
    await persistAdviceCatalog();
    renderAdviceSettings(); renderAdviceDiseaseMenu();
  }));
  body.querySelectorAll('.adv-s-del').forEach((btn) => btn.addEventListener('click', async () => {
    openGroup.items = openGroup.items.filter((x) => x.id !== btn.dataset.iid);
    await persistAdviceCatalog();
    renderAdviceSettings(); renderAdviceDiseaseMenu();
  }));
  const addLine = async () => {
    const ta = body.querySelector('.adv-s-newline');
    const v = ta.value.trim();
    if (!v) { ta.focus(); return; }
    openGroup.items.push({ id: newAdviceId(), text: v });
    await persistAdviceCatalog();
    renderAdviceSettings(); renderAdviceDiseaseMenu();
    const again = document.querySelector('.adv-s-group.open .adv-s-newline');
    if (again) again.focus();
  };
  body.querySelector('.adv-s-add').addEventListener('click', addLine);
  body.querySelector('.adv-s-newline').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addLine(); } });
  body.querySelector('.adv-s-delete-group').addEventListener('click', async () => {
    if (!confirm(`Delete “${openGroup.title}” and its ${openGroup.items.length} advice line(s)? Prescriptions you already wrote are not changed.`)) return;
    ADVICE_CATALOG.splice(ADVICE_CATALOG.indexOf(openGroup), 1);
    advSettingsOpenId = null;
    await persistAdviceCatalog();
    renderAdviceSettings(); renderAdviceDiseaseMenu();
  });
}

/* ---------------------------------------------------------------- */
/* Follow up                                                          */
/* ---------------------------------------------------------------- */

function wireFollowUp() {
  const num = document.getElementById('fu-number');
  const unit = document.getElementById('fu-unit');
  num.addEventListener('input', () => { state.currentPrescription.followUp.number = num.value.trim(); scheduleAutosave(); });
  unit.addEventListener('change', () => { state.currentPrescription.followUp.unit = unit.value; scheduleAutosave(); });
}

function renderFollowUp() {
  const fu = state.currentPrescription.followUp || (state.currentPrescription.followUp = { number: '', unit: 'দিন' });
  document.getElementById('fu-number').value = fu.number || '';
  document.getElementById('fu-unit').value = fu.unit || 'দিন';
}

/* ---------------------------------------------------------------- */
/* Investigations: common quick picks                                 */
/* ---------------------------------------------------------------- */

// Quick investigations, grouped by type. Every test appears exactly once.
const QUICK_INV_GROUPS = [
  { title: 'Routine', items: ['CBC with ESR', 'Urine RE', 'Serum Creatinine', 'S. Electrolytes', 'Serum Uric Acid', 'Serum Calcium', 'Vitamin D3'] },
  { title: 'Diabetic', items: ['RBS', 'FBS', '2HAB', 'HbA1c'] },
  { title: 'Thyroid', items: ['TSH', 'FT4'] },
  { title: 'Liver function', items: ['SGPT', 'SGOT', 'Serum Bilirubin', 'HBsAg'] },
  { title: 'Dengue & fever', items: ['Dengue NS1', 'Dengue IgG/IgM', 'Widal Test', 'ICT for Malaria'] },
  { title: 'Lipid & cardiac', items: ['Lipid Profile', 'ECG', 'Echocardiography'] },
  { title: 'Inflammatory', items: ['CRP', 'ASO Titre', 'RA Factor'] },
  { title: 'Imaging', items: ['Chest X-ray P/A View', 'USG of Whole Abdomen', 'USG of KUB'] }
];

function invName(it) { return typeof it === 'string' ? it : it.name; }

/**
 * The groups to show. All built-in tests are offered. A test the doctor typed and has used in
 * QUICK_CUSTOM_MIN_USES or more saved prescriptions is added under "My frequent". The list never
 * exceeds QUICK_INV_MAX; past that, the least-used test is dropped to make room.
 */
function getQuickInv() {
  const usage = (state.usage && state.usage.inv) || new Map();
  const cand = [];
  QUICK_INV_GROUPS.forEach((g) => g.items.forEach((name) => {
    const key = normInvKey(name);
    cand.push({ name, key, count: (usage.get(key) || {}).count || 0, order: cand.length, custom: false });
  }));
  const known = new Set(cand.map((c) => c.key));
  usage.forEach((e, key) => {
    if (known.has(key) || e.count < QUICK_CUSTOM_MIN_USES) return;
    const best = [...e.variants.entries()].sort((a, b) => b[1] - a[1])[0][0];
    cand.push({ name: best, key, count: e.count, order: Infinity, custom: true });
  });
  const kept = [...cand].sort((a, b) => b.count - a.count || a.order - b.order || a.name.localeCompare(b.name)).slice(0, QUICK_INV_MAX);
  const keptKeys = new Set(kept.map((c) => c.key));
  const groups = QUICK_INV_GROUPS
    .map((g) => ({ title: g.title, items: g.items.filter((n) => keptKeys.has(normInvKey(n))) }))
    .filter((g) => g.items.length);
  const mine = kept.filter((c) => c.custom).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).map((c) => c.name);
  if (mine.length) groups.push({ title: 'My frequent', items: mine });
  return groups;
}

function buildInvQuickPicks() {
  const wrap = document.getElementById('inv-quick');
  wrap.innerHTML = getQuickInv().map((g) => `<div class="qp-group"><span class="qp-group-title">${esc(g.title)}</span>${g.items.map((n) => `<label class="qp-item"><input type="checkbox" data-iqp="${esc(n)}" /> ${esc(n)}</label>`).join('')}</div>`).join('');
  wrap.querySelectorAll('[data-iqp]').forEach((cb) => cb.addEventListener('change', () => {
    const rx = state.currentPrescription;
    const key = normInvKey(cb.dataset.iqp);
    if (cb.checked) {
      if (!rx.investigations.some((i) => normInvKey(canonicalInv(invName(i))) === key)) rx.investigations.push(cb.dataset.iqp);
    } else {
      rx.investigations = rx.investigations.filter((i) => normInvKey(canonicalInv(invName(i))) !== key);
    }
    renderInvestigations();
    scheduleAutosave();
  }));
}

function syncInvQuickPicks() {
  const have = new Set((state.currentPrescription.investigations || []).map((i) => normInvKey(canonicalInv(invName(i)))));
  document.querySelectorAll('#inv-quick [data-iqp]').forEach((cb) => { cb.checked = have.has(normInvKey(cb.dataset.iqp)); });
}

/* ---------------------------------------------------------------- */
/* Render all (used when loading a prescription)                     */
/* ---------------------------------------------------------------- */

function renderAll() {
  fillPatientForm(state.currentPrescription.patient);
  renderSelectedPatientPill();
  renderCC();
  renderOE();
  renderInvestigations();
  renderMedicines();
  renderAdvice();
  renderFollowUp();
  phSectionsOpen = computePhSectionsOpen(state.currentPrescription.previousHistory);
  renderPreviousHistory();
  renderDiagnosis();
}

/* ---------------------------------------------------------------- */
/* History views                                                     */
/* ---------------------------------------------------------------- */

function wireHistoryView() {
  document.getElementById('history-search').addEventListener('input', debounce(() => renderHistoryList(state.historyPatientFilter), 200));
  document.getElementById('history-filter-toggle').addEventListener('click', () => {
    if (state.historyPatientFilter) {
      navigateTo('/history');
    } else if (state.currentPatient && state.currentPatient.id) {
      navigateTo(`/history/patient/${encodeURIComponent(state.currentPatient.id)}`);
    }
  });

  const datePresetEl = document.getElementById('history-date-preset');
  const fromWrap = document.getElementById('history-from-wrap');
  const toWrap = document.getElementById('history-to-wrap');
  const toggleCustomDateInputs = () => {
    const isCustom = datePresetEl.value === 'custom';
    fromWrap.classList.toggle('hidden', !isCustom);
    toWrap.classList.toggle('hidden', !isCustom);
  };
  datePresetEl.addEventListener('change', () => {
    toggleCustomDateInputs();
    renderHistoryList(state.historyPatientFilter);
  });
  document.getElementById('history-date-from').addEventListener('change', () => renderHistoryList(state.historyPatientFilter));
  document.getElementById('history-date-to').addEventListener('change', () => renderHistoryList(state.historyPatientFilter));

  document.getElementById('history-patient-select').addEventListener('change', (e) => {
    const pid = e.target.value;
    if (pid) navigateTo(`/history/patient/${encodeURIComponent(pid)}`);
    else navigateTo('/history');
  });

  document.getElementById('history-sex-filter').addEventListener('change', () => renderHistoryList(state.historyPatientFilter));
  document.getElementById('history-diagnosis-filter').addEventListener('change', () => renderHistoryList(state.historyPatientFilter));
  document.getElementById('history-sort').addEventListener('change', () => renderHistoryList(state.historyPatientFilter));

  document.getElementById('history-clear-filters').addEventListener('click', async () => {
    document.getElementById('history-search').value = '';
    datePresetEl.value = 'all';
    document.getElementById('history-date-from').value = '';
    document.getElementById('history-date-to').value = '';
    toggleCustomDateInputs();
    document.getElementById('history-sex-filter').value = '';
    document.getElementById('history-diagnosis-filter').value = '';
    document.getElementById('history-sort').value = 'newest';
    if (state.historyPatientFilter) {
      await navigateTo('/history');
    } else {
      await renderHistoryList(null);
    }
  });
}

function populateHistoryFilterOptions(allPrescriptions, allPatients, activePatientId) {
  // Populate Patient selector
  const patSel = document.getElementById('history-patient-select');
  if (patSel) {
    const patMap = new Map();
    allPatients.forEach((p) => { if (p && p.id) patMap.set(p.id, p.name || p.id); });
    allPrescriptions.forEach((rx) => {
      if (rx.patientId && !patMap.has(rx.patientId)) {
        patMap.set(rx.patientId, (rx.patient && rx.patient.name) || rx.patientId);
      }
    });
    const sortedPats = [...patMap.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    patSel.innerHTML = '<option value="">All Patients</option>' + sortedPats.map(([id, name]) =>
      `<option value="${esc(id)}">${esc(name)} (${esc(id)})</option>`
    ).join('');
    patSel.value = activePatientId || '';
  }

  // Populate Diagnosis selector
  const dxSel = document.getElementById('history-diagnosis-filter');
  if (dxSel) {
    const prevDx = dxSel.value;
    const dxSet = new Set();
    allPrescriptions.forEach((rx) => {
      (rx.diagnosis || []).forEach((d) => { if (d && d.trim()) dxSet.add(d.trim()); });
    });
    const sortedDx = [...dxSet].sort((a, b) => a.localeCompare(b));
    dxSel.innerHTML = '<option value="">All Diagnoses</option>' + sortedDx.map((d) =>
      `<option value="${esc(d)}">${esc(d)}</option>`
    ).join('');
    if (prevDx && dxSet.has(prevDx)) dxSel.value = prevDx;
  }
}

function matchesHistoryDateFilter(createdAt, preset, fromVal, toVal) {
  if (!preset || preset === 'all') return true;
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return false;

  const startOfDay = (x) => { const c = new Date(x); c.setHours(0, 0, 0, 0); return c; };
  const todayStart = startOfDay(new Date());
  const rxDay = startOfDay(d);

  if (preset === 'today') return rxDay.getTime() === todayStart.getTime();
  if (preset === 'yesterday') return rxDay.getTime() === todayStart.getTime() - 86400000;
  if (preset === '7d') return rxDay.getTime() >= todayStart.getTime() - 6 * 86400000;
  if (preset === '30d') return rxDay.getTime() >= todayStart.getTime() - 29 * 86400000;
  if (preset === 'month') {
    const now = new Date();
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }
  if (preset === 'custom') {
    if (fromVal) {
      const fromDate = startOfDay(new Date(fromVal + 'T00:00:00'));
      if (rxDay < fromDate) return false;
    }
    if (toVal) {
      const toDate = startOfDay(new Date(toVal + 'T00:00:00'));
      if (rxDay > toDate) return false;
    }
  }
  return true;
}

async function renderHistoryList(filterPatientId) {
  const [all, allPatients] = await Promise.all([
    db.getAll('prescriptions'),
    db.getAll('patients')
  ]);
  populateHistoryFilterOptions(all, allPatients, filterPatientId);

  const q = document.getElementById('history-search').value.trim().toLowerCase();
  const datePreset = document.getElementById('history-date-preset').value;
  const dateFrom = document.getElementById('history-date-from').value;
  const dateTo = document.getElementById('history-date-to').value;
  const sexFilter = document.getElementById('history-sex-filter').value;
  const dxFilter = document.getElementById('history-diagnosis-filter').value;
  const sortOrder = document.getElementById('history-sort').value;

  let filtered = all;
  if (filterPatientId) filtered = filtered.filter((rx) => rx.patientId === filterPatientId);
  if (datePreset !== 'all') {
    filtered = filtered.filter((rx) => matchesHistoryDateFilter(rx.createdAt, datePreset, dateFrom, dateTo));
  }
  if (sexFilter) {
    filtered = filtered.filter((rx) => ((rx.patient && rx.patient.sex) || '') === sexFilter);
  }
  if (dxFilter) {
    filtered = filtered.filter((rx) => Array.isArray(rx.diagnosis) && rx.diagnosis.includes(dxFilter));
  }
  if (q) {
    filtered = filtered.filter((rx) => {
      const p = rx.patient || {};
      const dxText = (rx.diagnosis || []).join(' ').toLowerCase();
      const ccText = (rx.cc || []).map((c) => c.symptom || '').join(' ').toLowerCase();
      const medText = (rx.medicines || []).map((m) => `${m.brandName || ''} ${m.genericName || ''}`).join(' ').toLowerCase();
      return (
        (p.name || '').toLowerCase().includes(q) ||
        (rx.id || '').toLowerCase().includes(q) ||
        (rx.patientId || '').toLowerCase().includes(q) ||
        (p.phone || '').toLowerCase().includes(q) ||
        dxText.includes(q) ||
        ccText.includes(q) ||
        medText.includes(q)
      );
    });
  }

  if (sortOrder === 'oldest') {
    filtered.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  } else if (sortOrder === 'name') {
    filtered.sort((a, b) => ((a.patient?.name || '').localeCompare(b.patient?.name || '')) || (new Date(b.createdAt) - new Date(a.createdAt)));
  } else {
    filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  const hasActiveFilter = !!(filterPatientId || q || datePreset !== 'all' || sexFilter || dxFilter || sortOrder !== 'newest');
  const clearBtn = document.getElementById('history-clear-filters');
  if (clearBtn) clearBtn.classList.toggle('hidden', !hasActiveFilter);

  document.getElementById('history-title').textContent = filterPatientId ? `Patient history (${filterPatientId})` : 'Prescription history';
  document.getElementById('history-total-count').textContent = hasActiveFilter
    ? `Showing ${filtered.length} of ${all.length}`
    : `Total Prescriptions: ${all.length}`;

  const filterToggle = document.getElementById('history-filter-toggle');
  if (filterToggle) {
    if (filterPatientId) {
      filterToggle.textContent = 'Show All Prescriptions';
      filterToggle.classList.remove('hidden');
    } else if (state.currentPatient && state.currentPatient.id) {
      filterToggle.textContent = `Filter: ${state.currentPatient.name || state.currentPatient.id}`;
      filterToggle.classList.remove('hidden');
    } else {
      filterToggle.classList.add('hidden');
    }
  }

  const tbody = document.getElementById('history-rows');

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-hint">No prescriptions match the selected filters.</td></tr>`;
    return;
  }

  const renderRow = (rx, sl) => {
    const p = rx.patient || {};
    const dxList = (rx.diagnosis || []).join(', ');
    const medCount = Array.isArray(rx.medicines) ? rx.medicines.length : 0;
    const summaryParts = [];
    if (dxList) summaryParts.push(dxList);
    if (medCount) summaryParts.push(`${medCount} med${medCount === 1 ? '' : 's'}`);
    const summary = summaryParts.join(' · ') || '—';
    const metaSub = [p.age ? `${p.age} ${p.ageUnit || 'y'}` : '', p.sex || '', p.phone || ''].filter(Boolean).join(' · ');
    return `
      <tr>
        <td>${sl}</td>
        <td><strong>${esc(p.name || '—')}</strong>${metaSub ? `<div class="muted" style="font-size:11.5px;">${esc(metaSub)}</div>` : ''}</td>
        <td><code>${esc(rx.patientId || '')}</code></td>
        <td><code>${esc(rx.id)}</code></td>
        <td style="max-width:240px;">${esc(summary)}</td>
        <td class="history-actions">
          <button class="link-btn" data-action="open" data-id="${esc(rx.id)}">Open</button>
          <button class="link-btn" data-action="duplicate" data-id="${esc(rx.id)}">Duplicate</button>
          <button class="link-btn" data-action="print" data-id="${esc(rx.id)}">Print</button>
          <button class="link-btn" data-action="share" data-id="${esc(rx.id)}">Share</button>
          <button class="link-btn danger" data-action="delete" data-id="${esc(rx.id)}">Delete</button>
        </td>
      </tr>`;
  };

  if (sortOrder === 'name') {
    tbody.innerHTML = filtered.map((rx, idx) => renderRow(rx, idx + 1)).join('');
  } else {
    // Group by local calendar date, preserving newest/oldest order.
    const groups = [];
    let currentKey = null;
    filtered.forEach((rx) => {
      const d = new Date(rx.createdAt);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (key !== currentKey) {
        currentKey = key;
        groups.push({ date: d, rows: [] });
      }
      groups[groups.length - 1].rows.push(rx);
    });

    let sl = 0;
    tbody.innerHTML = groups.map((g) => {
      const heading = `<tr class="history-date-heading"><td colspan="6">${esc(formatHistoryDateGroupLabel(g.date))} (${g.rows.length})</td></tr>`;
      const rows = g.rows.map((rx) => { sl += 1; return renderRow(rx, sl); }).join('');
      return heading + rows;
    }).join('');
  }

  tbody.querySelectorAll('button[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => handleHistoryAction(btn.dataset.action, btn.dataset.id));
  });
}

function formatHistoryDateGroupLabel(date) {
  const startOfDay = (d) => { const c = new Date(d); c.setHours(0, 0, 0, 0); return c.getTime(); };
  const today = startOfDay(new Date());
  const yesterday = today - 86400000;
  const base = formatDate(date);
  const day = startOfDay(date);
  if (day === today) return `${base} — Today`;
  if (day === yesterday) return `${base} — Yesterday`;
  return base;
}

async function handleHistoryAction(action, id) {
  const rx = await db.get('prescriptions', id);
  if (!rx) return;
  if (action === 'open') {
    await openPrescriptionById(id);
    await navigateTo(`/rx/${encodeURIComponent(rx.id)}`);
  } else if (action === 'duplicate') {
    const patient = await db.get('patients', rx.patientId);
    const newRx = ensureBackwardCompat(JSON.parse(JSON.stringify(rx)));
    newRx.id = await generatePrescriptionId();
    newRx.createdAt = new Date().toISOString();
    newRx.updatedAt = newRx.createdAt;
    state.currentPrescription = newRx;
    state.currentPatient = patient;
    state.savedOnce = false;
    await saveCurrentPrescription(false);
    renderAll();
    document.getElementById('topbar-rx-id').textContent = `Rx: ${newRx.id}`;
    document.getElementById('topbar-patient-id').textContent = `Patient: ${patient ? patient.id : ''}`;
    toast('Duplicated as a new prescription for follow-up.');
    await navigateTo(`/rx/${encodeURIComponent(newRx.id)}`);
  } else if (action === 'print') {
    const patient = await db.get('patients', rx.patientId);
    showPrintPreviewModal(rx, patient);
  } else if (action === 'share') {
    const patient = await db.get('patients', rx.patientId);
    await sharePrescription(rx, patient);
  } else if (action === 'delete') {
    if (confirm(`Delete prescription ${id}? This cannot be undone.`)) {
      await db.delete('prescriptions', id);
      renderHistoryList(state.historyPatientFilter);
    }
  }
}

/* ---------------------------------------------------------------- */
/* Print preview                                                     */
/* ---------------------------------------------------------------- */

const printPreviewZoom = { mode: 'fit', scale: 1 };

function computeFitZoomScale() {
  const scroll = document.getElementById('print-preview-body');
  const stage = document.getElementById('print-preview-stage');
  const page = stage ? stage.querySelector('.print-page') : null;
  if (!scroll || !page) return 1;
  const pageW = page.offsetWidth || 794;
  const pageH = page.offsetHeight || 1051;
  const availW = Math.max(240, scroll.clientWidth - 44);
  const availH = Math.max(240, scroll.clientHeight - 56);
  const fit = Math.min(availW / pageW, availH / pageH, 1.0);
  return Math.max(0.35, Math.round(fit * 100) / 100);
}

function applyPrintPreviewZoom() {
  const stage = document.getElementById('print-preview-stage');
  const box = document.getElementById('print-preview-scale-box');
  const page = stage ? stage.querySelector('.print-page') : null;
  if (!stage || !box || !page) return;

  if (printPreviewZoom.mode === 'fit') {
    printPreviewZoom.scale = computeFitZoomScale();
  }
  const scale = printPreviewZoom.scale;
  const pageW = page.offsetWidth || 794;
  const pageH = page.offsetHeight || 1051;
  stage.style.width = `${pageW}px`;
  stage.style.transform = `scale(${scale})`;
  box.style.width = `${Math.round(pageW * scale)}px`;
  box.style.height = `${Math.round(pageH * scale)}px`;

  const label = document.getElementById('print-zoom-label');
  if (label) label.textContent = `${Math.round(scale * 100)}%`;
  const fitBtn = document.getElementById('print-zoom-fit');
  const fullBtn = document.getElementById('print-zoom-100');
  if (fitBtn) fitBtn.classList.toggle('active', printPreviewZoom.mode === 'fit');
  if (fullBtn) fullBtn.classList.toggle('active', printPreviewZoom.mode === 'manual' && Math.abs(scale - 1) < 0.01);
}

function showPrintPreviewModal(rx, patient) {
  const html = renderPrintPrescription(rx, patient, state.settings);
  const stage = document.getElementById('print-preview-stage');
  stage.innerHTML = html;
  document.getElementById('print-root').innerHTML = html;

  const metaEl = document.getElementById('print-preview-meta');
  if (metaEl) {
    const pName = (rx.patient && rx.patient.name) ? rx.patient.name.trim() : '';
    metaEl.textContent = [pName, rx.id].filter(Boolean).join(' · ');
  }

  const overlay = document.getElementById('print-preview-overlay');
  overlay.classList.remove('hidden');
  printPreviewZoom.mode = 'fit';
  requestAnimationFrame(() => applyPrintPreviewZoom());
}

function wirePrintPreview() {
  const overlay = document.getElementById('print-preview-overlay');
  document.getElementById('print-preview-close').addEventListener('click', () => overlay.classList.add('hidden'));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.classList.add('hidden'); });
  document.getElementById('print-preview-print').addEventListener('click', () => window.print());

  document.getElementById('print-zoom-fit').addEventListener('click', () => {
    printPreviewZoom.mode = 'fit';
    applyPrintPreviewZoom();
  });
  document.getElementById('print-zoom-100').addEventListener('click', () => {
    printPreviewZoom.mode = 'manual';
    printPreviewZoom.scale = 1;
    applyPrintPreviewZoom();
  });
  document.getElementById('print-zoom-in').addEventListener('click', () => {
    printPreviewZoom.mode = 'manual';
    printPreviewZoom.scale = Math.min(1.75, Math.round((printPreviewZoom.scale + 0.1) * 100) / 100);
    applyPrintPreviewZoom();
  });
  document.getElementById('print-zoom-out').addEventListener('click', () => {
    printPreviewZoom.mode = 'manual';
    printPreviewZoom.scale = Math.max(0.4, Math.round((printPreviewZoom.scale - 0.1) * 100) / 100);
    applyPrintPreviewZoom();
  });
  window.addEventListener('resize', () => {
    if (!overlay.classList.contains('hidden') && printPreviewZoom.mode === 'fit') {
      applyPrintPreviewZoom();
    }
  });
}

async function openPrintPreview() {
  syncPatientFormIntoState();
  const rx = state.currentPrescription;
  if (!rx.patient.name.trim()) { toast('Enter a patient name before printing.'); return; }
  if (!rx.medicines.length && !rx.investigations.length && !rx.advice.length) {
    if (!confirm('No medicines, investigations, or advice added yet. Print anyway?')) return;
  }
  const saved = await saveCurrentPrescription(false);
  if (!saved) return;
  showPrintPreviewModal(rx, state.currentPatient);
}

/* ---------------------------------------------------------------- */
/* Sharing                                                            */
/* ---------------------------------------------------------------- */

async function sharePrescription(rx, patient) {
  if (!rx || !rx.id) {
    toast('Save the prescription first before sharing.');
    return;
  }

  const overlay = document.getElementById('share-overlay');
  const titleEl = document.getElementById('share-modal-title');
  const qrBox = document.getElementById('share-qr-box');
  const urlInput = document.getElementById('share-url-input');
  const copyBtn = document.getElementById('share-copy-url');
  const openLink = document.getElementById('share-open-link');
  const dlQrBtn = document.getElementById('share-download-qr');

  titleEl.textContent = `Share Prescription — ${rx.id}`;
  qrBox.innerHTML = '<span class="muted">Generating QR code…</span>';
  urlInput.value = 'Generating public link…';
  copyBtn.textContent = 'Copy URL';
  openLink.href = '#';
  overlay.classList.remove('hidden');

  const baseText = buildShareText(rx, patient);
  document.getElementById('share-text-preview').value = baseText;
  document.getElementById('share-close').onclick = () => overlay.classList.add('hidden');
  overlay.onclick = (e) => { if (e.target === overlay) overlay.classList.add('hidden'); };

  try {
    const res = await fetch(`/api/db/prescriptions/${encodeURIComponent(rx.id)}/share`, {
      method: 'POST',
      credentials: 'same-origin'
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not generate share link.');

    const shareUrl = data.shareUrl || `${window.location.origin}${data.sharePath}`;
    qrBox.innerHTML = data.qrSvg || '';
    urlInput.value = shareUrl;
    openLink.href = shareUrl;

    const fullShareText = `${baseText}\n\nView Prescription: ${shareUrl}`;
    document.getElementById('share-text-preview').value = fullShareText;

    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(shareUrl);
      } catch {
        urlInput.select();
        document.execCommand('copy');
      }
      copyBtn.textContent = '✓ Copied!';
      toast('Public prescription URL copied.');
      setTimeout(() => { copyBtn.textContent = 'Copy URL'; }, 2000);
    };

    dlQrBtn.onclick = () => {
      if (!data.qrSvg) return;
      const blob = new Blob([data.qrSvg], { type: 'image/svg+xml' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${rx.id}-qr.svg`;
      a.click();
      URL.revokeObjectURL(a.href);
    };

    document.getElementById('share-whatsapp').onclick = () => {
      window.open('https://wa.me/?text=' + encodeURIComponent(fullShareText), '_blank');
    };
    document.getElementById('share-email').onclick = () => {
      const subject = `Prescription - ${(rx.patient && rx.patient.name) || ''} - ${rx.id}`;
      window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(fullShareText)}`;
    };
  } catch (err) {
    qrBox.innerHTML = `<span class="muted">${esc(err.message)}</span>`;
    urlInput.value = '';
    toast(err.message);
  }
}

async function shareCurrentGeneric() {
  syncPatientFormIntoState();
  const rx = state.currentPrescription;
  if (!rx.patient.name.trim()) { toast('Enter a patient name first.'); return; }
  await saveCurrentPrescription(false);
  await sharePrescription(rx, state.currentPatient);
}

function openShareFallback(text, rx) {
  const overlay = document.getElementById('share-overlay');
  document.getElementById('share-text-preview').value = text;
  document.getElementById('share-close').onclick = () => overlay.classList.add('hidden');
  overlay.classList.remove('hidden');
}

/* ---------------------------------------------------------------- */
/* Settings                                                           */
/* ---------------------------------------------------------------- */

function setSettingsDrawerOpen(isOpen) {
  const view = document.getElementById('view-settings');
  const toggleBtn = document.getElementById('settings-drawer-toggle');
  if (!view) return;
  view.classList.toggle('settings-drawer-open', Boolean(isOpen));
  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
}

function wireSettingsView() {
  // Left-hand menu: clicking a heading opens its pane on the right and
  // closes the previously open one. On mobile (<=900px) it slides in as a drawer.
  wireAdviceSettings();
  const toggleBtn = document.getElementById('settings-drawer-toggle');
  const closeBtn = document.getElementById('settings-drawer-close');
  const backdrop = document.getElementById('settings-drawer-backdrop');
  if (toggleBtn) toggleBtn.addEventListener('click', () => {
    const view = document.getElementById('view-settings');
    setSettingsDrawerOpen(!(view && view.classList.contains('settings-drawer-open')));
  });
  if (closeBtn) closeBtn.addEventListener('click', () => setSettingsDrawerOpen(false));
  if (backdrop) backdrop.addEventListener('click', () => setSettingsDrawerOpen(false));

  document.querySelectorAll('.settings-nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      setSettingsDrawerOpen(false);
      const route = PANE_TO_ROUTE[btn.dataset.pane] || '/settings/doctor';
      navigateTo(route);
    });
  });
  showSettingsPane('doctor');

  buildDoctorProfileFieldsUI();
  buildBodyTypographyFieldsUI();
  wireFooterEditors();

  document.getElementById('settings-save').addEventListener('click', saveSettingsFromForm);

  document.getElementById('settings-logo-upload').addEventListener('change', (e) => handleImageUpload(e, 'logo'));
  document.getElementById('settings-signature-upload').addEventListener('change', (e) => handleImageUpload(e, 'signature'));
  document.getElementById('settings-logo-clear').addEventListener('click', () => clearDoctorImage('logo'));
  document.getElementById('settings-signature-clear').addEventListener('click', () => clearDoctorImage('signature'));
  document.getElementById('settings-show-logo').addEventListener('change', async (e) => {
    state.settings.doctorProfile.showLogo = e.target.checked;
    await persistSettings();
  });
  document.getElementById('settings-show-signature').addEventListener('change', async (e) => {
    state.settings.doctorProfile.showSignature = e.target.checked;
    await persistSettings();
  });

  document.getElementById('settings-watermark-upload').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { state.settings.watermark.image = reader.result; loadSettingsIntoForm(); };
    reader.readAsDataURL(file);
  });
  document.getElementById('settings-watermark-clear').addEventListener('click', () => {
    state.settings.watermark.image = '';
    document.getElementById('settings-watermark-upload').value = '';
    loadSettingsIntoForm();
  });
  document.getElementById('settings-watermark-opacity').addEventListener('input', (e) => {
    document.getElementById('settings-watermark-opacity-val').textContent = e.target.value;
  });

  document.getElementById('export-backup-btn').addEventListener('click', exportBackup);
  document.getElementById('import-backup-input').addEventListener('change', (e) => importBackup(e.target.files[0]));
  document.getElementById('export-patients-btn').addEventListener('click', () => exportStoreAsJSON('patients'));
  document.getElementById('export-prescriptions-btn').addEventListener('click', () => exportStoreAsJSON('prescriptions'));
  document.getElementById('clear-all-btn').addEventListener('click', clearAllData);

  document.getElementById('import-medicine-input').addEventListener('change', (e) => handleMedicineImport(e.target.files[0]));
  document.getElementById('import-investigation-input').addEventListener('change', (e) => handleInvestigationImport(e.target.files[0]));
}

function showSettingsPane(name) {
  setTimeout(autoGrowAllTextareas, 0);
  if (name === 'advice') renderAdviceSettings();
  document.querySelectorAll('.settings-pane').forEach((pane) => {
    pane.classList.toggle('hidden', pane.id !== `settings-body-${name}`);
  });
  document.querySelectorAll('.settings-nav-item').forEach((btn) => {
    const active = btn.dataset.pane === name;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    if (active) {
      const toggleBtn = document.getElementById('settings-drawer-toggle');
      if (toggleBtn) toggleBtn.textContent = `☰ ${btn.textContent.trim()}`;
    }
  });
  setSettingsDrawerOpen(false);
}

function buildBodyTypographyFieldsUI() {
  const wrap = document.getElementById('body-typography-fields');
  wrap.innerHTML = PRINT_BODY_FIELDS.map(({ key, label }) => `
    <div class="dp-field-row">
      <span class="dp-field-label">${esc(label)}</span>
      <div class="dp-field-controls">
        <select class="pt-font" data-field="${key}" title="Print font">
          ${PRINT_FONT_OPTIONS.map((f) => `<option value="${esc(f.value)}">${esc(f.label)}</option>`).join('')}
        </select>
        <select class="pt-size" data-field="${key}" title="Print size">
          ${PRINT_SIZE_OPTIONS.map((sz) => `<option value="${sz}">${sz || 'Default'}</option>`).join('')}
        </select>
        <input type="color" class="pt-color" data-field="${key}" title="Print colour" />
      </div>
    </div>`).join('');
}

function autoGrowTextarea(el) {
  if (!el) return;
  el.style.height = 'auto';
  if (el.scrollHeight) el.style.height = (el.scrollHeight + 2) + 'px';
}
function autoGrowAllTextareas() {
  document.querySelectorAll('#view-settings textarea.dp-textarea').forEach(autoGrowTextarea);
}

function buildDoctorProfileFieldsUI() {
  const wrap = document.getElementById('doctor-profile-fields');
  // Every field is a multi-line box: pressing Enter starts a new line, and the
  // printed header shows exactly those line breaks.
  wrap.innerHTML = PRINT_TYPOGRAPHY_FIELDS.map(({ key, label, inputId, placeholder }) => `
    <div class="dp-field-row">
      <span class="dp-field-label">${esc(label)}</span>
      <div class="dp-field-controls">
        <textarea id="${inputId}" class="dp-textarea" rows="1" placeholder="${esc(placeholder || '')}"></textarea>
        <select class="pt-font" data-field="${key}" title="Print font">
          ${PRINT_FONT_OPTIONS.map((f) => `<option value="${esc(f.value)}">${esc(f.label)}</option>`).join('')}
        </select>
        <select class="pt-size" data-field="${key}" title="Print size">
          ${PRINT_SIZE_OPTIONS.map((sz) => `<option value="${sz}">${sz || 'Default'}</option>`).join('')}
        </select>
        <input type="color" class="pt-color" data-field="${key}" title="Print colour" />
      </div>
    </div>`).join('');
  wrap.querySelectorAll('textarea.dp-textarea').forEach((ta) => ta.addEventListener('input', () => autoGrowTextarea(ta)));
}

/* ---- Footer boxes (left / right), each with its own font, size and colour ---- */
const FOOTER_SIDE_LABEL = { left: 'Left Footer', right: 'Right Footer' };

function renderFooterRows(side, lines) {
  const wrap = document.getElementById(`footer-${side}-rows`);
  const rows = (lines || []).map((l) => ({ ...newFooterLine(), ...l }));
  while (rows.length < 2) rows.push(newFooterLine());
  wrap.innerHTML = rows.map((l, i) => `
    <div class="dp-field-row footer-row">
      <span class="dp-field-label">${FOOTER_SIDE_LABEL[side]} ${i + 1}</span>
      <div class="dp-field-controls">
        <textarea class="footer-text dp-textarea" rows="1" placeholder="Type footer text (Enter = new line)">${esc(l.text)}</textarea>
        <select class="footer-font" title="Print font">
          ${PRINT_FONT_OPTIONS.map((f) => `<option value="${esc(f.value)}" ${f.value === l.font ? 'selected' : ''}>${esc(f.label)}</option>`).join('')}
        </select>
        <select class="footer-size" title="Print size">
          ${PRINT_SIZE_OPTIONS.map((sz) => `<option value="${sz}" ${sz === l.size ? 'selected' : ''}>${sz || 'Default'}</option>`).join('')}
        </select>
        <input type="color" class="footer-color" title="Print colour" value="${esc(l.color || '#444444')}" />
        <button type="button" class="btn btn-small footer-remove" data-idx="${i}" title="Remove this box">✕</button>
      </div>
    </div>`).join('');
  wrap.querySelectorAll('textarea.footer-text').forEach((ta) => {
    ta.addEventListener('input', () => autoGrowTextarea(ta));
    autoGrowTextarea(ta);
  });
  wrap.querySelectorAll('.footer-remove').forEach((btn) => btn.addEventListener('click', () => {
    const current = readFooterRows(side);
    current.splice(Number(btn.dataset.idx), 1);
    renderFooterRows(side, current);
  }));
}

function readFooterRows(side) {
  return [...document.querySelectorAll(`#footer-${side}-rows .footer-row`)].map((row) => ({
    text: row.querySelector('.footer-text').value,
    font: row.querySelector('.footer-font').value,
    size: row.querySelector('.footer-size').value,
    color: row.querySelector('.footer-color').value
  }));
}

function wireFooterEditors() {
  ['left', 'right'].forEach((side) => {
    document.getElementById(`footer-${side}-add`).addEventListener('click', () => {
      const current = readFooterRows(side);
      while (current.length < 2) current.push(newFooterLine());
      current.push(newFooterLine());
      renderFooterRows(side, current);
      const boxes = document.querySelectorAll(`#footer-${side}-rows .footer-text`);
      if (boxes.length) boxes[boxes.length - 1].focus();
    });
  });
}

function loadSettingsIntoForm() {
  const dp = state.settings.doctorProfile;
  document.getElementById('settings-doctor-name').value = dp.name || '';
  document.getElementById('settings-doctor-quals').value = dp.qualifications || '';
  document.getElementById('settings-doctor-spec').value = dp.specialization || '';
  document.getElementById('settings-doctor-reg').value = dp.regNumber || '';
  document.getElementById('settings-clinic-name').value = dp.clinicName || '';
  document.getElementById('settings-clinic-address').value = dp.clinicAddress || '';
  document.getElementById('settings-phone').value = dp.phone || '';
  document.getElementById('settings-email').value = dp.email || '';
  document.getElementById('settings-website').value = dp.website || '';

  const ps = state.settings.prescriptionSettings;
  document.getElementById('settings-show-patient-id').checked = ps.showPatientId !== false;
  document.getElementById('settings-show-rx-id').checked = ps.showPrescriptionId !== false;
  document.getElementById('settings-show-time').checked = ps.showTime !== false;

  document.getElementById('settings-logo-preview').src = dp.logo || '';
  document.getElementById('settings-logo-preview').classList.toggle('hidden', !dp.logo);
  document.getElementById('settings-logo-clear').classList.toggle('hidden', !dp.logo);
  document.getElementById('settings-show-logo').checked = dp.showLogo !== false;
  document.getElementById('settings-signature-preview').src = dp.signature || '';
  document.getElementById('settings-signature-preview').classList.toggle('hidden', !dp.signature);
  document.getElementById('settings-signature-clear').classList.toggle('hidden', !dp.signature);
  document.getElementById('settings-show-signature').checked = dp.showSignature !== false;

  const wm = state.settings.watermark || DEFAULT_SETTINGS.watermark;
  document.getElementById('settings-watermark-enabled').checked = !!wm.enabled;
  document.getElementById('settings-watermark-opacity').value = wm.opacity;
  document.getElementById('settings-watermark-opacity-val').textContent = wm.opacity;
  document.getElementById('settings-watermark-position').value = wm.position;
  document.getElementById('settings-watermark-size').value = wm.size;
  document.getElementById('settings-watermark-preview').src = wm.image || '';
  document.getElementById('settings-watermark-preview').classList.toggle('hidden', !wm.image);

  migrateFooterSettings(state.settings);
  renderFooterRows('left', state.settings.footer.left);
  renderFooterRows('right', state.settings.footer.right);

  const typo = state.settings.printTypography || DEFAULT_SETTINGS.printTypography;
  [...PRINT_TYPOGRAPHY_FIELDS, ...PRINT_BODY_FIELDS].forEach(({ key }) => {
    const t = typo[key] || {};
    const fontEl = document.querySelector(`.pt-font[data-field="${key}"]`);
    const sizeEl = document.querySelector(`.pt-size[data-field="${key}"]`);
    const colorEl = document.querySelector(`.pt-color[data-field="${key}"]`);
    if (fontEl) fontEl.value = t.font || '';
    if (sizeEl) sizeEl.value = t.size || '';
    if (colorEl) colorEl.value = t.color || '#000000';
  });
  autoGrowAllTextareas();
}

function syncDoctorImagePreview(kind) {
  const dataUrl = state.settings.doctorProfile[kind] || '';
  const preview = document.getElementById(`settings-${kind}-preview`);
  const clearBtn = document.getElementById(`settings-${kind}-clear`);
  if (preview) {
    preview.src = dataUrl;
    preview.classList.toggle('hidden', !dataUrl);
  }
  if (clearBtn) {
    clearBtn.classList.toggle('hidden', !dataUrl);
  }
}

function handleImageUpload(e, kind) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    state.settings.doctorProfile[kind] = reader.result;
    if (kind === 'signature') {
      state.settings.doctorProfile.showSignature = true;
      document.getElementById('settings-show-signature').checked = true;
    } else if (kind === 'logo') {
      state.settings.doctorProfile.showLogo = true;
      document.getElementById('settings-show-logo').checked = true;
    }
    syncDoctorImagePreview(kind);
    await persistSettings();
    toast(`${kind === 'signature' ? 'Doctor signature' : 'Clinic logo'} uploaded and saved.`);
  };
  reader.readAsDataURL(file);
}

async function clearDoctorImage(kind) {
  state.settings.doctorProfile[kind] = '';
  const input = document.getElementById(`settings-${kind}-upload`);
  if (input) input.value = '';
  syncDoctorImagePreview(kind);
  await persistSettings();
  toast(`${kind === 'signature' ? 'Doctor signature' : 'Clinic logo'} removed.`);
}

async function saveSettingsFromForm() {
  state.settings.doctorProfile = {
    name: document.getElementById('settings-doctor-name').value,
    qualifications: document.getElementById('settings-doctor-quals').value,
    specialization: document.getElementById('settings-doctor-spec').value,
    regNumber: document.getElementById('settings-doctor-reg').value,
    clinicName: document.getElementById('settings-clinic-name').value,
    clinicAddress: document.getElementById('settings-clinic-address').value,
    phone: document.getElementById('settings-phone').value,
    email: document.getElementById('settings-email').value,
    website: document.getElementById('settings-website').value,
    logo: state.settings.doctorProfile.logo || '',
    signature: state.settings.doctorProfile.signature || '',
    showLogo: document.getElementById('settings-show-logo').checked,
    showSignature: document.getElementById('settings-show-signature').checked
  };
  state.settings.prescriptionSettings = {
    ...state.settings.prescriptionSettings,
    showPatientId: document.getElementById('settings-show-patient-id').checked,
    showPrescriptionId: document.getElementById('settings-show-rx-id').checked,
    showTime: document.getElementById('settings-show-time').checked
  };
  state.settings.watermark = {
    enabled: document.getElementById('settings-watermark-enabled').checked,
    image: state.settings.watermark.image || '',
    opacity: Number(document.getElementById('settings-watermark-opacity').value),
    position: document.getElementById('settings-watermark-position').value,
    size: document.getElementById('settings-watermark-size').value
  };
  state.settings.footer = {
    migrated: true,
    left: readFooterRows('left'),
    right: readFooterRows('right')
  };
  const printTypography = {};
  [...PRINT_TYPOGRAPHY_FIELDS, ...PRINT_BODY_FIELDS].forEach(({ key }) => {
    const fontEl = document.querySelector(`.pt-font[data-field="${key}"]`);
    const sizeEl = document.querySelector(`.pt-size[data-field="${key}"]`);
    const colorEl = document.querySelector(`.pt-color[data-field="${key}"]`);
    printTypography[key] = {
      font: fontEl ? fontEl.value : '',
      size: sizeEl ? sizeEl.value : '',
      color: colorEl ? colorEl.value : (DEFAULT_SETTINGS.printTypography[key] || {}).color
    };
  });
  state.settings.printTypography = printTypography;
  await persistSettings();
  renderDoctorNameInTopbar();
  toast('Settings saved.');
}

async function persistSettings() {
  await db.put('settings', { key: 'app', value: state.settings });
}

async function renderMyItemsSettings() {
  const wrap = document.getElementById('my-items-list');
  wrap.innerHTML = '<div class="empty-hint">Loading…</div>';

  const [myItemsRaw, allInvestigations, allAdvice, allMedicines] = await Promise.all([
    getAllCustomItemsRaw(), db.getAll('investigations'), db.getAll('adviceTemplates'), db.getAll('medicines')
  ]);

  const catLabels = { diagnosis: 'Diagnosis', diseaseHistoryOption: 'Disease History', familyHistoryOption: 'Family History', allergyOption: 'Allergy History' };
  const sections = [];

  const byCat = {};
  myItemsRaw.forEach((it) => { (byCat[it.category] = byCat[it.category] || []).push(it); });
  Object.entries(byCat).forEach(([cat, items]) => {
    sections.push({
      title: `My ${catLabels[cat] || cat}`,
      rows: items.map((it) => ({ id: it.id, text: it.text, del: async () => { await deleteCustomItem(it.id); await buildDiagnosisUI(); await buildPreviousHistoryUI(); } }))
    });
  });

  const customInv = allInvestigations.filter((i) => i.category === 'My Investigations');
  if (customInv.length) {
    sections.push({ title: 'My Investigations', rows: customInv.map((i) => ({ id: i.id, text: i.name, del: async () => { await db.delete('investigations', i.id); invalidateInvestigationCache(); } })) });
  }

  const customAdvice = allAdvice.filter((a) => !LEGACY_DEMO_ADVICE.includes(a.text));
  if (customAdvice.length) {
    sections.push({ title: 'My Advice', rows: customAdvice.map((a) => ({ id: a.id, text: a.text, del: async () => { await db.delete('adviceTemplates', a.id); invalidateAdviceCache(); } })) });
  }

  const customMeds = allMedicines.filter((m) => m.isCustom);
  if (customMeds.length) {
    sections.push({ title: 'My Medicines', rows: customMeds.map((m) => ({ id: m.id, text: `${m.brandName} ${m.strength || ''}`.trim(), del: async () => { await db.delete('medicines', m.id); invalidateMedicineCache(); } })) });
  }

  if (!sections.length) {
    wrap.innerHTML = '<div class="empty-hint">Nothing custom yet — items you type that aren\'t in the built-in lists will show up here.</div>';
    return;
  }

  wrap.innerHTML = sections.map((s, si) => `
    <div class="my-items-section">
      <div class="my-items-section-title">${esc(s.title)}</div>
      ${s.rows.map((r, ri) => `<div class="chip-row"><span>${esc(r.text)}</span><button class="icon-btn my-item-del" data-si="${si}" data-ri="${ri}">✕</button></div>`).join('')}
    </div>`).join('');

  wrap.querySelectorAll('.my-item-del').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const row = sections[+btn.dataset.si].rows[+btn.dataset.ri];
      await row.del();
      renderMyItemsSettings();
      toast('Removed.');
    });
  });
}

/* ---------------------------------------------------------------- */
/* Diagnosis & Treatment Templates (settings list + editor overlay)  */
/* ---------------------------------------------------------------- */

const templateEditor = { id: null, diagnosis: '', medicines: [], advice: [], investigations: [] };

async function renderTemplatesSettings() {
  invalidateTemplateCache();
  const templates = await getAllTemplatesCached();
  const tbody = document.getElementById('templates-rows');
  tbody.innerHTML = templates.map((t) => `
    <tr>
      <td>${esc(t.diagnosis)}</td>
      <td>${t.medicines.length}</td>
      <td>${t.advice.length}</td>
      <td>${t.investigations.length}</td>
      <td class="history-actions">
        <button class="link-btn" data-action="edit" data-id="${t.id}">Edit</button>
        <button class="link-btn" data-action="duplicate" data-id="${t.id}">Duplicate</button>
        <button class="link-btn danger" data-action="delete" data-id="${t.id}">Delete</button>
      </td>
    </tr>`).join('') || `<tr><td colspan="5" class="empty-hint">No treatment templates yet.</td></tr>`;

  tbody.querySelectorAll('button[data-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.id);
      const action = btn.dataset.action;
      if (action === 'edit') {
        const tpl = templates.find((t) => t.id === id);
        if (tpl) openTemplateEditor(tpl);
      } else if (action === 'duplicate') {
        await duplicateTemplateById(id);
        renderTemplatesSettings();
      } else if (action === 'delete') {
        if (confirm('Delete this treatment template? This will not affect any past prescription that already used it.')) {
          await deleteTemplateById(id);
          renderTemplatesSettings();
          await buildDiagnosisUI();
        }
      }
    });
  });
}

function openTemplateEditor(existing) {
  templateEditor.id = existing ? existing.id : null;
  templateEditor.diagnosis = existing ? existing.diagnosis : '';
  templateEditor.medicines = existing ? JSON.parse(JSON.stringify(existing.medicines)) : [];
  templateEditor.advice = existing ? [...existing.advice] : [];
  templateEditor.investigations = existing ? [...existing.investigations] : [];

  document.getElementById('template-editor-title').textContent = existing ? 'Edit Treatment Template' : 'New Treatment Template';
  document.getElementById('tpl-diagnosis-input').value = templateEditor.diagnosis;
  renderTplMedicines();
  renderTplAdvice();
  renderTplInvestigations();
  document.getElementById('template-editor-overlay').classList.remove('hidden');
  document.getElementById('tpl-diagnosis-input').focus();
}

function closeTemplateEditor() {
  document.getElementById('template-editor-overlay').classList.add('hidden');
}

function wireTemplateEditor() {
  document.getElementById('new-template-btn').addEventListener('click', () => openTemplateEditor(null));
  document.getElementById('template-editor-close').addEventListener('click', closeTemplateEditor);

  document.getElementById('template-editor-save').addEventListener('click', async () => {
    const diagnosis = document.getElementById('tpl-diagnosis-input').value.trim();
    if (!diagnosis) { toast('Enter a diagnosis name for this template.'); return; }
    await saveTemplate({
      id: templateEditor.id,
      diagnosis,
      medicines: templateEditor.medicines,
      advice: templateEditor.advice,
      investigations: templateEditor.investigations
    });
    closeTemplateEditor();
    await renderTemplatesSettings();
    await buildDiagnosisUI();
    toast(`Treatment template for "${diagnosis}" saved.`);
  });

  // Diagnosis autocomplete (reuses the same built-in + custom diagnosis lists)
  const dxInput = document.getElementById('tpl-diagnosis-input');
  const dxBox = document.getElementById('tpl-diagnosis-suggestions');
  attachDropdownNav(dxInput, dxBox);
  dxInput.addEventListener('input', debounce(async () => {
    const q = dxInput.value.trim().toLowerCase();
    if (!q) { dxBox.classList.add('hidden'); return; }
    const custom = await getCustomItems('diagnosis');
    const all = [...Object.values(DIAGNOSIS_CATEGORIES).flat(), ...custom];
    const matches = [...new Set(all)].filter((d) => d.toLowerCase().includes(q)).slice(0, 8);
    dxBox.innerHTML = matches.map((d) => `<div class="dropdown-item" data-nav data-val="${esc(d)}">${esc(d)}</div>`).join('');
    highlightFirstNavItem(dxBox);
    dxBox.classList.toggle('hidden', matches.length === 0);
    dxBox.querySelectorAll('.dropdown-item').forEach((item) => {
      item.addEventListener('click', () => { dxInput.value = item.dataset.val; dxBox.classList.add('hidden'); });
    });
  }, 150));

  // Medicine mini-search (same medicine database, scoped to the template)
  const medInput = document.getElementById('tpl-med-input');
  const medBox = document.getElementById('tpl-med-suggestions');
  attachDropdownNav(medInput, medBox);
  medInput.addEventListener('input', debounce(async () => {
    const q = medInput.value.trim();
    if (!q) { medBox.classList.add('hidden'); return; }
    const results = await searchMedicines(q, 10);
    medBox.innerHTML = results.map((m) =>
      `<div class="dropdown-item" data-nav data-brand="${esc(m.brandName)}"><b>${esc(m.brandName)}</b> ${esc(m.strength || '')} <span class="muted">${esc(m.genericName || '')}</span></div>`
    ).join('') || '<div class="dropdown-item muted">No matches. Add as custom below.</div>';
    highlightFirstNavItem(medBox);
    medBox.classList.remove('hidden');
    medBox.querySelectorAll('.dropdown-item[data-brand]').forEach((item) => {
      item.addEventListener('click', async () => {
        const all = await searchMedicines(item.dataset.brand, 5);
        const med = all.find((m) => m.brandName === item.dataset.brand) || all[0];
        addTplMedicine(med);
        medInput.value = ''; medBox.classList.add('hidden');
      });
    });
  }, 150));
  document.getElementById('tpl-med-add-custom').addEventListener('click', () => {
    const name = medInput.value.trim();
    if (!name) return;
    addTplMedicine({ brandName: name, genericName: '', strength: '', dosageForm: 'Tablet', route: 'Oral', mealInstruction: '' });
    medInput.value = '';
  });

  // Advice mini-search (same advice catalog; free-typed entries persist exactly like the main Rx advice box)
  const adviceInput = document.getElementById('tpl-advice-input');
  const adviceBox = document.getElementById('tpl-advice-suggestions');
  attachDropdownNav(adviceInput, adviceBox, () => { if (adviceInput.value.trim()) { addTplAdvice(adviceInput.value.trim()); adviceInput.value = ''; adviceBox.classList.add('hidden'); } });
  adviceInput.addEventListener('input', debounce(async () => {
    const results = await searchAdvice(adviceInput.value, 8);
    adviceBox.innerHTML = results.map((a) => `<div class="dropdown-item" data-nav data-text="${esc(a.text)}">${esc(a.text)}</div>`).join('');
    highlightFirstNavItem(adviceBox);
    adviceBox.classList.toggle('hidden', results.length === 0);
    adviceBox.querySelectorAll('.dropdown-item').forEach((item) => {
      item.addEventListener('click', () => { addTplAdvice(item.dataset.text); adviceInput.value = ''; adviceBox.classList.add('hidden'); });
    });
  }, 150));

  // Investigation mini-search
  const invInput = document.getElementById('tpl-inv-input');
  const invBox = document.getElementById('tpl-inv-suggestions');
  attachDropdownNav(invInput, invBox, () => { if (invInput.value.trim()) { addTplInvestigation(invInput.value.trim()); invInput.value = ''; invBox.classList.add('hidden'); } });
  invInput.addEventListener('input', debounce(async () => {
    const q = invInput.value.trim();
    if (!q) { invBox.classList.add('hidden'); return; }
    const results = await searchInvestigations(q, 10);
    invBox.innerHTML = results.map((r) => `<div class="dropdown-item" data-nav data-name="${esc(r.name)}"><b>${esc(r.name)}</b> <span class="muted">${esc(r.category)}</span></div>`).join('')
      || `<div class="dropdown-item" data-nav data-name="${esc(q)}">Add "${esc(q)}" as custom investigation</div>`;
    highlightFirstNavItem(invBox);
    invBox.classList.remove('hidden');
    invBox.querySelectorAll('.dropdown-item').forEach((item) => {
      item.addEventListener('click', () => { addTplInvestigation(item.dataset.name); invInput.value = ''; invBox.classList.add('hidden'); });
    });
  }, 150));
}

function addTplMedicine(med) {
  templateEditor.medicines.push({
    brandName: med.brandName,
    genericName: med.genericName || '',
    strength: med.strength || '',
    dosageForm: med.dosageForm || 'Tablet',
    dose: (med.commonDoses && med.commonDoses[0]) || '',
    schedule: (med.defaultSchedule && med.defaultSchedule[0]) || '1+1+1',
    duration: '5 days',
    meal: med.mealInstruction || 'After Meal',
    route: med.route || 'Oral',
    instructions: ''
  });
  renderTplMedicines();
}

function renderTplMedicines() {
  const wrap = document.getElementById('tpl-med-list');
  const meds = templateEditor.medicines;
  wrap.innerHTML = meds.map((m, i) => `
    <div class="med-card" data-idx="${i}">
      <div class="med-card-header">
        <span class="med-form-badge" data-idx="${i}">${esc(m.dosageForm || '')}</span>
        <span class="med-name">${i + 1}. ${esc(m.brandName)} ${esc(m.strength || '')}</span>
        <div class="med-card-actions">
          <button class="icon-btn remove-tpl-med" data-idx="${i}" title="Remove">✕</button>
        </div>
      </div>
      ${m.genericName ? `<div class="med-generic-line muted">${esc(m.genericName)}</div>` : ''}
      <div class="med-card-fields">
        <label>Form
          <select class="tpl-med-field" data-idx="${i}" data-field="dosageForm">
            ${DOSAGE_FORMS.map((f) => `<option ${f === m.dosageForm ? 'selected' : ''}>${f}</option>`).join('')}
          </select>
        </label>
        <label>Schedule
          <select class="tpl-med-field tpl-schedule-select" data-idx="${i}" data-field="schedule">
            ${SCHEDULES.map((s) => `<option value="${s}" ${s === m.schedule ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </label>
        <input type="text" class="tpl-med-field tpl-schedule-custom ${SCHEDULES.includes(m.schedule) ? 'hidden' : ''}" data-idx="${i}" data-field="schedule" value="${SCHEDULES.includes(m.schedule) ? '' : esc(m.schedule)}" placeholder="Custom schedule" />
        <label>Duration
          <select class="tpl-med-field tpl-duration-select" data-idx="${i}" data-field="duration">
            ${DURATIONS.map((d) => `<option value="${d}" ${d === m.duration ? 'selected' : ''}>${d}</option>`).join('')}
          </select>
        </label>
        <input type="text" class="tpl-med-field tpl-duration-custom ${DURATIONS.includes(m.duration) ? 'hidden' : ''}" data-idx="${i}" data-field="duration" value="${DURATIONS.includes(m.duration) ? '' : esc(m.duration)}" placeholder="Custom duration" />
        <label>Meal
          <select class="tpl-med-field tpl-meal-select" data-idx="${i}" data-field="meal">
            ${MEAL_INSTRUCTIONS.map((mi) => `<option ${mi === m.meal ? 'selected' : ''}>${mi}</option>`).join('')}
          </select>
        </label>
        <input type="text" class="tpl-med-field tpl-meal-custom ${MEAL_INSTRUCTIONS.includes(m.meal) ? 'hidden' : ''}" data-idx="${i}" data-field="meal" value="${MEAL_INSTRUCTIONS.includes(m.meal) ? '' : esc(m.meal)}" placeholder="Custom meal instruction" />
        <label>Route
          <select class="tpl-med-field" data-idx="${i}" data-field="route">
            ${ROUTES.map((r) => `<option ${r === m.route ? 'selected' : ''}>${r}</option>`).join('')}
          </select>
        </label>
      </div>
      <input type="text" class="tpl-med-field" data-idx="${i}" data-field="instructions" value="${esc(m.instructions)}" placeholder="Special instructions (optional)" />
    </div>`).join('') || '<div class="empty-hint">No medicines in this template yet.</div>';

  wrap.querySelectorAll('.tpl-med-field').forEach((el) => {
    const evt = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      const idx = +el.dataset.idx, field = el.dataset.field;
      if (field === 'schedule' && el.classList.contains('tpl-schedule-select')) {
        meds[idx].schedule = el.value;
        const c = wrap.querySelector(`.tpl-schedule-custom[data-idx="${idx}"]`);
        c.classList.toggle('hidden', el.value !== 'Custom');
        if (el.value === 'Custom') { c.value = ''; c.focus(); }
      } else if (field === 'duration' && el.classList.contains('tpl-duration-select')) {
        meds[idx].duration = el.value;
        const c = wrap.querySelector(`.tpl-duration-custom[data-idx="${idx}"]`);
        c.classList.toggle('hidden', el.value !== 'Custom');
        if (el.value === 'Custom') { c.value = ''; c.focus(); }
      } else if (field === 'meal' && el.classList.contains('tpl-meal-select')) {
        meds[idx].meal = el.value;
        const c = wrap.querySelector(`.tpl-meal-custom[data-idx="${idx}"]`);
        c.classList.toggle('hidden', el.value !== 'Custom');
        if (el.value === 'Custom') { c.value = ''; c.focus(); }
      } else {
        meds[idx][field] = el.value;
        if (field === 'dosageForm') {
          const badge = wrap.querySelector(`.med-form-badge[data-idx="${idx}"]`);
          if (badge) badge.textContent = el.value;
        }
      }
    });
  });
  wrap.querySelectorAll('.remove-tpl-med').forEach((btn) => btn.addEventListener('click', () => {
    meds.splice(+btn.dataset.idx, 1);
    renderTplMedicines();
  }));
}

function addTplAdvice(text) {
  if (templateEditor.advice.includes(text)) return;
  templateEditor.advice.push(text);
  renderTplAdvice();
}

function renderTplAdvice() {
  const list = document.getElementById('tpl-advice-list');
  list.innerHTML = templateEditor.advice.map((a, i) => `<div class="chip-row" data-idx="${i}"><span>${esc(a)}</span><button class="icon-btn remove-tpl-advice" data-idx="${i}">✕</button></div>`).join('') || '<div class="empty-hint">No advice in this template.</div>';
  list.querySelectorAll('.remove-tpl-advice').forEach((btn) => btn.addEventListener('click', () => { templateEditor.advice.splice(+btn.dataset.idx, 1); renderTplAdvice(); }));
}

function addTplInvestigation(name) {
  if (templateEditor.investigations.some((i) => (typeof i === 'string' ? i : i.name).toLowerCase() === name.toLowerCase())) return;
  templateEditor.investigations.push(name);
  renderTplInvestigations();
}

function renderTplInvestigations() {
  const list = document.getElementById('tpl-inv-list');
  list.innerHTML = templateEditor.investigations.map((it, i) => {
    const name = typeof it === 'string' ? it : it.name;
    return `<div class="chip-row" data-idx="${i}"><span>${esc(name)}</span><button class="icon-btn remove-tpl-inv" data-idx="${i}">✕</button></div>`;
  }).join('') || '<div class="empty-hint">No investigations in this template.</div>';
  list.querySelectorAll('.remove-tpl-inv').forEach((btn) => btn.addEventListener('click', () => { templateEditor.investigations.splice(+btn.dataset.idx, 1); renderTplInvestigations(); }));
}

async function exportBackup() {
  const [patients, prescriptions, medicines, investigations, adviceTemplates, settingsRec] = await Promise.all([
    db.getAll('patients'), db.getAll('prescriptions'), db.getAll('medicines'),
    db.getAll('investigations'), db.getAll('adviceTemplates'), db.get('settings', 'app')
  ]);
  const backup = { exportedAt: new Date().toISOString(), patients, prescriptions, medicines, investigations, adviceTemplates, settings: settingsRec ? settingsRec.value : {} };
  downloadJSON(backup, `prescription-backup-${dateStamp()}.json`);
}

async function exportStoreAsJSON(storeName) {
  const rows = await db.getAll(storeName);
  downloadJSON(rows, `${storeName}-export-${dateStamp()}.json`);
}

function downloadJSON(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function dateStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function importBackup(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (data.patients) await db.bulkPut('patients', data.patients);
    if (data.prescriptions) await db.bulkPut('prescriptions', data.prescriptions);
    if (data.medicines) await db.bulkPut('medicines', data.medicines);
    if (data.investigations) await db.bulkPut('investigations', data.investigations);
    if (data.adviceTemplates) await db.bulkPut('adviceTemplates', data.adviceTemplates);
    if (data.settings) { state.settings = deepMerge(DEFAULT_SETTINGS, data.settings); migrateFooterSettings(state.settings); loadAdviceCatalog(state.settings); renderAdviceDiseaseMenu(); renderAdviceSettings(); await persistSettings(); loadSettingsIntoForm(); renderDoctorNameInTopbar(); }
    toast('Backup restored successfully.');
  } catch (err) {
    toast('Could not import backup: invalid file. ' + err.message);
  }
}

async function handleMedicineImport(file) {
  if (!file) return;
  try {
    const text = await file.text();
    let count;
    if (file.name.endsWith('.json')) count = await importMedicinesFromJSON(JSON.parse(text));
    else count = await importMedicinesFromCSV(text);
    toast(`Imported ${count} medicine record(s).`);
  } catch (err) { toast('Medicine import failed: ' + err.message); }
}

async function handleInvestigationImport(file) {
  if (!file) return;
  try {
    const text = await file.text();
    let count;
    if (file.name.endsWith('.json')) count = await importInvestigationsFromJSON(JSON.parse(text));
    else count = await importInvestigationsFromCSV(text);
    toast(`Imported ${count} investigation record(s).`);
  } catch (err) { toast('Investigation import failed: ' + err.message); }
}

async function clearAllData() {
  if (!confirm('This will permanently delete ALL patients, prescriptions, and custom data in this tenant workspace. This cannot be undone. Continue?')) return;
  if (!confirm('Are you absolutely sure? Consider exporting a backup first.')) return;
  await db.clearAll();
  await Promise.all([seedMedicinesIfEmpty(), seedInvestigationsIfEmpty().then(normalizeBuiltInInvestigations), removeLegacyAdvice()]);
  state.settings = DEFAULT_SETTINGS;
  loadAdviceCatalog(state.settings);
  renderAdviceDiseaseMenu();
  renderAdviceSettings();
  await persistSettings();
  toast('All data cleared.');
  await newPrescription(false);
  loadSettingsIntoForm();
  await navigateTo('/rx', { replace: true });
}

/* ---------------------------------------------------------------- */
/* Utilities                                                          */
/* ---------------------------------------------------------------- */

function debounce(fn, wait) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); };
}

/**
 * Capitalizes only the first alphabetic character of a string, leaving
 * everything else exactly as typed (so "CBC", "BP", "RBS" etc. are never
 * touched beyond their own first letter, which is already uppercase).
 */
function capitalizeFirst(str) {
  const m = str.match(/[a-zA-Z]/);
  if (!m) return str;
  const i = m.index;
  return str.slice(0, i) + str.charAt(i).toUpperCase() + str.slice(i + 1);
}

/**
 * Auto-capitalizes the first letter of genuine free-text clinical/patient
 * fields as the doctor types. Deliberately excludes: medicine search boxes
 * everywhere (main Rx, in-card replace, template editor, drug history) —
 * per explicit instruction not to interfere with medicine search/autocomplete
 * or built-in medicine names — and Settings/Doctor Profile/watermark/custom
 * footer fields, which aren't clinical or patient data.
 *
 * One delegated, capture-phase listener handles every matching field,
 * including ones rendered later (O/E custom findings, medicine
 * instructions) — no per-render rewiring needed. Capture phase specifically
 * so this runs BEFORE each field's own existing 'input' listener (the ones
 * that sync into state/autosave), so the corrected value is what gets
 * stored — not the pre-capitalized keystroke.
 */
const AUTO_CAPITALIZE_SELECTOR = [
  '#patient-name', '#patient-address', '#pm-name', '#pm-address', '#cc-input',
  '#ph-obstetric-other', '#ph-family-details', '#ph-other-history',
  '#ph-disease-other', '#ph-allergy-other', '#ph-gynae-other',
  '#oe-other', '[data-oe-custom]',
  '#inv-input', '#advice-input', '#diagnosis-custom-input',
  '.med-instructions', '.tpl-med-field[data-field="instructions"]',
  '#tpl-advice-input', '#tpl-inv-input', '#tpl-diagnosis-input'
].join(', ');

function wireAutoCapitalize() {
  document.addEventListener('input', (e) => {
    if (!e.target.matches || !e.target.matches(AUTO_CAPITALIZE_SELECTOR)) return;
    const el = e.target;
    const start = el.selectionStart, end = el.selectionEnd;
    const newVal = capitalizeFirst(el.value);
    if (newVal !== el.value) {
      el.value = newVal;
      if (start !== null && end !== null) el.setSelectionRange(start, end);
    }
  }, true);
}

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

window.addEventListener('beforeunload', () => {
  if (state.currentPrescription && hasContent(state.currentPrescription)) {
    syncPatientFormIntoState();
    // Best-effort synchronous-ish flush; IndexedDB writes started here may not finish,
    // which is why we also autosave continuously during editing.
    saveCurrentPrescription(false);
  }
});
