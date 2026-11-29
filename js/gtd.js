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
    startDate: null, // « pas avant le » : une action suivante reste cachée jusqu'à cette date
    reviewAt: null,
    repeat: null,
    flowStep: null, // numéro de l'étape d'un cycle (projet à modèle), sinon null
    createdAt: now.toISOString(),
    doneAt: null,
  };
}

function createProject(title, { outcome = '', areaId = null, goalId = null, sequential = false } = {}, now = new Date()) {
  return {
    id: newId('p'),
    title,
    outcome,
    status: 'active',
    areaId,
    goalId,
    sequential: sequential === true, // projet « dans l'ordre » : une seule action disponible à la fois
    order: [], // ordre choisi des actions (les actions absentes de la liste suivent, par date de création)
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

// Date de début : une date valide, jamais après l'échéance.
function cleanStartDate(start, due) {
  const date = cleanDate(start);
  if (date && due && date > due) throw new Error('La date de début doit être avant l’échéance');
  return date;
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
          startDate: cleanStartDate(decision.startDate, cleanDate(decision.dueDate)),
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
  return { ...item, status: 'inbox', context: null, timeMin: null, energy: null, projectId: null, waitingFor: null, waitingSince: null, dueDate: null, startDate: null, reviewAt: null, flowStep: null, doneAt: null };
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
  const today = filters.today || todayISO();
  const activeProjects = new Set(projects.filter((p) => p.status === 'active').map((p) => p.id));
  const blocked = sequentialBlockedIds(projects, items);
  const energyIndex = filters.energy ? ENERGY_LEVELS.indexOf(filters.energy) : -1;
  return items
    .filter((i) => i.status === 'next')
    .filter((i) => !isDeferred(i, today))
    .filter((i) => !blocked.has(i.id))
    .filter((i) => !i.projectId || activeProjects.has(i.projectId))
    .filter((i) => !filters.context || i.context === filters.context)
    .filter((i) => !filters.maxMinutes || i.timeMin === null || i.timeMin <= filters.maxMinutes)
    .filter((i) => energyIndex < 0 || !i.energy || ENERGY_LEVELS.indexOf(i.energy) <= energyIndex)
    .sort(compareActions);
}

// --- Actions différées (« pas avant le ») ----------------------------------------------------------------

// Une action suivante dont la date de début n'est pas encore arrivée n'apparaît pas dans les actions disponibles.
function isDeferred(item, today) {
  return item.status === 'next' && isIsoDate(item.startDate) && item.startDate > today;
}

// Actions différées des projets actifs (ou sans projet), la plus proche en tête.
function deferredActions(items, projects, today) {
  const active = new Set(projects.filter((p) => p.status === 'active').map((p) => p.id));
  return items
    .filter((i) => isDeferred(i, today) && (!i.projectId || active.has(i.projectId)))
    .sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : compareActions(a, b)));
}

// --- Projets séquentiels (« dans l'ordre ») --------------------------------------------------------------

