// Stockage local (LocalStorage), dates, sauvegarde / import / transfert. Les clés commencent par gtd_.
// Dépend de gtd.js au moment de l'appel (ITEM_STATUSES, createItem…) : charger storage.js puis gtd.js.

const DATA_SCHEMA_VERSION = 1;
const APP_NAME = 'GTD';
const LOCAL_BACKUP_KEY = 'gtd_backup_snapshot';
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ITEMS = 20000;
const MAX_IMPORT_PROJECTS = 5000;
const MAX_IMPORT_HORIZONS = 500;

const STORAGE_KEYS = {
  ITEMS: 'gtd_items',
  PROJECTS: 'gtd_projects',
  HORIZONS: 'gtd_horizons',
  SETTINGS: 'gtd_settings',
  REVIEWS: 'gtd_reviews',
};
const DATA_KEYS = Object.values(STORAGE_KEYS);

const DEFAULT_CONTEXTS = ['@maison', '@ordinateur', '@téléphone', '@courses', '@bureau'];

// --- Dates (AAAA-MM-JJ, heure locale) -------------------------------------------------------------

function isoOf(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function todayISO() {
  return isoOf(new Date());
}

// Vrai seulement pour une date AAAA-MM-JJ qui existe (refuse 2026-02-31, que Date.parse accepte).
function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

function addDaysISO(iso, n) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return isoOf(d);
}

function daysBetween(isoA, isoB) {
  const a = new Date(isoA + 'T00:00:00');
  const b = new Date(isoB + 'T00:00:00');
  return Math.round((b - a) / 86400000);
}

function mondayOf(d) {
  const m = new Date(d);
  m.setHours(0, 0, 0, 0);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}

// « lundi 2 novembre »
function formatDateFr(iso, withWeekday = true) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', {
    ...(withWeekday ? { weekday: 'long' } : {}),
    day: 'numeric',
    month: 'long',
  });
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// --- Lecture / écriture ---------------------------------------------------------------------------

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    const serialized = JSON.stringify(value);
    localStorage.setItem(key, serialized);
    return localStorage.getItem(key) === serialized;
  } catch (e) {
    return false;
  }
}

function readList(key) {
  const value = readJSON(key, []);
  return Array.isArray(value) ? value.filter(isPlainObject) : [];
}

function getItems() {
  return readList(STORAGE_KEYS.ITEMS);
}
function saveItems(list) {
  return writeJSON(STORAGE_KEYS.ITEMS, list);
}
function getProjects() {
  return readList(STORAGE_KEYS.PROJECTS);
}
function saveProjects(list) {
  return writeJSON(STORAGE_KEYS.PROJECTS, list);
}
function getHorizons() {
  return readList(STORAGE_KEYS.HORIZONS);
}
function saveHorizons(list) {
  return writeJSON(STORAGE_KEYS.HORIZONS, list);
}

function getReviews() {
  const list = readJSON(STORAGE_KEYS.REVIEWS, []);
  return Array.isArray(list) ? list.filter(isIsoDate) : [];
}

function getSettings() {
  const defaults = {
    theme: 'auto',
    contexts: DEFAULT_CONTEXTS,
    horizonReviews: {},
    lastBackupAt: null,
    backupSnoozeUntil: null,
  };
  const saved = readJSON(STORAGE_KEYS.SETTINGS, {});
  const merged = { ...defaults, ...(isPlainObject(saved) ? saved : {}) };
  if (!Array.isArray(merged.contexts)) merged.contexts = DEFAULT_CONTEXTS;
  if (!isPlainObject(merged.horizonReviews)) merged.horizonReviews = {};
  return merged;
}

function saveSettings(settings) {
  return writeJSON(STORAGE_KEYS.SETTINGS, settings);
}

// Données complètes pour les fonctions pures de gtd.js.
function loadData() {
  return { items: getItems(), projects: getProjects(), horizons: getHorizons(), settings: getSettings(), reviews: getReviews() };
}

