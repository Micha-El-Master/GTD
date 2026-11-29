// Stockage local (LocalStorage), dates, sauvegarde / import / transfert. Les clés commencent par gtd_.
// Dépend de gtd.js au moment de l'appel (ITEM_STATUSES, createItem…) : charger storage.js puis gtd.js.

const DATA_SCHEMA_VERSION = 1;
const APP_NAME = 'GTD';
const LOCAL_BACKUP_KEY = 'gtd_backup_snapshot';
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ITEMS = 20000;
const MAX_IMPORT_PROJECTS = 5000;
const MAX_IMPORT_HORIZONS = 500;
const MAX_IMPORT_TEMPLATES = 200;

const STORAGE_KEYS = {
  ITEMS: 'gtd_items',
  PROJECTS: 'gtd_projects',
  HORIZONS: 'gtd_horizons',
  SETTINGS: 'gtd_settings',
  REVIEWS: 'gtd_reviews',
  TEMPLATES: 'gtd_templates',
  SYNC: 'gtd_sync', // identifiants du serveur de synchronisation : jamais exportés ni transférés
};
const DATA_KEYS = [STORAGE_KEYS.ITEMS, STORAGE_KEYS.PROJECTS, STORAGE_KEYS.HORIZONS, STORAGE_KEYS.SETTINGS, STORAGE_KEYS.REVIEWS, STORAGE_KEYS.TEMPLATES];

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

// Ajoute n mois en gardant le jour du mois quand il existe, sinon le dernier jour (31 janvier + 1 mois = 28 février).
function addMonthsISO(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(ny, nm + 1, 0).getDate();
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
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

function getTemplates() {
  return readList(STORAGE_KEYS.TEMPLATES);
}
function saveTemplates(list) {
  return writeJSON(STORAGE_KEYS.TEMPLATES, list);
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
    voiceConsent: false, // l'utilisateur a accepté d'utiliser la dictée vocale du navigateur (qui peut envoyer l'audio en ligne)
    templatesSeeded: false, // les modèles fournis ont déjà été copiés (ne pas les remettre après suppression)
    librarySeen: null, // clés des modèles de la bibliothèque déjà vus ; null = jamais initialisé
    reviewDay: 5, // jour de la revue hebdomadaire (0 = dimanche … 6 = samedi) : vendredi
    reviewTime: '16:00',
    lastBackupAt: null,
    backupSnoozeUntil: null,
  };
  const saved = readJSON(STORAGE_KEYS.SETTINGS, {});
  const merged = { ...defaults, ...(isPlainObject(saved) ? saved : {}) };
  if (!Array.isArray(merged.contexts)) merged.contexts = DEFAULT_CONTEXTS;
  if (!isPlainObject(merged.horizonReviews)) merged.horizonReviews = {};
  if (merged.librarySeen !== null && !Array.isArray(merged.librarySeen)) merged.librarySeen = null;
  if (typeof merged.voiceConsent !== 'boolean') merged.voiceConsent = false;
  if (!Number.isInteger(merged.reviewDay) || merged.reviewDay < 0 || merged.reviewDay > 6) merged.reviewDay = 5;
  if (typeof merged.reviewTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(merged.reviewTime)) merged.reviewTime = '16:00';
  return merged;
}

function saveSettings(settings) {
  return writeJSON(STORAGE_KEYS.SETTINGS, settings);
}

// Données complètes pour les fonctions pures de gtd.js.
function loadData() {
  return { items: getItems(), projects: getProjects(), horizons: getHorizons(), templates: getTemplates(), settings: getSettings(), reviews: getReviews() };
}

// --- Actions sur les données ----------------------------------------------------------------------

// Capture rapide : un titre → un élément dans la boîte de réception. Retourne l'élément, ou null si vide / échec.
function captureItem(title, notes = '') {
  const t = typeof title === 'string' ? title.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE) : '';
  if (!t) return null;
  const item = createItem(t);
  item.notes = typeof notes === 'string' ? notes.trim().slice(0, 5000) : '';
  const items = getItems();
  items.push(item);
  return saveItems(items) ? item : null;
}

