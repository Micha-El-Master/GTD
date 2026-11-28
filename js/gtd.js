// Logique GTD pure (sans accès au navigateur ni au stockage) : testable avec `node --test`.
// Les dates sont des chaînes AAAA-MM-JJ ; les helpers de date vivent dans storage.js.

const ITEM_STATUSES = ['inbox', 'next', 'waiting', 'someday', 'reference', 'done'];
const PROJECT_STATUSES = ['active', 'someday', 'done'];
const ENERGY_LEVELS = ['low', 'medium', 'high'];
const ENERGY_LABELS = { low: 'Énergie basse', medium: 'Énergie moyenne', high: 'Énergie haute' };
const MAX_TITLE = 500;
const SOMEDAY_REVIEW_DAYS = 30;
const WAITING_STALE_DAYS = 14;
const REVIEW_EVERY_DAYS = 7;

// Horizons de focus (David Allen). Piste d'atterrissage = actions, horizon 1 = projets (gérés à part).
const HORIZONS = [
  { level: 'areas', n: 2, label: 'Domaines de responsabilité', hint: 'Les rôles et domaines à entretenir : famille, santé, travail, finances, maison…', everyDays: 30 },
  { level: 'goals', n: 3, label: 'Objectifs à 1-2 ans', hint: 'Ce que vous voulez avoir accompli d’ici un à deux ans.', everyDays: 90 },
  { level: 'vision', n: 4, label: 'Vision à 3-5 ans', hint: 'À quoi ressemble votre vie quand tout va bien, dans trois à cinq ans ?', everyDays: 365 },
  { level: 'purpose', n: 5, label: 'Raison d’être et principes', hint: 'Pourquoi vous faites ce que vous faites, et les valeurs qui guident vos choix.', everyDays: 365 },
];
const HORIZON_LEVELS = HORIZONS.map((h) => h.level);

let idCounter = 0;
function newId(prefix) {
  idCounter += 1;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function createItem(title, now = new Date()) {
  return {
    id: newId('i'),
    title,
    notes: '',
    status: 'inbox',
    context: null,
    timeMin: null,
    energy: null,
    projectId: null,
    waitingFor: null,
    waitingSince: null,
    dueDate: null,
    reviewAt: null,
    repeat: null,
    createdAt: now.toISOString(),
    doneAt: null,
  };
}

function createProject(title, { outcome = '', areaId = null, goalId = null } = {}, now = new Date()) {
  return {
    id: newId('p'),
    title,
    outcome,
    status: 'active',
    areaId,
    goalId,
    createdAt: now.toISOString(),
    doneAt: null,
  };
}

function createHorizonEntry(level, title, notes = '', now = new Date()) {
  if (!HORIZON_LEVELS.includes(level)) throw new Error('Horizon inconnu');
  const t = typeof title === 'string' ? title.trim().slice(0, MAX_TITLE) : '';
  if (!t) throw new Error('Un titre est requis');
  return { id: newId('h'), level, title: t, notes: String(notes || '').slice(0, 2000), createdAt: now.toISOString() };
}

function cleanText(value, max = MAX_TITLE) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';
}

function cleanContext(value) {
  const t = cleanText(value, 40);
  return t || null;
}

function cleanMinutes(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 1440) throw new Error('Durée invalide');
  return n;
}

function cleanEnergy(value) {
  if (value === null || value === undefined || value === '') return null;
  if (!ENERGY_LEVELS.includes(value)) throw new Error('Énergie invalide');
  return value;
}

function cleanNotes(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') throw new Error('Notes invalides');
  return value.trim().slice(0, 5000);
}

// Répétition : null, ou { unit: 'day' | 'week' | 'month' | 'year', every: 1 à 365 }.
const REPEAT_UNITS = ['day', 'week', 'month', 'year'];
const REPEAT_LABELS = {
  day: ['chaque jour', (n) => `tous les ${n} jours`],
  week: ['chaque semaine', (n) => `toutes les ${n} semaines`],
  month: ['chaque mois', (n) => `tous les ${n} mois`],
  year: ['chaque année', (n) => `tous les ${n} ans`],
};