// Actions en cours d'un projet (suivantes et attentes), dans l'ordre choisi puis par date de création.
function projectSequenceItems(project, items) {
  const order = Array.isArray(project.order) ? project.order : [];
  const rank = (id) => {
    const at = order.indexOf(id);
    return at < 0 ? Infinity : at;
  };
  return items
    .filter((i) => i.projectId === project.id && (i.status === 'next' || i.status === 'waiting'))
    .sort((a, b) => rank(a.id) - rank(b.id) || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

// Dans un projet actif « dans l'ordre », seule la première action en cours compte : toutes les suivantes sont bloquées.
// Une attente en tête bloque donc la suite, et une première action différée aussi.
function sequentialBlockedIds(projects, items) {
  const blocked = new Set();
  for (const project of projects) {
    if (project.status !== 'active' || !project.sequential) continue;
    projectSequenceItems(project, items).slice(1).forEach((i) => blocked.add(i.id));
  }
  return blocked;
}

// Déplace un identifiant d'un cran (delta -1 = plus haut, +1 = plus bas) dans une liste ; liste inchangée en bout de course.
function reorderIds(ids, id, delta) {
  const at = ids.indexOf(id);
  const to = at + delta;
  if (at < 0 || to < 0 || to >= ids.length) return ids.slice();
  const out = ids.slice();
  [out[at], out[to]] = [out[to], out[at]];
  return out;
}

// État d'un projet « dans l'ordre » : l'action disponible, celles qui suivent, ou l'attente qui bloque.
function sequenceInfo(project, items, today) {
  const list = projectSequenceItems(project, items);
  const first = list[0] || null;
  return {
    first,
    available: first && first.status === 'next' && !isDeferred(first, today) ? first : null,
    blockedByWaiting: !!first && first.status === 'waiting' && list.length > 1,
    blockedByDate: !!first && isDeferred(first, today) && list.length > 1,
    upcoming: list.slice(1),
  };
}

// Projets actifs : sans aucune action suivante ni attente, le projet est « bloqué » (à régler à la revue).
function projectHealth(projects, items) {
  return projects
    .filter((p) => p.status === 'active')
    .map((p) => {
      const nextCount = items.filter((i) => i.projectId === p.id && i.status === 'next').length;
      const waitingCount = items.filter((i) => i.projectId === p.id && i.status === 'waiting').length;
      // Une action différée est une prochaine action : le projet n'est pas « bloqué ».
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
  if ('startDate' in patch) {
    next.startDate = cleanDate(patch.startDate);
    if (next.startDate && next.status !== 'next') throw new Error('La date de début ne s’applique qu’aux actions suivantes');
  }
  if (next.startDate && next.dueDate && next.startDate > next.dueDate) throw new Error('La date de début doit être avant l’échéance');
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
    if (next.repeat && Number.isInteger(next.flowStep)) throw new Error('Une étape de cycle ne peut pas se répéter');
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
  if ('sequential' in patch) {
    if (typeof patch.sequential !== 'boolean') throw new Error('Choix « dans l’ordre » invalide');
    next.sequential = patch.sequential;
  }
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
  const dueDate = nextOccurrence(item.dueDate || today, item.repeat, today);
  // « Pas avant le » garde le même écart avec l'échéance (sans échéance d'origine : il coïncide avec la nouvelle).
  const lead = item.startDate && item.dueDate ? daysBetween(item.startDate, item.dueDate) : 0;
  const next = {
    ...item,
    id: newId('i'),
    dueDate,
    startDate: item.startDate ? addDaysISO(dueDate, -lead) : null,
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

// --- Cycles (projets à modèle) -----------------------------------------------------------------------
// Un modèle décrit des étapes ordonnées. Chaque étape est une action ou une attente ; elle peut poser une question
// à la fin (« même partie ? », « bons résultats ? ») dont chaque réponse renvoie vers une étape, ou termine le projet.
// Un délai facultatif court de la fin d'une étape à la fin d'une autre (ex. 3 jours entre la réception de l'audio et l'envoi du résumé).

const STEP_KINDS = ['action', 'waiting'];
const MAX_STEPS = 30;
const OPTION_COUNTS = ['', 'round', 'part']; // la réponse compte pour : rien, un nouveau tour, une nouvelle partie
const COUNT_LABELS = { '': 'rien de particulier', round: 'un nouveau tour', part: 'une nouvelle partie' };

function cleanSteps(steps) {
  if (!Array.isArray(steps) || steps.length < 1) throw new Error('Un modèle a besoin d’au moins une étape');
  if (steps.length > MAX_STEPS) throw new Error(`Un modèle ne peut pas dépasser ${MAX_STEPS} étapes`);
  return steps.map((step, i) => {
    const n = i + 1;
    if (!isPlainObject(step)) throw new Error(`Étape ${n} invalide`);
    const title = cleanText(step.title, 200);
    if (!title) throw new Error(`L’étape ${n} n’a pas de titre`);
    if (!STEP_KINDS.includes(step.kind)) throw new Error(`Étape ${n} : type inconnu`);
    const out = { title, kind: step.kind, waitingFor: null, ask: null };
    if (step.kind === 'waiting') {
      out.waitingFor = cleanText(step.waitingFor, 80);
      if (!out.waitingFor) throw new Error(`Étape ${n} : indiquez ce que vous attendez`);
    }
    if (step.ask) {
      if (!isPlainObject(step.ask)) throw new Error(`Étape ${n} : question invalide`);
      const question = cleanText(step.ask.question, 200);
      if (!question) throw new Error(`Étape ${n} : la question est vide`);
      const options = Array.isArray(step.ask.options) ? step.ask.options : [];
      if (options.length < 2 || options.length > 4) throw new Error(`Étape ${n} : une question a deux à quatre réponses`);
      const cleanOptions = options.map((o, j) => {
        if (!isPlainObject(o)) throw new Error(`Étape ${n} : réponse ${j + 1} invalide`);
        const label = cleanText(o.label, 80);
        if (!label) throw new Error(`Étape ${n} : la réponse ${j + 1} n’a pas de texte`);
        const goto = o.goto === 'end' ? 'end' : o.goto;
        if (goto !== 'end' && !(Number.isInteger(goto) && goto >= 0 && goto < steps.length)) throw new Error(`Étape ${n} : la réponse « ${label} » mène à une étape qui n’existe pas`);
        const count = o.count === undefined || o.count === null ? '' : o.count;
        if (!OPTION_COUNTS.includes(count)) throw new Error(`Étape ${n} : comptage inconnu`);
        return { label, goto, count };
      });
      const result = step.ask.result ? { label: cleanText(step.ask.result.label, 40) || 'Résultat' } : null;
      out.ask = { question, options: cleanOptions, result };
    }
    return out;
  });
}

function cleanTimer(timer, total) {
  if (timer === null || timer === undefined) return null;
  if (!isPlainObject(timer)) throw new Error('Délai invalide');
  const { from, to, days } = timer;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to >= total || from >= to) throw new Error('Le délai doit aller d’une étape vers une étape suivante');
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('Le délai doit être de 1 à 365 jours');
  return { from, to, days };
}

// Valide et normalise un modèle : { name, steps, timer }.
function cleanTemplate(template) {
  if (!isPlainObject(template)) throw new Error('Modèle invalide');
  const name = cleanText(template.name, 80);
  if (!name) throw new Error('Le modèle a besoin d’un nom');
  const steps = cleanSteps(template.steps);
  return { name, steps, timer: cleanTimer(template.timer, steps.length) };
}

// Modèles fournis : c'est la bibliothèque de l'application. Pour en ajouter un, ajoutez une entrée ci-dessous avec une `key` unique
// et stable (elle sert à reconnaître « déjà ajouté » et « nouveau »). L'utilisateur l'ajoute à ses modèles quand il veut ;
// ce qu'il ajoute est une copie, modifiable et supprimable.
function builtinTemplates() {
  return [
    {
      key: 'enseignement-continu', // identifiant stable : ne jamais le changer une fois publié
      name: 'Enseignement continu',
      description: 'Recevoir un audio, l’écouter, prendre des notes et envoyer un résumé en 3 jours ; puis un nouveau tour, ou le test, les résultats et la partie suivante.',
      steps: [
        { title: 'Recevoir l’audio', kind: 'waiting', waitingFor: 'l’audio de l’enseignement', ask: null },
        { title: 'Écouter l’audio', kind: 'action', ask: null },
        { title: 'Prendre des notes', kind: 'action', ask: null },
        {
          title: 'Faire le résumé et l’envoyer',
          kind: 'action',
          ask: {
            question: 'Continue-t-on avec la même partie de l’enseignement ?',
            options: [
              { label: 'Oui, même partie : j’attends le prochain audio', goto: 0, count: 'round' },
              { label: 'Non, la partie est terminée : je prépare le test', goto: 4, count: '' },
            ],
            result: null,
          },
        },
        { title: 'Me préparer au test', kind: 'action', ask: null },
        { title: 'Passer le test', kind: 'action', ask: null },
        {
          title: 'Obtenir les résultats',
          kind: 'waiting',
          waitingFor: 'les résultats du test',
          ask: {
            question: 'Les résultats sont-ils bons ?',
            options: [
              { label: 'Oui : partie suivante', goto: 0, count: 'part' },
              { label: 'Non : me préparer à nouveau', goto: 4, count: '' },
            ],
            result: { label: 'Note obtenue' },
          },
        },
      ],
      timer: { from: 0, to: 3, days: 3 },
    },
  ];
}

// Valide l'état d'un projet à cycle (vient d'un import : rien n'est supposé).
function cleanFlow(flow) {
  if (!isPlainObject(flow)) throw new Error('Cycle invalide');
  const template = cleanTemplate({ name: flow.name, steps: flow.steps, timer: flow.timer });
  const pos = (v) => Number.isInteger(v) && v >= 1 && v <= 100000;
  if (!Number.isInteger(flow.step) || flow.step < 0 || flow.step >= template.steps.length) throw new Error('Étape de cycle invalide');
  if (!pos(flow.part) || !pos(flow.round)) throw new Error('Numéro de partie ou de tour invalide');
  const dateOrNull = (d) => (d === null || d === undefined ? null : isIsoDate(d) ? d : (() => { throw new Error('Date de cycle invalide'); })());
  if (typeof flow.finished !== 'boolean') throw new Error('Cycle invalide');
  const results = Array.isArray(flow.results) ? flow.results : [];
  const cycles = Array.isArray(flow.cycles) ? flow.cycles : [];
  if (results.length > 500 || cycles.length > 500) throw new Error('Historique de cycle trop long');
  return {
    ...template,
    step: flow.step,
    part: flow.part,
    round: flow.round,
    clockStart: dateOrNull(flow.clockStart),
    deadline: dateOrNull(flow.deadline),
    finished: flow.finished,
    results: results.map((r) => {
      if (!isPlainObject(r) || !pos(r.part) || !isIsoDate(r.date) || typeof r.value !== 'string' || r.value.length > 80) throw new Error('Résultat invalide');
      return { part: r.part, date: r.date, value: r.value };
    }),
    cycles: cycles.map((c) => {
      if (!isPlainObject(c) || !pos(c.part) || !pos(c.round) || !isIsoDate(c.start) || !isIsoDate(c.end) || !Number.isInteger(c.days) || c.days < 0 || typeof c.onTime !== 'boolean') throw new Error('Historique de cycle invalide');
      return { part: c.part, round: c.round, start: c.start, end: c.end, days: c.days, onTime: c.onTime };
    }),
  };
}

// L'élément (action ou attente) qui représente l'étape en cours. Pendant le délai, il porte l'échéance du cycle.
function flowStepItem(project, today) {
  const flow = project.flow;
  const step = flow.steps[flow.step];
  const item = { ...createItem(step.title), status: step.kind === 'waiting' ? 'waiting' : 'next', projectId: project.id, flowStep: flow.step };
  if (step.kind === 'waiting') {
    item.waitingFor = step.waitingFor;
    item.waitingSince = today;
  }
  if (flow.timer && flow.deadline && flow.step > flow.timer.from && flow.step <= flow.timer.to) item.dueDate = flow.deadline;
  return item;
}

// Crée un projet à cycle depuis un modèle : le projet et l'élément de sa première étape.
function createFlowProject(template, title, today) {
  const t = cleanTemplate(template);
  const projectTitle = cleanText(title);
  if (!projectTitle) throw new Error('Un nom de projet est requis');
  const project = {
    ...createProject(projectTitle),
    flow: { ...t, step: 0, part: 1, round: 1, clockStart: null, deadline: null, finished: false, results: [], cycles: [] },
  };
  return { project, item: flowStepItem(project, today) };
}

// Termine l'étape en cours. `answer` = { option, result } si l'étape pose une question.
// Retourne { project (mis à jour), nextItem (étape suivante ou null), done (le projet est terminé) }.
function completeFlowStep(project, item, answer, today) {
  const flow = project.flow;
  if (!flow || flow.finished) throw new Error('Ce projet n’a pas de cycle en cours');
  if (item.flowStep !== flow.step) throw new Error('Cette étape n’est plus l’étape en cours');
  const step = flow.steps[flow.step];
  const next = { ...flow, results: [...flow.results], cycles: [...flow.cycles] };

  // Horloge : elle démarre à la fin de l'étape de départ et s'arrête à la fin de l'étape d'arrivée.
  if (flow.timer && flow.step === flow.timer.from) {
    next.clockStart = today;
    next.deadline = addDaysISO(today, flow.timer.days);
  }
  if (flow.timer && flow.step === flow.timer.to && flow.clockStart) {
    const days = daysBetween(flow.clockStart, today);
    next.cycles.push({ part: flow.part, round: flow.round, start: flow.clockStart, end: today, days, onTime: days <= flow.timer.days });
    if (next.cycles.length > 500) next.cycles.shift();
    next.clockStart = null;
    next.deadline = null;
  }

  let target;
  if (step.ask) {
    // Aucune réponse n'est jamais interprétée comme « la première » : Number(null) et Number('') valent 0.
    const raw = answer ? answer.option : undefined;
    const index = raw === undefined || raw === null || raw === '' ? -1 : Number(raw);
    const option = Number.isInteger(index) ? step.ask.options[index] : undefined;
    if (!option) throw new Error('Choisissez une réponse');
    if (step.ask.result) {
      const value = cleanText(answer.result, 80);
      if (value) {
        next.results.push({ part: flow.part, date: today, value });
        if (next.results.length > 500) next.results.shift();
      }
    }
    target = option.goto;
    if (option.count === 'round') next.round = flow.round + 1;
    else if (option.count === 'part') {
      next.part = flow.part + 1;
      next.round = 1;
    }
  } else {
    target = flow.step + 1 >= flow.steps.length ? 'end' : flow.step + 1;
  }

  // Revenir au départ (ou avant) remet l'horloge à zéro.
  if (target !== 'end' && flow.timer && target <= flow.timer.from) {
    next.clockStart = null;
    next.deadline = null;
  }
  if (target === 'end') {
    next.finished = true;
    return { project: { ...project, flow: next, status: 'done', doneAt: today }, nextItem: null, done: true };
  }
  next.step = target;
  const updated = { ...project, flow: next };
  return { project: updated, nextItem: flowStepItem(updated, today), done: false };
}

// Résumé d'un projet à cycle pour l'affichage.
function flowSummary(flow, today) {
  return {
    label: `Partie ${flow.part} · tour ${flow.round}`,
    step: flow.step + 1,
    total: flow.steps.length,
    stepTitle: flow.steps[flow.step].title,
    deadline: flow.deadline,
    daysLeft: flow.deadline ? daysBetween(today, flow.deadline) : null,
    cycles: flow.cycles.length,
    onTime: flow.cycles.filter((c) => c.onTime).length,
    results: flow.results,
    finished: flow.finished,
  };
}

// Jours restants avant l'échéance d'une étape de cycle : « J-2 », « aujourd'hui », null si ce n'est pas une étape à échéance.
function daysLeftLabel(item, today) {
  if (!Number.isInteger(item.flowStep) || !item.dueDate || item.status === 'done') return null;
  const n = daysBetween(today, item.dueDate);
  if (n < 0) return null; // déjà signalé « échu »
  return n === 0 ? 'aujourd’hui' : n === 1 ? 'demain' : `J-${n}`;
}

// --- Suppression d'un projet -----------------------------------------------------------------------------
// Une action ne peut pas pointer vers un projet supprimé : on décide de leur sort.
//  - 'all'    : le projet et toutes ses actions sont supprimés
//  - 'detach' : les actions restent, sans projet (les terminées restent dans l'historique)
//  - 'inbox'  : les actions en cours repassent dans la boîte pour être clarifiées ; les terminées restent dans l'historique
const DELETE_MODES = ['all', 'detach', 'inbox'];

function applyProjectDeletion(items, projectId, mode) {
  if (!DELETE_MODES.includes(mode)) throw new Error('Choix de suppression inconnu');
  const out = [];
  for (const item of items) {
    if (item.projectId !== projectId) {
      out.push(item);
      continue;
    }
    if (mode === 'all') continue;
    const inProgress = item.status === 'next' || item.status === 'waiting' || item.status === 'someday';
    out.push(mode === 'inbox' && inProgress ? sendBackToInbox(item) : { ...item, projectId: null, flowStep: null });
  }
  return out;
}

// Ce qu'un projet contient : actions en cours, terminées, autres (référence).
function projectContents(items, projectId) {
  const mine = items.filter((i) => i.projectId === projectId);
  const open = mine.filter((i) => i.status === 'next' || i.status === 'waiting' || i.status === 'someday').length;
  const done = mine.filter((i) => i.status === 'done').length;
  return { open, done, other: mine.length - open - done, total: mine.length };
}

// --- Bibliothèque, duplication, partage de modèles -----------------------------------------------------

const MAX_LIBRARY_KEY = 60;

// État de chaque modèle fourni : déjà ajouté (par sa clé, ou par son nom pour les copies d'avant la bibliothèque)
// et nouveau (jamais vu, pas encore ajouté).
function libraryStatus(entries, templates, seen) {
  return entries.map((e) => {
    const added = templates.some((t) => t.libraryKey === e.key || (!t.libraryKey && t.name === e.name));
    return { ...e, added, isNew: !added && !seen.includes(e.key) };
  });
}

// Brouillon d'un nouveau modèle copié d'un existant : mêmes étapes, nom « Copie de … », sans identifiant ni lien avec la bibliothèque.
function duplicateDraft(template) {
  const copy = JSON.parse(JSON.stringify({ name: template.name, steps: template.steps, timer: template.timer || null }));
  copy.name = `Copie de ${template.name}`.slice(0, 80);
  return copy;
}

// Enveloppe d'un modèle partagé (fichier ou code). Seuls le nom, les étapes et le délai voyagent : ni identifiant, ni données personnelles.
function templateToShare(template) {
  return { app: APP_NAME, kind: 'template', schemaVersion: DATA_SCHEMA_VERSION, template: cleanTemplate(template) };
}

// --- Recherche globale -----------------------------------------------------------------------------------
// Insensible à la casse et aux accents ; tous les mots saisis doivent être présents (dans n'importe quel champ).

const SEARCH_MIN_CHARS = 2;
const SEARCH_MAX_RESULTS = 200;
const SEARCH_MAX_TERMS = 6;

// Ordre et intitulés des groupes de résultats.
const SEARCH_GROUPS = [
  { id: 'next', label: 'Actions' },
  { id: 'waiting', label: 'En attente' },
  { id: 'inbox', label: 'Boîte de réception' },
  { id: 'someday', label: 'Un jour / peut-être' },
  { id: 'reference', label: 'Référence' },
  { id: 'project', label: 'Projets' },
  { id: 'horizon', label: 'Horizons' },
  { id: 'template', label: 'Modèles' },
  { id: 'done', label: 'Terminées' },
];

function foldChar(ch) {
  return ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function foldText(text) {
  let out = '';
  for (const ch of String(text)) out += foldChar(ch);
  return out;
}

// Texte « plié » (sans accents, en minuscules) et, pour chaque caractère plié, sa position dans le texte d'origine.
function foldWithMap(text) {
  const source = String(text);
  const map = [];
  let folded = '';
  let at = 0;
  for (const ch of source) {
    const f = foldChar(ch);
    for (let k = 0; k < f.length; k++) map.push(at);
    folded += f;
    at += ch.length;
  }
  map.push(source.length);
  return { folded, map };
}

function searchTerms(query) {
  const seen = new Set();
  return foldText(query).split(/\s+/).filter((t) => t && !seen.has(t) && seen.add(t)).slice(0, SEARCH_MAX_TERMS);
}

// Plages [début, fin) du texte d'origine qui contiennent l'un des mots, fusionnées et triées.
function findMatchRanges(text, terms) {
  const { folded, map } = foldWithMap(text);
  const raw = [];
  for (const term of terms) {
    if (!term) continue;
    let from = 0;
    for (;;) {
      const at = folded.indexOf(term, from);
      if (at < 0) break;
      raw.push([map[at], map[at + term.length]]);
      from = at + term.length;
    }
  }
  raw.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [];
  for (const r of raw) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

// Extrait court autour de la première occurrence, avec des points de suspension aux bords coupés.
function searchSnippet(text, terms, radius = 60) {
  const source = String(text || '').replace(/\s+/g, ' ').trim();
  if (source.length <= radius * 2) return source;
  const ranges = findMatchRanges(source, terms);
  const first = ranges.length ? ranges[0][0] : 0;
  const start = Math.max(0, first - radius);
  const end = Math.min(source.length, first + radius);
  return `${start > 0 ? '…' : ''}${source.slice(start, end).trim()}${end < source.length ? '…' : ''}`;
}

// Cherche dans les actions, projets, horizons et modèles. Retourne les résultats classés (groupe, puis pertinence).
// data : { items, projects, horizons, templates } ; options : { includeDone (défaut vrai), limit }.
function searchData(data, query, options = {}) {
  const terms = searchTerms(query);
  if (!terms.length || String(query).trim().length < SEARCH_MIN_CHARS) return { terms, results: [], total: 0 };
  const { items = [], projects = [], horizons = [], templates = [] } = data;
  const includeDone = options.includeDone !== false;
  const limit = options.limit || SEARCH_MAX_RESULTS;
  const projectTitle = Object.fromEntries(projects.map((p) => [p.id, p.title]));
  const horizonTitle = Object.fromEntries(horizons.map((h) => [h.id, h.title]));

  // fields : [[texte, poids], …]. Un résultat doit contenir tous les mots ; le score récompense les mots du titre.
  const rank = (fields, createdAt) => {
    const folded = fields.map(([text, weight]) => [foldText(text || ''), weight]);
    let score = 0;
    for (const term of terms) {
      let best = 0;
      for (const [text, weight] of folded) if (text.includes(term) && weight > best) best = weight;
      if (!best) return null; // un mot manque : pas un résultat
      score += best;
    }
    const title = folded[0][0];
    if (terms.every((t) => title.includes(t))) score += 5;
    if (title.startsWith(terms[0])) score += 3;
    return { score, createdAt: createdAt || '' };
  };

  const results = [];
  for (const i of items) {
    if (i.status === 'done' && !includeDone) continue;
    const r = rank([[i.title, 10], [i.notes, 3], [i.context, 2], [i.waitingFor, 2], [projectTitle[i.projectId], 2]], i.createdAt);
    if (r) results.push({ kind: 'item', group: i.status, id: i.id, title: i.title, notes: i.notes || '', context: i.context || '', project: projectTitle[i.projectId] || '', waitingFor: i.waitingFor || '', status: i.status, ...r });
  }
  for (const p of projects) {
    const r = rank([[p.title, 10], [p.outcome, 3], [horizonTitle[p.areaId], 2], [horizonTitle[p.goalId], 2]], p.createdAt);
    if (r) results.push({ kind: 'project', group: 'project', id: p.id, title: p.title, notes: p.outcome || '', status: p.status, ...r });
  }
  for (const h of horizons) {
    const meta = HORIZONS.find((x) => x.level === h.level);
    const r = rank([[h.title, 10], [h.notes, 3], [meta ? meta.label : '', 2]], h.createdAt);
    if (r) results.push({ kind: 'horizon', group: 'horizon', id: h.id, title: h.title, notes: h.notes || '', level: meta ? meta.label : '', ...r });
  }
  for (const t of templates) {
    const r = rank([[t.name, 10], [(t.steps || []).map((s) => s.title).join(' '), 3]], t.createdAt);
    if (r) results.push({ kind: 'template', group: 'template', id: t.id, title: t.name, notes: (t.steps || []).map((s) => s.title).join(' · '), ...r });
  }

  const order = Object.fromEntries(SEARCH_GROUPS.map((g, n) => [g.id, n]));
  results.sort((a, b) => (order[a.group] ?? 99) - (order[b.group] ?? 99) || b.score - a.score || (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return { terms, results: results.slice(0, limit), total: results.length };
}

// --- Capture en rafale et dictée -------------------------------------------------------------------------

const MAX_CAPTURE_LINES = 100;

// Texte collé ou dicté → un titre par ligne. Les puces et numéros d'une liste (« - », « • », « 1. », « [ ] », « ☐ »…) sont retirés.
function splitCaptureLines(text) {
  const marker = /^\s*(?:[-*•‣◦–—]|\d{1,3}[.)]|\[[ xX]?\]|[☐☑☒□])\s+/;
  const out = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(marker, '').trim().replace(/\s+/g, ' ');
    if (line) out.push(line.slice(0, MAX_TITLE));
  }
  return out;
}

// Ajoute une phrase dictée à la saisie en cours : sur une nouvelle ligne, avec une majuscule initiale.
function appendTranscript(current, transcript) {
  const phrase = String(transcript || '').trim().replace(/\s+/g, ' ');
  const before = String(current || '').replace(/\s+$/, '');
  if (!phrase) return before;
  const text = phrase.charAt(0).toUpperCase() + phrase.slice(1);
  return before ? `${before}\n${text}` : text;
}

// --- Revue guidée pas à pas ------------------------------------------------------------------------------
// Les files à traiter sont toujours calculées depuis les données : après chaque décision (ou une annulation), elles se mettent à jour.

const GUIDED_STAGES = [
  { id: 'intro', label: 'Préparation' },
  { id: 'collect', label: 'Rassembler le vrac' },
  { id: 'inbox', label: 'Boîte de réception' },
  { id: 'overdue', label: 'Actions échues' },
  { id: 'projects', label: 'Projets' },
  { id: 'waiting', label: 'En attente' },
  { id: 'someday', label: 'Un jour / peut-être' },
  { id: 'horizons', label: 'Horizons' },
  { id: 'finish', label: 'Bilan' },
];
const GUIDED_ALWAYS = ['intro', 'collect', 'finish']; // étapes toujours proposées, même sans élément à traiter

function byOldest(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Éléments à voir à chaque étape. Les projets bloqués passent d'abord ; les attentes les plus anciennes aussi.
function guidedQueues(data, today) {
  const { items, projects, horizons = [], settings = {} } = data;
  const activeIds = new Set(projects.filter((p) => p.status === 'active').map((p) => p.id));
  const inOpenProject = (i) => !i.projectId || activeIds.has(i.projectId);
  const health = projectHealth(projects, items);
  return {
    inbox: items.filter((i) => i.status === 'inbox').sort((a, b) => byOldest(a.createdAt, b.createdAt)),
    overdue: items.filter((i) => i.status === 'next' && i.dueDate && i.dueDate < today && inOpenProject(i)).sort((a, b) => byOldest(a.dueDate, b.dueDate)),
    projects: health
      .slice()
      .sort((a, b) => Number(b.stalled) - Number(a.stalled) || a.project.title.localeCompare(b.project.title, 'fr'))
      .map((h) => h.project),
    waiting: items.filter((i) => i.status === 'waiting' && inOpenProject(i)).sort((a, b) => byOldest(a.waitingSince || '', b.waitingSince || '')),
    someday: somedayDue(items, today).sort((a, b) => byOldest(a.reviewAt || '', b.reviewAt || '')),
    horizons: horizonsStatus(horizons, settings, today).filter((h) => h.due),
  };
}

// Étapes proposées maintenant : celles qui ont quelque chose à traiter, plus l'introduction, la collecte et le bilan.
function guidedPlan(data, today) {
  const queues = guidedQueues(data, today);
  return GUIDED_STAGES
    .map((stage) => ({ ...stage, count: GUIDED_ALWAYS.includes(stage.id) ? null : queues[stage.id].length }))
    .filter((stage) => GUIDED_ALWAYS.includes(stage.id) || stage.count > 0);
}

// Étape suivante (dir = 1) ou précédente (dir = -1) parmi les étapes proposées, dans l'ordre de la méthode. null aux extrémités.
function guidedNeighbor(plan, currentId, dir) {
  const offered = plan.map((s) => s.id);
  const order = GUIDED_STAGES.map((s) => s.id);
  for (let i = order.indexOf(currentId) + dir; i >= 0 && i < order.length; i += dir) {
    if (offered.includes(order[i])) return order[i];
  }
  return null;
}

function emptyGuidedStats() {
  return { captured: 0, done: 0, postponed: 0, deleted: 0, kept: 0, activated: 0, received: 0, nudged: 0, projectsReviewed: 0, actionsAdded: 0, projectsDone: 0, projectsParked: 0, horizons: 0 };
}

// Phrases du bilan : seulement ce qui s'est passé.
function guidedSummaryLines(stats) {
  const n = (v, one, many) => `${v} ${v > 1 ? many : one}`;
  const lines = [
    [stats.captured, (v) => `${n(v, 'idée capturée', 'idées capturées')}`],
    [stats.done, (v) => `${n(v, 'action terminée', 'actions terminées')}`],
    [stats.postponed, (v) => `${n(v, 'échéance reportée', 'échéances reportées')}`],
    [stats.deleted, (v) => `${n(v, 'élément supprimé', 'éléments supprimés')}`],
    [stats.kept, (v) => `${n(v, 'élément gardé tel quel', 'éléments gardés tels quels')}`],
    [stats.activated, (v) => `${n(v, 'élément remis en action', 'éléments remis en action')}`],
    [stats.received, (v) => `${n(v, 'attente reçue', 'attentes reçues')}`],
    [stats.nudged, (v) => `${n(v, 'relance faite', 'relances faites')}`],
    [stats.projectsReviewed, (v) => `${n(v, 'projet relu', 'projets relus')}`],
    [stats.actionsAdded, (v) => `${n(v, 'prochaine action ajoutée', 'prochaines actions ajoutées')}`],
    [stats.projectsDone, (v) => `${n(v, 'projet terminé', 'projets terminés')}`],
    [stats.projectsParked, (v) => `${n(v, 'projet mis de côté', 'projets mis de côté')}`],
    [stats.horizons, (v) => `${n(v, 'horizon relu', 'horizons relus')}`],
  ];
  return lines.filter(([v]) => v > 0).map(([v, f]) => f(v));
}