// Capture plusieurs éléments d'un coup, en une seule écriture : tous ou aucun. Retourne la liste créée, ou null si l'écriture échoue.
// Les dates de création avancent d'une milliseconde chacune pour garder l'ordre de saisie (la boîte se traite du plus ancien au plus récent).
function captureItems(titles) {
  const list = (Array.isArray(titles) ? titles : [])
    .map((t) => (typeof t === 'string' ? t.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE) : ''))
    .filter(Boolean);
  if (!list.length) return [];
  const base = Date.now();
  const created = list.map((title, n) => createItem(title, new Date(base + n)));
  return saveItems([...getItems(), ...created]) ? created : null;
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

// Modifie un élément (voir editItem dans gtd.js) et l'enregistre.
function applyItemEdit(id, patch) {
  const items = getItems();
  const idx = items.findIndex((i) => i.id === id);
  if (idx < 0) throw new Error('Élément introuvable');
  items[idx] = editItem(items[idx], patch, getProjects());
  if (!saveItems(items)) throw new Error('Impossible d’enregistrer');
  return items[idx];
}

function applyProjectEdit(id, patch) {
  const projects = getProjects();
  const idx = projects.findIndex((p) => p.id === id);
  if (idx < 0) throw new Error('Projet introuvable');
  projects[idx] = editProject(projects[idx], patch, getHorizons());
  if (!saveProjects(projects)) throw new Error('Impossible d’enregistrer');
  return projects[idx];
}

// Termine une action ou une attente.
// - Étape d'un cycle : avance le cycle (étape suivante créée, délai géré). Si l'étape pose une question, `answer` est
//   obligatoire ({ option, result }) ; sinon une erreur de code 'answer' est levée pour que l'interface la demande.
// - Action répétée : l'occurrence suivante est créée dans la même écriture.
function completeAction(id, answer) {
  const items = getItems();
  const idx = items.findIndex((i) => i.id === id);
  if (idx < 0) throw new Error('Élément introuvable');
  const item = items[idx];
  const today = todayISO();

  if (Number.isInteger(item.flowStep)) {
    const projects = getProjects();
    const pidx = projects.findIndex((p) => p.id === item.projectId);
    const project = projects[pidx];
    if (project && project.flow && !project.flow.finished) {
      const step = project.flow.steps[item.flowStep];
      if (step && step.ask && !answer) {
        const err = new Error('Une réponse est nécessaire pour terminer cette étape');
        err.code = 'answer';
        throw err;
      }
      const result = completeFlowStep(project, item, answer, today);
      items[idx] = { ...item, status: 'done', doneAt: today, repeat: null };
      if (result.nextItem) items.push(result.nextItem);
      const previousProjects = getProjects();
      projects[pidx] = result.project;
      if (!saveProjects(projects)) throw new Error('Impossible d’enregistrer');
      if (!saveItems(items)) {
        saveProjects(previousProjects);
        throw new Error('Impossible d’enregistrer');
      }
      return { done: items[idx], next: result.nextItem, flow: result.project.flow, finished: result.done };
    }
  }

  const { done, next } = completeWithRepeat(item, today);
  items[idx] = done;
  if (next) items.push(next);
  if (!saveItems(items)) throw new Error('Impossible d’enregistrer');
  // Dans un projet « dans l'ordre », terminer une action débloque la suivante : on la signale.
  const owner = item.projectId ? getProjects().find((p) => p.id === item.projectId) : null;
  const unlocked = owner && owner.sequential && owner.status === 'active' ? sequenceInfo(owner, items, today).first : null;
  return { done, next, unlocked: unlocked && unlocked.status === 'next' ? unlocked : null };
}

// Monte (delta -1) ou descend (+1) une action d'un projet « dans l'ordre ». L'ordre complet est alors enregistré.
function moveInProject(projectId, itemId, delta) {
  const project = getProjects().find((p) => p.id === projectId);
  if (!project) throw new Error('Projet introuvable');
  const ids = projectSequenceItems(project, getItems()).map((i) => i.id);
  if (!ids.includes(itemId)) throw new Error('Action introuvable dans ce projet');
  const next = reorderIds(ids, itemId, delta);
  if (next.every((id, i) => id === ids[i])) return ids;
  updateProject(projectId, { order: next });
  return next;
}

// Remet une action terminée dans les actions suivantes.
function reopenItem(id) {
  return updateItem(id, { status: 'next', doneAt: null });
}