function cleanRepeat(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'object' || !REPEAT_UNITS.includes(value.unit)) throw new Error('Répétition invalide');
  const every = Number(value.every === undefined ? 1 : value.every);
  if (!Number.isInteger(every) || every < 1 || every > 365) throw new Error('Répétition invalide');
  return { unit: value.unit, every };
}

function repeatLabel(repeat) {
  if (!repeat || !REPEAT_LABELS[repeat.unit]) return '';
  const [single, many] = REPEAT_LABELS[repeat.unit];
  return repeat.every === 1 ? single : many(repeat.every);
}

function cleanDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (!isIsoDate(value)) throw new Error('Date invalide');
  return value;
}

// Applique une décision de clarification à un élément de la boîte de réception.
// Retourne { item } (élément mis à jour), { remove: true } (corbeille) et éventuellement { project } (à créer).
// decision.type : trash | reference | someday | done | next | waiting | project
function clarify(item, decision, today, projects = []) {
  if (!decision || typeof decision !== 'object' || typeof decision.type !== 'string') throw new Error('Décision invalide');
  const base = { ...item };
  const retitled = cleanText(decision.title);
  if (retitled) base.title = retitled;

  const projectId = decision.projectId || null;
  if (projectId && !projects.some((p) => p.id === projectId && p.status !== 'done')) throw new Error('Projet introuvable');

  switch (decision.type) {
    case 'trash':
      return { remove: true };
    case 'reference':
      return { item: { ...base, status: 'reference' } };
    case 'someday':
      return { item: { ...base, status: 'someday', reviewAt: cleanDate(decision.reviewAt) || addDaysISO(today, SOMEDAY_REVIEW_DAYS) } };
    case 'done':
      return { item: { ...base, status: 'done', doneAt: today } };
    case 'next':
      return {
        item: {
          ...base,
          status: 'next',
          projectId,
          context: cleanContext(decision.context),
          timeMin: cleanMinutes(decision.timeMin),
          energy: cleanEnergy(decision.energy),
          dueDate: cleanDate(decision.dueDate),
        },
      };
    case 'waiting': {
      const who = cleanText(decision.waitingFor, 80);
      if (!who) throw new Error('Indiquez qui vous attendez');
      return { item: { ...base, status: 'waiting', projectId, waitingFor: who, waitingSince: today, dueDate: cleanDate(decision.dueDate) } };
    }
    case 'project': {
      const nextTitle = cleanText(decision.nextAction);
      if (!nextTitle) throw new Error('Une première action suivante est requise');
      const project = createProject(cleanText(decision.projectTitle) || base.title, {
        outcome: cleanText(decision.outcome, 1000),
        areaId: decision.areaId || null,
        goalId: decision.goalId || null,
      });
      return {
        project,
        item: {
          ...base,
          title: nextTitle,
          status: 'next',
          projectId: project.id,
          context: cleanContext(decision.context),
          timeMin: cleanMinutes(decision.timeMin),
          energy: cleanEnergy(decision.energy),
        },
      };
    }
    default:
      throw new Error('Décision inconnue');
  }
}

function completeItem(item, today) {
  return { ...item, status: 'done', doneAt: today };
}

// Remet un élément dans la boîte de réception pour le clarifier à nouveau.
function sendBackToInbox(item) {
  return { ...item, status: 'inbox', context: null, timeMin: null, energy: null, projectId: null, waitingFor: null, waitingSince: null, dueDate: null, reviewAt: null, doneAt: null };
}