// --- Actions sur les données ----------------------------------------------------------------------

// Capture rapide : un titre → un élément dans la boîte de réception. Retourne l'élément, ou null si vide / échec.
function captureItem(title) {
  const t = typeof title === 'string' ? title.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE) : '';
  if (!t) return null;
  const item = createItem(t);
  const items = getItems();
  items.push(item);
  return saveItems(items) ? item : null;
}

function updateItem(id, patch) {
  const items = getItems();
  const idx = items.findIndex((i) => i.id === id);
  if (idx < 0) throw new Error('Élément introuvable');
  items[idx] = { ...items[idx], ...patch };
  if (!saveItems(items)) throw new Error('Impossible d’enregistrer');
  return items[idx];
}

function removeItem(id) {
  const items = getItems();
  const next = items.filter((i) => i.id !== id);
  if (next.length === items.length) throw new Error('Élément introuvable');
  if (!saveItems(next)) throw new Error('Impossible d’enregistrer');
}

// Clarifie un élément de la boîte (voir clarify dans gtd.js). Crée le projet éventuel avant l'élément, avec retour arrière.
function applyClarification(id, decision) {
  const items = getItems();
  const idx = items.findIndex((i) => i.id === id);
  if (idx < 0) throw new Error('Élément introuvable');
  const projects = getProjects();
  const result = clarify(items[idx], decision, todayISO(), projects);
  if (result.project && !saveProjects([...projects, result.project])) throw new Error('Impossible d’enregistrer le projet');
  if (result.remove) items.splice(idx, 1);
  else items[idx] = result.item;
  if (!saveItems(items)) {
    if (result.project) saveProjects(projects);
    throw new Error('Impossible d’enregistrer');
  }
  return result;
}

function addProject(title, extra = {}) {
  const t = typeof title === 'string' ? title.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE) : '';
  if (!t) throw new Error('Un titre est requis');
  const project = createProject(t, { ...extra, outcome: String(extra.outcome || '').trim().slice(0, 1000) });
  if (!saveProjects([...getProjects(), project])) throw new Error('Impossible d’enregistrer');
  return project;
}

function updateProject(id, patch) {
  const projects = getProjects();
  const idx = projects.findIndex((p) => p.id === id);
  if (idx < 0) throw new Error('Projet introuvable');
  projects[idx] = { ...projects[idx], ...patch };
  if (!saveProjects(projects)) throw new Error('Impossible d’enregistrer');
  return projects[idx];
}

// Ajoute directement une action suivante (hors boîte de réception), éventuellement rattachée à un projet.
function addNextAction(title, { projectId = null, context = null, timeMin = null, energy = null, dueDate = null } = {}) {
  const t = cleanText(title);
  if (!t) throw new Error('Un titre est requis');
  if (projectId && !getProjects().some((p) => p.id === projectId && p.status !== 'done')) throw new Error('Projet introuvable');
  const item = {
    ...createItem(t),
    status: 'next',
    projectId,
    context: cleanContext(context),
    timeMin: cleanMinutes(timeMin),
    energy: cleanEnergy(energy),
    dueDate: cleanDate(dueDate),
  };
  const items = getItems();
  items.push(item);
  if (!saveItems(items)) throw new Error('Impossible d’enregistrer');
  return item;
}

function addHorizonEntry(level, title, notes = '') {
  const entry = createHorizonEntry(level, title, notes);
  if (!saveHorizons([...getHorizons(), entry])) throw new Error('Impossible d’enregistrer');
  return entry;
}

// Supprime une entrée d'horizon et détache les projets qui y étaient rattachés.
function removeHorizonEntry(id) {
  if (!saveHorizons(getHorizons().filter((h) => h.id !== id))) throw new Error('Impossible d’enregistrer');
  const projects = getProjects().map((p) => ({ ...p, areaId: p.areaId === id ? null : p.areaId, goalId: p.goalId === id ? null : p.goalId }));
  saveProjects(projects);
}