// Supprime les éléments terminés depuis plus de `days` jours. Retourne le nombre supprimé.
function purgeDone(days = 90) {
  const items = getItems();
  const stale = new Set(staleDone(items, todayISO(), days).map((i) => i.id));
  if (!stale.size) return 0;
  if (!saveItems(items.filter((i) => !stale.has(i.id)))) throw new Error('Impossible d’enregistrer');
  return stale.size;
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
function addNextAction(title, { projectId = null, context = null, timeMin = null, energy = null, dueDate = null, startDate = null } = {}) {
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
    startDate: cleanStartDate(startDate, cleanDate(dueDate)),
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
    templates: getTemplates(),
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
  if (migrated.templates === undefined) migrated.templates = [];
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
  if (!Array.isArray(d.templates) || d.templates.length > MAX_IMPORT_TEMPLATES) throw new Error('Modèles invalides');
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
    if (p.flow !== undefined && p.flow !== null) cleanFlow(p.flow);
    if (p.sequential !== undefined && typeof p.sequential !== 'boolean') throw new Error('Choix « dans l’ordre » invalide');
    if (p.order !== undefined && (!Array.isArray(p.order) || p.order.length > 500 || p.order.some((id) => typeof id !== 'string' || id.length > 80))) throw new Error('Ordre des actions invalide');
  }
  for (const t of d.templates) {
    if (!isPlainObject(t)) throw new Error('Modèle invalide');
    unique(t.id);
    cleanTemplate(t); // lève une erreur précise (« Étape 2 : … »)
    if (t.libraryKey !== undefined && (typeof t.libraryKey !== 'string' || !t.libraryKey || t.libraryKey.length > MAX_LIBRARY_KEY)) throw new Error('Modèle invalide');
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
    if (!optionalIsoDate(i.dueDate) || !optionalIsoDate(i.reviewAt) || !optionalIsoDate(i.waitingSince) || !optionalIsoDate(i.doneAt) || !optionalIsoDate(i.startDate)) throw new Error('Date invalide');
    if (i.startDate && i.dueDate && i.startDate > i.dueDate) throw new Error('La date de début doit être avant l’échéance');
    if (i.timeMin !== null && i.timeMin !== undefined && (!Number.isInteger(i.timeMin) || i.timeMin < 1 || i.timeMin > 1440)) throw new Error('Durée invalide');
    if (i.energy !== null && i.energy !== undefined && !ENERGY_LEVELS.includes(i.energy)) throw new Error('Énergie invalide');
    if (i.projectId && !projectIds.has(i.projectId)) throw new Error('Projet introuvable');
    if (i.flowStep !== undefined && i.flowStep !== null) {
      const owner = d.projects.find((p) => p.id === i.projectId);
      if (!Number.isInteger(i.flowStep) || i.flowStep < 0 || !owner || !owner.flow || i.flowStep >= owner.flow.steps.length) throw new Error('Étape de cycle invalide');
    }
    try {
      cleanRepeat(i.repeat);
    } catch (e) {
      throw new Error('Répétition invalide');
    }
    if (typeof i.createdAt !== 'string' || Number.isNaN(Date.parse(i.createdAt))) throw new Error('Date de création invalide');
  }
  if (d.settings !== undefined) {
    if (!isPlainObject(d.settings)) throw new Error('Réglages invalides');
    const st = d.settings;
    if (st.voiceConsent !== undefined && typeof st.voiceConsent !== 'boolean') throw new Error('Choix de dictée invalide');
    if (st.reviewDay !== undefined && (!Number.isInteger(st.reviewDay) || st.reviewDay < 0 || st.reviewDay > 6)) throw new Error('Jour de revue invalide');
    if (st.reviewTime !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(st.reviewTime)) throw new Error('Heure de revue invalide');
    const seen = st.librarySeen;
    if (seen !== undefined && seen !== null && (!Array.isArray(seen) || seen.length > 100 || seen.some((k) => typeof k !== 'string' || k.length > MAX_LIBRARY_KEY))) throw new Error('Bibliothèque invalide');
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
    templates: v.templates.length,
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
    if (!writeJSON(STORAGE_KEYS.TEMPLATES, data.templates)) throw new Error('Impossible d’enregistrer les modèles');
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
  [...DATA_KEYS, STORAGE_KEYS.SYNC].forEach((key) => localStorage.removeItem(key));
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

// --- Agenda (.ics) : de vrais rappels, via l'application Agenda du téléphone ---------------------------

function icsEscape(text) {
  return String(text).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

// Lignes de 75 caractères au plus (RFC 5545), coupées sans casser un caractère.
function icsFold(line) {
  const chars = Array.from(line);
  const out = [];
  let i = 0;
  let size = 70;
  while (i < chars.length) {
    out.push((out.length ? ' ' : '') + chars.slice(i, i + size).join(''));
    i += size;
    size = 69;
  }
  return out.join('\r\n');
}

function icsDocument(eventLines) {
  return [...['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GTD//FR', 'CALSCALE:GREGORIAN'], ...eventLines, 'END:VCALENDAR'].map(icsFold).join('\r\n') + '\r\n';
}

function icsUtc(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

// Revue hebdomadaire : un événement récurrent au jour et à l'heure choisis, avec alarme.
function buildReviewICS(settings = getSettings(), appUrl = '', now = new Date()) {
  const [h, m] = settings.reviewTime.split(':').map(Number);
  let first = null;
  for (let i = 0; i < 8 && !first; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() + i);
    d.setHours(h, m, 0, 0);
    if (d.getDay() === settings.reviewDay && d >= now) first = d;
  }
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const end = new Date(first.getTime() + 30 * 60000);
  const codes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  return icsDocument([
    'BEGIN:VEVENT',
    `UID:gtd-review@gtd`,
    `DTSTAMP:${icsUtc(now)}`,
    `DTSTART:${local(first)}`,
    `DTEND:${local(end)}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${codes[settings.reviewDay]}`,
    'SUMMARY:Revue hebdomadaire GTD',
    `DESCRIPTION:${icsEscape('Videz la boîte, relisez vos projets, relancez les attentes.' + (appUrl ? ' ' + appUrl : ''))}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT10M',
    'ACTION:DISPLAY',
    'DESCRIPTION:Revue hebdomadaire GTD',
    'END:VALARM',
    'END:VEVENT',
  ]);
}

// Échéance d'une action : événement sur la journée entière, alarme à 9 h, répétition reprise de l'action.
function buildItemICS(item, appUrl = '', now = new Date()) {
  if (!isIsoDate(item.dueDate)) throw new Error('Cette action n’a pas d’échéance');
  const compact = (iso) => iso.replace(/-/g, '');
  const freq = item.repeat ? { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[item.repeat.unit] : null;
  const description = [item.notes, appUrl].filter(Boolean).join('\n');
  return icsDocument([
    'BEGIN:VEVENT',
    `UID:gtd-${item.id}@gtd`,
    `DTSTAMP:${icsUtc(now)}`,
    `DTSTART;VALUE=DATE:${compact(item.dueDate)}`,
    `DTEND;VALUE=DATE:${compact(addDaysISO(item.dueDate, 1))}`,
    ...(freq ? [`RRULE:FREQ=${freq};INTERVAL=${item.repeat.every}`] : []),
    `SUMMARY:${icsEscape(item.title)}`,
    ...(description ? [`DESCRIPTION:${icsEscape(description)}`] : []),
    'BEGIN:VALARM',
    'TRIGGER:PT9H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape(item.title)}`,
    'END:VALARM',
    'END:VEVENT',
  ]);
}

function downloadICS(text, filename) {
  downloadBlob(new Blob([text], { type: 'text/calendar;charset=utf-8' }), filename);
}

// --- Synchronisation WebDAV (facultative) ---------------------------------------------------------
// Un seul fichier JSON sur un serveur WebDAV. On envoie ou on récupère explicitement : jamais de fusion automatique.
// Protection : l'envoi est refusé si le serveur contient une version que cet appareil n'a pas vue (`remoteStamp`).

function getSyncConfig() {
  const saved = readJSON(STORAGE_KEYS.SYNC, {});
  return { url: '', user: '', pass: '', etag: null, remoteStamp: null, lastSyncAt: null, ...(isPlainObject(saved) ? saved : {}) };
}

function saveSyncConfig(config) {
  return writeJSON(STORAGE_KEYS.SYNC, config);
}

function validateSyncUrl(url) {
  let u;
  try {
    u = new URL(String(url).trim());
  } catch (e) {
    throw new Error('Adresse invalide');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('L’adresse doit commencer par https://');
  return u.href;
}

function syncError(message, code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function syncHeader(res, name) {
  return res && res.headers && typeof res.headers.get === 'function' ? res.headers.get(name) : null;
}

async function syncCall(config, method, { body, headers = {}, fetchImpl } = {}) {
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) throw new Error('Synchronisation indisponible ici');
  const url = validateSyncUrl(config.url);
  const auth = config.user ? { Authorization: 'Basic ' + bytesToBase64(new TextEncoder().encode(`${config.user}:${config.pass || ''}`)) } : {};
  let res;
  try {
    res = await doFetch(url, { method, headers: { ...auth, ...headers }, body, cache: 'no-store', credentials: 'omit' });
  } catch (e) {
    throw syncError('Serveur injoignable : vérifiez l’adresse, la connexion et les autorisations CORS du serveur', 'network');
  }
  if (res.status === 401 || res.status === 403) throw syncError('Identifiants refusés par le serveur', 'auth');
  return res;
}

// Lit et valide le fichier distant. Retourne { missing: true } s'il n'existe pas encore.
async function syncReadRemote(config, fetchImpl) {
  const res = await syncCall(config, 'GET', { fetchImpl });
  if (res.status === 404) return { missing: true };
  if (!res.ok) throw syncError(`Le serveur a répondu ${res.status}`, 'http');
  const text = await res.text();
  const data = parseImportJson(text);
  return { json: text, data, etag: syncHeader(res, 'ETag') };
}

async function syncPush({ force = false, fetchImpl } = {}) {
  const config = getSyncConfig();
  if (!force) {
    const remote = await syncReadRemote(config, fetchImpl);
    if (!remote.missing && remote.data.exportedAt !== config.remoteStamp) {
      throw syncError('Le serveur contient une version que cet appareil n’a pas récupérée. Récupérez-la d’abord, ou forcez l’envoi pour la remplacer.', 'conflict');
    }
  }
  const data = collectExportData();
  const headers = { 'Content-Type': 'application/json' };
  if (!force && config.etag) headers['If-Match'] = config.etag;
  const res = await syncCall(config, 'PUT', { body: JSON.stringify(data), headers, fetchImpl });
  if (res.status === 412) throw syncError('Le serveur a changé entre-temps. Récupérez sa version d’abord.', 'conflict');
  if (!res.ok) throw syncError(`Le serveur a répondu ${res.status}`, 'http');
  const at = new Date().toISOString();
  saveSyncConfig({ ...config, etag: syncHeader(res, 'ETag'), remoteStamp: data.exportedAt, lastSyncAt: at });
  markBackup();
  return { at };
}

// Télécharge et valide la version du serveur, sans rien modifier : l'appelant montre l'aperçu puis confirme avec applySyncPull.
async function syncPull({ fetchImpl } = {}) {
  const config = getSyncConfig();
  const remote = await syncReadRemote(config, fetchImpl);
  if (remote.missing) throw syncError('Aucune sauvegarde sur le serveur pour l’instant', 'missing');
  return { json: remote.json, etag: remote.etag, stamp: remote.data.exportedAt, preview: buildImportPreview(remote.json) };
}

function applySyncPull(pull) {
  importData(pull.json);
  saveSyncConfig({ ...getSyncConfig(), etag: pull.etag, remoteStamp: pull.stamp, lastSyncAt: new Date().toISOString() });
}

// --- Modèles et cycles --------------------------------------------------------------------------------

// Première utilisation : copie les modèles fournis chez l'utilisateur (une seule fois, même après suppression).
// Ensuite, tout nouveau modèle de la bibliothèque est proposé, jamais imposé.
function ensureDefaultTemplates() {
  const settings = getSettings();
  if (settings.templatesSeeded) return getTemplates();
  const now = new Date().toISOString();
  const entries = builtinTemplates();
  const seeded = entries.map((t) => ({ id: newId('t'), createdAt: now, libraryKey: t.key, ...cleanTemplate(t) }));
  const all = [...getTemplates(), ...seeded];
  if (!saveTemplates(all)) throw new Error('Impossible d’enregistrer les modèles');
  saveSettings({ ...getSettings(), templatesSeeded: true, librarySeen: entries.map((e) => e.key) });
  return all;
}

// Clés de la bibliothèque déjà vues. Avant la bibliothèque, seul « enseignement-continu » existait : on ne le signale pas comme nouveau.
const LEGACY_LIBRARY_KEYS = ['enseignement-continu'];

function librarySeenKeys() {
  const settings = getSettings();
  if (Array.isArray(settings.librarySeen)) return settings.librarySeen;
  return settings.templatesSeeded ? LEGACY_LIBRARY_KEYS : [];
}

function libraryItems() {
  return libraryStatus(builtinTemplates(), getTemplates(), librarySeenKeys());
}

function libraryNewCount() {
  return libraryItems().filter((e) => e.isNew).length;
}

// L'utilisateur a consulté la bibliothèque : plus rien n'y est « nouveau ».
function markLibrarySeen() {
  const keys = builtinTemplates().map((e) => e.key);
  const current = librarySeenKeys();
  if (keys.every((k) => current.includes(k))) return;
  saveSettings({ ...getSettings(), librarySeen: [...new Set([...current, ...keys])] });
}

// Ajoute une copie d'un modèle de la bibliothèque aux modèles de l'utilisateur.
function addLibraryTemplate(key) {
  const entry = builtinTemplates().find((e) => e.key === key);
  if (!entry) throw new Error('Modèle introuvable dans la bibliothèque');
  const saved = saveTemplate({ ...entry, libraryKey: entry.key });
  markLibrarySeen();
  return saved;
}

// Crée ou met à jour un modèle. Les projets déjà démarrés gardent leur propre copie des étapes.
function saveTemplate(draft) {
  const clean = cleanTemplate(draft);
  const templates = getTemplates();
  const idx = draft.id ? templates.findIndex((t) => t.id === draft.id) : -1;
  const libraryKey = typeof draft.libraryKey === 'string' && draft.libraryKey.trim() ? draft.libraryKey.trim().slice(0, MAX_LIBRARY_KEY) : null;
  if (idx >= 0) templates[idx] = { ...templates[idx], ...clean };
  else templates.push({ id: newId('t'), createdAt: new Date().toISOString(), ...(libraryKey ? { libraryKey } : {}), ...clean });
  if (!saveTemplates(templates)) throw new Error('Impossible d’enregistrer');
  return idx >= 0 ? templates[idx] : templates[templates.length - 1];
}

function removeTemplate(id) {
  const templates = getTemplates();
  const next = templates.filter((t) => t.id !== id);
  if (next.length === templates.length) throw new Error('Modèle introuvable');
  if (!saveTemplates(next)) throw new Error('Impossible d’enregistrer');
}

// Démarre un projet à cycle depuis un modèle : le projet puis l'élément de sa première étape, avec retour arrière.
function startFlow(templateId, title) {
  const template = getTemplates().find((t) => t.id === templateId);
  if (!template) throw new Error('Modèle introuvable');
  const { project, item } = createFlowProject(template, title, todayISO());
  const projects = getProjects();
  if (!saveProjects([...projects, project])) throw new Error('Impossible d’enregistrer');
  if (!saveItems([...getItems(), item])) {
    saveProjects(projects);
    throw new Error('Impossible d’enregistrer');
  }
  return { project, item };
}

// Recrée l'élément de l'étape en cours si on l'a supprimé ou renvoyé dans la boîte : le projet n'est plus bloqué.
function resumeFlow(projectId) {
  const project = getProjects().find((p) => p.id === projectId);
  if (!project || !project.flow || project.flow.finished) throw new Error('Ce projet n’a pas de cycle en cours');
  const items = getItems();
  const open = items.some((i) => i.projectId === projectId && i.flowStep === project.flow.step && (i.status === 'next' || i.status === 'waiting'));
  if (open) return null;
  const item = flowStepItem(project, todayISO());
  if (!saveItems([...items, item])) throw new Error('Impossible d’enregistrer');
  return item;
}

// --- Suppression et réouverture d'un projet ---------------------------------------------------------------

// Supprime un projet ; `mode` décide du sort de ses actions (voir applyProjectDeletion). Retour arrière si l'écriture échoue.
function deleteProject(id, mode) {
  const projects = getProjects();
  if (!projects.some((p) => p.id === id)) throw new Error('Projet introuvable');
  const items = getItems();
  const next = applyProjectDeletion(items, id, mode);
  if (!saveItems(next)) throw new Error('Impossible d’enregistrer');
  if (!saveProjects(projects.filter((p) => p.id !== id))) {
    saveItems(items);
    throw new Error('Impossible d’enregistrer');
  }
  return { removed: items.length - next.length };
}

// Rouvre un projet terminé. Un projet à cycle reprend à son étape en cours (l'étape est recréée).
function reopenProject(id) {
  const project = getProjects().find((p) => p.id === id);
  if (!project) throw new Error('Projet introuvable');
  if (project.status !== 'done') throw new Error('Ce projet n’est pas terminé');
  updateProject(id, { status: 'active', doneAt: null, ...(project.flow ? { flow: { ...project.flow, finished: false } } : {}) });
  if (project.flow) resumeFlow(id);
}

// --- Partage d'un modèle (fichier ou code) ----------------------------------------------------------------

const MAX_SHARED_TEMPLATE_BYTES = 200 * 1024;

// Lit un flux en refusant de dépasser `max` octets (protège d'un code piégé qui se décompresserait en énorme).
async function streamToBytesLimited(stream, max) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new Error('Modèle trop volumineux');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

// Texte JSON d'un modèle partagé → modèle nettoyé { name, steps, timer }. Rien n'est supposé : tout passe par cleanTemplate.
function parseSharedTemplate(text) {
  if (typeof text !== 'string') throw new Error('Ce n’est pas un modèle GTD');
  if (byteLength(text) > MAX_SHARED_TEMPLATE_BYTES) throw new Error('Modèle trop volumineux');
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error('Ce texte n’est pas un modèle GTD');
  }
  if (!isPlainObject(data) || data.app !== APP_NAME || data.kind !== 'template') throw new Error('Ce n’est pas un modèle GTD');
  if (data.schemaVersion !== DATA_SCHEMA_VERSION) throw new Error('Version de modèle inconnue');
  return cleanTemplate(data.template);
}

// Code court à copier-coller : le JSON du modèle, compressé (gzip) puis encodé en texte.
async function buildTemplateCode(template) {
  const bytes = new TextEncoder().encode(JSON.stringify(templateToShare(template)));
  if (typeof CompressionStream === 'undefined') return 'GTDM0:' + bytesToBase64(bytes);
  const gz = await streamToBytes(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')));
  return 'GTDM1:' + bytesToBase64(gz);
}

// Accepte un code (GTDM1:… / GTDM0:…) ou le JSON brut d'un fichier.
async function readSharedTemplate(input) {
  const text = String(input).trim();
  if (text.length > MAX_SHARED_TEMPLATE_BYTES * 2) throw new Error('Modèle trop volumineux');
  if (!text.startsWith('GTDM')) return parseSharedTemplate(text);
  const prefix = text.slice(0, 6);
  let bytes;
  try {
    bytes = base64ToBytes(text.slice(6).replace(/\s+/g, ''));
  } catch (e) {
    throw new Error('Code invalide');
  }
  if (prefix === 'GTDM1:') {
    if (typeof DecompressionStream === 'undefined') throw new Error('Ce navigateur ne sait pas lire ce code');
    try {
      bytes = await streamToBytesLimited(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')), MAX_SHARED_TEMPLATE_BYTES);
    } catch (e) {
      throw new Error(e.message === 'Modèle trop volumineux' ? e.message : 'Code invalide');
    }
  } else if (prefix !== 'GTDM0:') {
    throw new Error('Code invalide');
  }
  return parseSharedTemplate(new TextDecoder().decode(bytes));
}

// Nom de fichier sûr pour un modèle exporté.
function templateFileName(name) {
  const slug = String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `${slug || 'modele'}.gtd-modele.json`;
}

// Termine un projet : ses actions en cours sont terminées avec lui (sans recréer les occurrences d'une action répétée),
// et le cycle d'un projet à modèle est marqué fini. Retour arrière si l'écriture échoue.
function finishProject(id) {
  const projects = getProjects();
  const project = projects.find((p) => p.id === id);
  if (!project) throw new Error('Projet introuvable');
  const today = todayISO();
  const items = getItems();
  const finished = items.map((i) => (i.projectId === id && (i.status === 'next' || i.status === 'waiting') ? { ...i, status: 'done', doneAt: today, repeat: null } : i));
  if (!saveItems(finished)) throw new Error('Impossible d’enregistrer');
  const next = projects.map((p) => (p.id === id ? { ...p, status: 'done', doneAt: today, ...(p.flow ? { flow: { ...p.flow, finished: true } } : {}) } : p));
  if (!saveProjects(next)) {
    saveItems(items);
    throw new Error('Impossible d’enregistrer');
  }
}