// Tri : les actions avec échéance d'abord (la plus proche en tête), puis les plus anciennes. Aucune priorité automatique.
function compareActions(a, b) {
  if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  if (a.dueDate && !b.dueDate) return -1;
  if (!a.dueDate && b.dueDate) return 1;
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

// Actions suivantes disponibles maintenant. Une action sans durée ou sans énergie renseignée n'est jamais masquée.
// filters : { context, maxMinutes, energy } (énergie disponible : on garde les actions qui demandent au plus ce niveau).
function filterNextActions(items, projects, filters = {}) {
  const activeProjects = new Set(projects.filter((p) => p.status === 'active').map((p) => p.id));
  const energyIndex = filters.energy ? ENERGY_LEVELS.indexOf(filters.energy) : -1;
  return items
    .filter((i) => i.status === 'next')
    .filter((i) => !i.projectId || activeProjects.has(i.projectId))
    .filter((i) => !filters.context || i.context === filters.context)
    .filter((i) => !filters.maxMinutes || i.timeMin === null || i.timeMin <= filters.maxMinutes)
    .filter((i) => energyIndex < 0 || !i.energy || ENERGY_LEVELS.indexOf(i.energy) <= energyIndex)
    .sort(compareActions);
}

// Projets actifs : sans aucune action suivante ni attente, le projet est « bloqué » (à régler à la revue).
function projectHealth(projects, items) {
  return projects
    .filter((p) => p.status === 'active')
    .map((p) => {
      const nextCount = items.filter((i) => i.projectId === p.id && i.status === 'next').length;
      const waitingCount = items.filter((i) => i.projectId === p.id && i.status === 'waiting').length;
      return { project: p, nextCount, waitingCount, stalled: nextCount === 0 && waitingCount === 0 };
    });
}

function staleWaiting(items, today, days = WAITING_STALE_DAYS) {
  return items.filter((i) => i.status === 'waiting' && i.waitingSince && daysBetween(i.waitingSince, today) >= days);
}

function somedayDue(items, today) {
  return items.filter((i) => i.status === 'someday' && (!i.reviewAt || i.reviewAt <= today));
}

function overdueActions(items, today) {
  return items.filter((i) => (i.status === 'next' || i.status === 'waiting') && i.dueDate && i.dueDate < today);
}

// État de chaque horizon : nombre d'entrées, jours depuis la dernière revue, et si une revue est due.
function horizonsStatus(horizons, settings, today) {
  const reviewed = (settings && settings.horizonReviews) || {};
  return HORIZONS.map((meta) => {
    const count = horizons.filter((h) => h.level === meta.level).length;
    const last = isIsoDate(reviewed[meta.level]) ? reviewed[meta.level] : null;
    const daysSince = last ? daysBetween(last, today) : null;
    return { ...meta, count, last, daysSince, empty: count === 0, due: count > 0 && (last === null || daysSince >= meta.everyDays) };
  });
}

function summarize(data, today) {
  const { items, projects, horizons = [], settings = {}, reviews = [] } = data;
  const health = projectHealth(projects, items);
  return {
    inbox: items.filter((i) => i.status === 'inbox').length,
    next: filterNextActions(items, projects).length,
    waiting: items.filter((i) => i.status === 'waiting').length,
    waitingStale: staleWaiting(items, today).length,
    someday: items.filter((i) => i.status === 'someday').length,
    somedayDue: somedayDue(items, today).length,
    projectsActive: health.length,
    projectsStalled: health.filter((h) => h.stalled).length,
    overdue: overdueActions(items, today).length,
    horizonsDue: horizonsStatus(horizons, settings, today).filter((h) => h.due).length,
    reviewDue: reviewDue(reviews, today),
    lastReview: lastReviewDate(reviews),
    reviewStreak: reviewStreak(reviews, today),
    doneThisWeek: doneStats(items, today).thisWeek,
  };
}

// --- Revue hebdomadaire -------------------------------------------------------------------------

function lastReviewDate(reviews) {
  const valid = reviews.filter(isIsoDate).sort();
  return valid.length ? valid[valid.length - 1] : null;
}

function reviewDue(reviews, today) {
  const last = lastReviewDate(reviews);
  return last === null || daysBetween(last, today) >= REVIEW_EVERY_DAYS;
}

function mondayISO(iso) {
  return isoOf(mondayOf(new Date(iso + 'T12:00:00')));
}

// Série = semaines consécutives (lun-dim) avec au moins une revue. La semaine en cours ne casse jamais la série.
function reviewStreak(reviews, today) {
  const weeks = new Set(reviews.filter(isIsoDate).map(mondayISO));
  let cursor = mondayISO(today);
  if (!weeks.has(cursor)) cursor = addDaysISO(cursor, -7);
  let streak = 0;
  while (weeks.has(cursor)) {
    streak++;
    cursor = addDaysISO(cursor, -7);
  }
  return streak;
}

// Étapes de la revue, avec le nombre d'éléments à traiter. `manual` = étape à cocher soi-même.
function buildReview(data, today) {
  const { items, projects, horizons = [], settings = {} } = data;
  const stalled = projectHealth(projects, items).filter((h) => h.stalled).length;
  const horizonsDue = horizonsStatus(horizons, settings, today).filter((h) => h.due).length;
  const steps = [
    { id: 'collect', label: 'Rassembler le vrac', hint: 'Notez dans la boîte tout ce qui traîne encore : papiers, mails, idées, engagements.', manual: true, count: 0, href: null },
    { id: 'inbox', label: 'Vider la boîte de réception', hint: 'Clarifiez chaque élément jusqu’à ce que la boîte soit vide.', count: items.filter((i) => i.status === 'inbox').length, href: 'inbox.html' },
    { id: 'actions', label: 'Revoir les actions suivantes', hint: 'Terminez, supprimez ou reportez ce qui est échu ou obsolète.', count: overdueActions(items, today).filter((i) => i.status === 'next').length, href: 'actions.html' },
    { id: 'projects', label: 'Revoir les projets', hint: 'Chaque projet actif doit avoir une prochaine action.', count: stalled, href: 'projects.html' },
    { id: 'waiting', label: 'Relancer les « en attente »', hint: `Au-delà de ${WAITING_STALE_DAYS} jours, relancez ou abandonnez.`, count: staleWaiting(items, today).length, href: 'lists.html?tab=waiting' },
    { id: 'someday', label: 'Parcourir « un jour / peut-être »', hint: 'Activez ce qui est mûr, reportez ou supprimez le reste.', count: somedayDue(items, today).length, href: 'lists.html?tab=someday' },
    { id: 'horizons', label: 'Relire vos horizons', hint: 'Domaines, objectifs, vision : toujours justes ?', count: horizonsDue, href: 'horizons.html' },
  ];
  const withState = steps.map((s) => ({ ...s, ok: s.manual ? null : s.count === 0 }));
  return { steps: withState, ready: withState.every((s) => s.manual || s.ok) };
}

// --- Édition -------------------------------------------------------------------------------------

// Applique des modifications à un élément. Seuls les champs présents dans `patch` changent ; tout est validé.
function editItem(item, patch, projects = []) {
  const next = { ...item };
  if ('title' in patch) {
    const t = cleanText(patch.title);
    if (!t) throw new Error('Un titre est requis');
    next.title = t;
  }
  if ('notes' in patch) next.notes = cleanNotes(patch.notes);
  if ('context' in patch) next.context = cleanContext(patch.context);
  if ('timeMin' in patch) next.timeMin = cleanMinutes(patch.timeMin);
  if ('energy' in patch) next.energy = cleanEnergy(patch.energy);
  if ('dueDate' in patch) next.dueDate = cleanDate(patch.dueDate);
  if ('reviewAt' in patch) next.reviewAt = cleanDate(patch.reviewAt);
  if ('projectId' in patch) {
    const id = patch.projectId || null;
    if (id && !projects.some((p) => p.id === id && p.status !== 'done')) throw new Error('Projet introuvable');
    next.projectId = id;
  }
  if ('waitingFor' in patch) {
    const who = cleanText(patch.waitingFor, 80);
    if (item.status === 'waiting' && !who) throw new Error('Indiquez qui vous attendez');
    next.waitingFor = who || null;
  }
  if ('repeat' in patch) {
    next.repeat = cleanRepeat(patch.repeat);
    if (next.repeat && next.status !== 'next') throw new Error('La répétition ne s’applique qu’aux actions suivantes');
  }
  return next;
}

// Modifie un projet : titre, résultat voulu, rattachement à un domaine (horizon « areas ») et à un objectif (« goals »).
function editProject(project, patch, horizons = []) {
  const next = { ...project };
  if ('title' in patch) {
    const t = cleanText(patch.title);
    if (!t) throw new Error('Un titre est requis');
    next.title = t;
  }
  if ('outcome' in patch) next.outcome = cleanText(patch.outcome, 1000);
  const link = (field, level) => {
    if (!(field in patch)) return;
    const id = patch[field] || null;
    if (id && !horizons.some((h) => h.id === id && h.level === level)) throw new Error('Horizon introuvable');
    next[field] = id;
  };
  link('areaId', 'areas');
  link('goalId', 'goals');
  return next;
}

// --- Récurrence ----------------------------------------------------------------------------------

// Prochaine échéance strictement après `today`, calculée depuis la date de base (sans dérive : jamais d'addition en chaîne).
function nextOccurrence(base, repeat, today) {
  const at = (k) => {
    if (repeat.unit === 'day') return addDaysISO(base, k * repeat.every);
    if (repeat.unit === 'week') return addDaysISO(base, k * 7 * repeat.every);
    if (repeat.unit === 'month') return addMonthsISO(base, k * repeat.every);
    return addMonthsISO(base, k * 12 * repeat.every);
  };
  let k = 1;
  let date = at(k);
  while (date <= today && k < 100000) {
    k++;
    date = at(k);
  }
  return date;
}

// Termine une action ; si elle se répète, renvoie aussi l'occurrence suivante (nouvel élément, mêmes réglages).
function completeWithRepeat(item, today) {
  const done = { ...item, status: 'done', doneAt: today, repeat: null };
  if (item.status !== 'next' || !item.repeat) return { done, next: null };
  const next = {
    ...item,
    id: newId('i'),
    dueDate: nextOccurrence(item.dueDate || today, item.repeat, today),
    createdAt: new Date().toISOString(),
    doneAt: null,
  };
  return { done, next };
}

// --- Historique ----------------------------------------------------------------------------------

function doneItems(items) {
  return items.filter((i) => i.status === 'done').sort((a, b) => ((b.doneAt || '') < (a.doneAt || '') ? -1 : (b.doneAt || '') > (a.doneAt || '') ? 1 : 0));
}

function doneStats(items, today) {
  const monday = mondayISO(today);
  const lastMonday = addDaysISO(monday, -7);
  const done = items.filter((i) => i.status === 'done' && isIsoDate(i.doneAt));
  return {
    total: done.length,
    thisWeek: done.filter((i) => i.doneAt >= monday).length,
    lastWeek: done.filter((i) => i.doneAt >= lastMonday && i.doneAt < monday).length,
  };
}

// Éléments terminés groupés par jour, du plus récent au plus ancien.
function groupDoneByDate(items) {
  const groups = [];
  for (const item of doneItems(items)) {
    const date = isIsoDate(item.doneAt) ? item.doneAt : '';
    const last = groups[groups.length - 1];
    if (last && last.date === date) last.items.push(item);
    else groups.push({ date, items: [item] });
  }
  return groups;
}

function staleDone(items, today, days = 90) {
  const limit = addDaysISO(today, -days);
  return items.filter((i) => i.status === 'done' && isIsoDate(i.doneAt) && i.doneAt < limit);
}