function markHorizonReviewed(level, today = todayISO()) {
  const settings = getSettings();
  saveSettings({ ...settings, horizonReviews: { ...settings.horizonReviews, [level]: today } });
}

function recordReview(today = todayISO()) {
  const reviews = getReviews();
  if (!reviews.includes(today)) reviews.push(today);
  reviews.sort();
  if (!writeJSON(STORAGE_KEYS.REVIEWS, reviews)) throw new Error('Impossible d’enregistrer la revue');
  return reviews;
}

// --- Sauvegarde, import, transfert ----------------------------------------------------------------

function collectExportData() {
  return {
    app: APP_NAME,
    schemaVersion: DATA_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    items: getItems(),
    projects: getProjects(),
    horizons: getHorizons(),
    settings: getSettings(),
    reviews: getReviews(),
  };
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function markBackup() {
  saveSettings({ ...getSettings(), lastBackupAt: new Date().toISOString(), backupSnoozeUntil: null });
}

function exportData() {
  const blob = new Blob([JSON.stringify(collectExportData(), null, 2)], { type: 'application/json' });
  downloadBlob(blob, `gtd-${todayISO()}.json`);
  markBackup();
}

function daysSinceBackup(now = new Date()) {
  const at = getSettings().lastBackupAt;
  return at ? Math.floor((now.getTime() - new Date(at).getTime()) / 86400000) : null;
}

// Rappel de sauvegarde : au moins 5 éléments à perdre, aucune sauvegarde depuis 7 jours, et pas de report en cours.
function shouldRemindBackup(now = new Date()) {
  if (getItems().length + getProjects().length < 5) return false;
  const snooze = getSettings().backupSnoozeUntil;
  if (snooze && new Date(snooze).getTime() > now.getTime()) return false;
  const days = daysSinceBackup(now);
  return days === null || days >= 7;
}

function snoozeBackupReminder(days = 3) {
  saveSettings({ ...getSettings(), backupSnoozeUntil: new Date(Date.now() + days * 86400000).toISOString() });
}

function byteLength(value) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(value).length;
  return value.length;
}

function migrateImportData(data) {
  if (!isPlainObject(data) || data.app !== APP_NAME) throw new Error('Fichier invalide');
  if (data.schemaVersion !== undefined && data.schemaVersion !== DATA_SCHEMA_VERSION) throw new Error('Version de sauvegarde inconnue');
  const migrated = { ...data, schemaVersion: DATA_SCHEMA_VERSION };
  if (migrated.items === undefined) migrated.items = [];
  if (migrated.projects === undefined) migrated.projects = [];
  if (migrated.horizons === undefined) migrated.horizons = [];
  if (migrated.reviews === undefined) migrated.reviews = [];
  return migrated;
}

function optionalString(value, max) {
  return value === null || value === undefined || (typeof value === 'string' && value.length <= max);
}

function optionalIsoDate(value) {
  return value === null || value === undefined || isIsoDate(value);
}

// Vérifie la forme des données avant de toucher au stockage, pour ne pas écraser des données saines par un fichier invalide.
function validateImportData(data) {
  const d = migrateImportData(data);
  if (!Array.isArray(d.items) || d.items.length > MAX_IMPORT_ITEMS) throw new Error('Éléments invalides');
  if (!Array.isArray(d.projects) || d.projects.length > MAX_IMPORT_PROJECTS) throw new Error('Projets invalides');
  if (!Array.isArray(d.horizons) || d.horizons.length > MAX_IMPORT_HORIZONS) throw new Error('Horizons invalides');
  if (!Array.isArray(d.reviews) || d.reviews.length > 5000 || d.reviews.some((r) => !isIsoDate(r))) throw new Error('Revues invalides');

  const ids = new Set();
  const unique = (id) => {
    if (typeof id !== 'string' || !id || id.length > 80 || ids.has(id)) throw new Error('Identifiant invalide');
    ids.add(id);
  };

  const projectIds = new Set();
  for (const p of d.projects) {
    if (!isPlainObject(p)) throw new Error('Projet invalide');
    unique(p.id);
    projectIds.add(p.id);
    if (typeof p.title !== 'string' || !p.title.trim() || p.title.length > MAX_TITLE) throw new Error('Titre de projet invalide');
    if (!PROJECT_STATUSES.includes(p.status)) throw new Error('Statut de projet invalide');
    if (!optionalString(p.outcome, 1000)) throw new Error('Résultat attendu invalide');
  }
  const horizonIds = new Set();
  for (const h of d.horizons) {
    if (!isPlainObject(h)) throw new Error('Horizon invalide');
    unique(h.id);
    horizonIds.add(h.id);
    if (!HORIZON_LEVELS.includes(h.level)) throw new Error('Niveau d’horizon invalide');
    if (typeof h.title !== 'string' || !h.title.trim() || h.title.length > MAX_TITLE) throw new Error('Titre d’horizon invalide');
    if (!optionalString(h.notes, 2000)) throw new Error('Notes d’horizon invalides');
  }
  for (const p of d.projects) {
    if ((p.areaId && !horizonIds.has(p.areaId)) || (p.goalId && !horizonIds.has(p.goalId))) throw new Error('Rattachement de projet invalide');
  }
  for (const i of d.items) {
    if (!isPlainObject(i)) throw new Error('Élément invalide');
    unique(i.id);
    if (typeof i.title !== 'string' || !i.title.trim() || i.title.length > MAX_TITLE) throw new Error('Titre invalide');
    if (!ITEM_STATUSES.includes(i.status)) throw new Error('Statut invalide');
    if (!optionalString(i.notes, 5000) || !optionalString(i.context, 40) || !optionalString(i.waitingFor, 80)) throw new Error('Texte invalide');
    if (!optionalIsoDate(i.dueDate) || !optionalIsoDate(i.reviewAt) || !optionalIsoDate(i.waitingSince) || !optionalIsoDate(i.doneAt)) throw new Error('Date invalide');
    if (i.timeMin !== null && i.timeMin !== undefined && (!Number.isInteger(i.timeMin) || i.timeMin < 1 || i.timeMin > 1440)) throw new Error('Durée invalide');
    if (i.energy !== null && i.energy !== undefined && !ENERGY_LEVELS.includes(i.energy)) throw new Error('Énergie invalide');
    if (i.projectId && !projectIds.has(i.projectId)) throw new Error('Projet introuvable');
    if (typeof i.createdAt !== 'string' || Number.isNaN(Date.parse(i.createdAt))) throw new Error('Date de création invalide');
  }
  if (d.settings !== undefined) {
    if (!isPlainObject(d.settings)) throw new Error('Réglages invalides');
    const c = d.settings.contexts;
    if (c !== undefined && (!Array.isArray(c) || c.length > 50 || c.some((x) => typeof x !== 'string' || !x.trim() || x.length > 40))) {
      throw new Error('Contextes invalides');
    }
  }
  return d;
}

function buildImportPreview(data) {
  if (typeof data === 'string') {
    if (byteLength(data) > MAX_IMPORT_BYTES) throw new Error('Sauvegarde trop volumineuse');
    try {
      data = JSON.parse(data);
    } catch (e) {
      throw new Error('JSON invalide');
    }
  }
  const v = validateImportData(data);
  return {
    items: v.items.length,
    inbox: v.items.filter((i) => i.status === 'inbox').length,
    projects: v.projects.length,
    horizons: v.horizons.length,
    reviews: v.reviews.length,
    legacy: data.schemaVersion === undefined,
  };
}

function parseImportJson(jsonString) {
  if (typeof jsonString !== 'string') throw new Error('Fichier invalide');
  if (byteLength(jsonString) > MAX_IMPORT_BYTES) throw new Error('Sauvegarde trop volumineuse');
  let data;
  try {
    data = JSON.parse(jsonString);
  } catch (e) {
    throw new Error('JSON invalide');
  }
  return validateImportData(data);
}

function getLocalBackup() {
  const record = readJSON(LOCAL_BACKUP_KEY, null);
  if (!isPlainObject(record) || !isPlainObject(record.snapshot)) return null;
  return record;
}

function createLocalBackup(source = 'replacement') {
  const record = { app: APP_NAME, savedAt: new Date().toISOString(), source, snapshot: collectExportData() };
  if (!writeJSON(LOCAL_BACKUP_KEY, record)) throw new Error('Impossible de créer la copie de sécurité locale');
  const verified = getLocalBackup();
  if (!verified || verified.savedAt !== record.savedAt) throw new Error('Copie de sécurité locale non vérifiée');
  return record;
}

function applyImportData(data) {
  const previous = {};
  DATA_KEYS.forEach((key) => {
    previous[key] = localStorage.getItem(key);
  });
  const rollback = () => {
    DATA_KEYS.forEach((key) => {
      if (previous[key] === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous[key]);
    });
  };
  try {
    if (!writeJSON(STORAGE_KEYS.ITEMS, data.items)) throw new Error('Impossible d’enregistrer les éléments');
    if (!writeJSON(STORAGE_KEYS.PROJECTS, data.projects)) throw new Error('Impossible d’enregistrer les projets');
    if (!writeJSON(STORAGE_KEYS.HORIZONS, data.horizons)) throw new Error('Impossible d’enregistrer les horizons');
    if (!writeJSON(STORAGE_KEYS.REVIEWS, data.reviews)) throw new Error('Impossible d’enregistrer les revues');
    if (data.settings !== undefined && !writeJSON(STORAGE_KEYS.SETTINGS, data.settings)) throw new Error('Impossible d’enregistrer les réglages');
    return true;
  } catch (e) {
    rollback();
    throw e;
  }
}

function importData(jsonString) {
  const data = parseImportJson(jsonString);
  createLocalBackup('import');
  return applyImportData(data);
}

function restoreLocalBackup() {
  const record = getLocalBackup();
  if (!record) throw new Error('Aucune copie de sécurité disponible');
  const data = validateImportData(record.snapshot);
  createLocalBackup('restore');
  return applyImportData(data);
}

// Efface toutes les données de l'appli sur cet appareil, en gardant la copie de sécurité qui vient d'être faite.
function eraseAllData() {
  createLocalBackup('erase');
  DATA_KEYS.forEach((key) => localStorage.removeItem(key));
  if (typeof sessionStorage !== 'undefined') sessionStorage.clear();
}

function bytesToBase64(bytes) {
  let binary = '';
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

function base64ToBytes(b64) {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function streamToBytes(stream) {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Code de transfert : sauvegarde JSON compressée (gzip) puis encodée en texte, à copier d'un appareil à l'autre.
async function buildTransferCode() {
  const bytes = new TextEncoder().encode(JSON.stringify(collectExportData()));
  if (typeof CompressionStream === 'undefined') return 'GTD0:' + bytesToBase64(bytes);
  const gz = await streamToBytes(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')));
  return 'GTD1:' + bytesToBase64(gz);
}

async function readTransferCode(code) {
  const text = code.trim();
  if (text.length > MAX_IMPORT_BYTES * 2) throw new Error('Code trop volumineux');
  const prefix = text.slice(0, 5);
  let bytes;
  try {
    bytes = base64ToBytes(text.slice(5).replace(/\s+/g, ''));
  } catch (e) {
    throw new Error('Code invalide');
  }
  if (prefix === 'GTD1:') {
    if (typeof DecompressionStream === 'undefined') throw new Error('Ce navigateur ne sait pas lire ce code');
    try {
      bytes = await streamToBytes(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')));
    } catch (e) {
      throw new Error('Code invalide');
    }
  } else if (prefix !== 'GTD0:') {
    throw new Error('Code invalide');
  }
  const json = new TextDecoder().decode(bytes);
  parseImportJson(json);
  return json;
}
