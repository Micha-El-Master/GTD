const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, item, project } = require('./helpers');

const J = (v) => JSON.stringify(v);
const TODAY = '2026-11-18'; // mercredi

const queues = (app, data) => app.run(`guidedQueues(${J({ horizons: [], settings: {}, ...data })}, '${TODAY}')`);
const plan = (app, data) => app.run(`guidedPlan(${J({ horizons: [], settings: {}, ...data })}, '${TODAY}')`);
const ids = (list) => list.map((x) => x.id || x.level);

test('boîte : du plus ancien au plus récent', () => {
  const app = createApp();
  const q = queues(app, { projects: [], items: [item({ id: 'b', status: 'inbox', createdAt: '2026-11-05T10:00:00.000Z' }), item({ id: 'a', status: 'inbox', createdAt: '2026-11-01T10:00:00.000Z' }), item({ id: 'x' })] });
  assert.deepEqual(ids(q.inbox), ['a', 'b']);
});

test('échues : seulement les actions suivantes dont l’échéance est passée, la plus ancienne d’abord, projets inactifs exclus', () => {
  const app = createApp();
  const projects = [project({ id: 'on' }), project({ id: 'off', status: 'someday' })];
  const items = [
    item({ id: 'late2', dueDate: '2026-11-10' }),
    item({ id: 'late1', dueDate: '2026-11-01', projectId: 'on' }),
    item({ id: 'today', dueDate: TODAY }),
    item({ id: 'future', dueDate: '2026-12-01' }),
    item({ id: 'none' }),
    item({ id: 'parked', dueDate: '2026-11-01', projectId: 'off' }),
    item({ id: 'waiting', status: 'waiting', waitingFor: 'X', dueDate: '2026-11-01' }),
    item({ id: 'done', status: 'done', dueDate: '2026-11-01', doneAt: '2026-11-02' }),
  ];
  assert.deepEqual(ids(queues(app, { projects, items }).overdue), ['late1', 'late2']);
});

test('projets : les projets bloqués d’abord, puis par ordre alphabétique ; terminés et mis de côté exclus', () => {
  const app = createApp();
  const projects = [project({ id: 'z', title: 'Zèbre' }), project({ id: 'a', title: 'Abeille' }), project({ id: 'stalled', title: 'Menuiserie' }), project({ id: 'off', title: 'Dormant', status: 'someday' }), project({ id: 'end', title: 'Fini', status: 'done' })];
  const items = [item({ projectId: 'z' }), item({ projectId: 'a' })];
  assert.deepEqual(ids(queues(app, { projects, items }).projects), ['stalled', 'a', 'z']);
});

test('attentes : les plus anciennes d’abord', () => {
  const app = createApp();
  const items = [
    item({ id: 'new', status: 'waiting', waitingFor: 'A', waitingSince: '2026-11-15' }),
    item({ id: 'old', status: 'waiting', waitingFor: 'B', waitingSince: '2026-10-01' }),
    item({ id: 'mid', status: 'waiting', waitingFor: 'C', waitingSince: '2026-11-01' }),
  ];
  assert.deepEqual(ids(queues(app, { projects: [], items }).waiting), ['old', 'mid', 'new']);
});

test('un jour / peut-être : seulement ceux dont la date de réexamen est arrivée', () => {
  const app = createApp();
  const items = [item({ id: 'due', status: 'someday', reviewAt: TODAY }), item({ id: 'future', status: 'someday', reviewAt: '2026-12-01' }), item({ id: 'nodate', status: 'someday', reviewAt: null }), item({ id: 'old', status: 'someday', reviewAt: '2026-10-01' })];
  assert.deepEqual(ids(queues(app, { projects: [], items }).someday), ['nodate', 'old', 'due']);
});

test('horizons : seulement ceux à relire', () => {
  const app = createApp();
  const horizons = [{ id: 'h1', level: 'areas', title: 'Santé' }, { id: 'h2', level: 'goals', title: 'Courir' }];
  const settings = { horizonReviews: { areas: '2026-11-10' } }; // domaines relus il y a 8 jours (cadence 30 j) ; objectifs jamais relus
  assert.deepEqual(ids(queues(app, { projects: [], items: [], horizons, settings }).horizons), ['goals']);
});

test('plan : étapes toujours proposées + étapes qui ont quelque chose à traiter', () => {
  const app = createApp();
  const empty = plan(app, { projects: [], items: [] });
  assert.deepEqual(empty.map((s) => s.id), ['intro', 'collect', 'finish']);
  const busy = plan(app, { projects: [project({ id: 'p' })], items: [item({ status: 'inbox' }), item({ dueDate: '2026-11-01' }), item({ status: 'waiting', waitingFor: 'X' })] });
  assert.deepEqual(busy.map((s) => [s.id, s.count]), [['intro', null], ['collect', null], ['inbox', 1], ['overdue', 1], ['projects', 1], ['waiting', 1], ['finish', null]]);
});

test('guidedNeighbor : suivant et précédent parmi les étapes proposées, null aux extrémités', () => {
  const app = createApp();
  const p = [{ id: 'intro' }, { id: 'collect' }, { id: 'overdue' }, { id: 'waiting' }, { id: 'finish' }];
  const n = (cur, dir) => app.run(`guidedNeighbor(${J(p)}, '${cur}', ${dir})`);
  assert.equal(n('intro', 1), 'collect');
  assert.equal(n('collect', 1), 'overdue', 'la boîte vide est sautée');
  assert.equal(n('overdue', 1), 'waiting');
  assert.equal(n('waiting', 1), 'finish');
  assert.equal(n('finish', 1), null);
  assert.equal(n('waiting', -1), 'overdue');
  assert.equal(n('intro', -1), null);
  // Une étape qui n'est plus proposée (vidée en cours de route) a quand même des voisins.
  assert.equal(n('projects', 1), 'waiting');
  assert.equal(n('projects', -1), 'overdue');
  assert.equal(n('inbox', 1), 'overdue');
});

test('bilan : seulement ce qui s’est passé, avec les bons pluriels', () => {
  const app = createApp();
  const lines = (stats) => app.run(`guidedSummaryLines(${J({ ...app.run('emptyGuidedStats()'), ...stats })})`);
  assert.deepEqual(lines({}), []);
  assert.deepEqual(lines({ captured: 1, done: 3, postponed: 1, deleted: 2 }), ['1 idée capturée', '3 actions terminées', '1 échéance reportée', '2 éléments supprimés']);
  assert.deepEqual(lines({ received: 2, nudged: 1, horizons: 4 }), ['2 attentes reçues', '1 relance faite', '4 horizons relus']);
  assert.deepEqual(lines({ projectsReviewed: 5, actionsAdded: 1, projectsDone: 1, projectsParked: 2, kept: 3, activated: 1 }), ['3 éléments gardés tels quels', '1 élément remis en action', '5 projets relus', '1 prochaine action ajoutée', '1 projet terminé', '2 projets mis de côté']);
  assert.deepEqual(Object.keys(app.run('emptyGuidedStats()')).length, 13);
});

test('les files se recalculent depuis les données : une action terminée quitte la file, l’annulation la rend', () => {
  const app = createApp();
  app.run(`saveItems([${J(item({ id: 'late', dueDate: '2026-11-01' }))}])`);
  const overdue = () => app.run(`guidedQueues(loadData(), '${TODAY}').overdue.map((i) => i.id)`);
  assert.deepEqual(overdue(), ['late']);
  const snap = app.store.gtd_items;
  app.run(`completeAction('late')`);
  assert.deepEqual(overdue(), []);
  app.store.gtd_items = snap; // « Annuler »
  assert.deepEqual(overdue(), ['late']);
});

test('reporter une action échue d’une semaine garde sa date de début valide', () => {
  const app = createApp();
  app.run(`saveItems([${J(item({ id: 'late', dueDate: '2026-11-10', startDate: '2026-11-08' }))}])`);
  app.run(`applyItemEdit('late', { dueDate: addDaysISO('${TODAY}', 7) })`);
  assert.deepEqual(app.run('[getItems()[0].dueDate, getItems()[0].startDate]'), ['2026-11-25', '2026-11-08']);
});

test('finishProject : termine le projet et ses actions en cours, marque le cycle fini, retour arrière si l’écriture échoue', () => {
  const app = createApp();
  app.set('gtd_projects', [project({ id: 'p1' }), project({ id: 'p2' })]);
  app.set('gtd_items', [item({ id: 'a', projectId: 'p1', repeat: { unit: 'week', every: 1 } }), item({ id: 'b', projectId: 'p1', status: 'waiting', waitingFor: 'X' }), item({ id: 'c', projectId: 'p1', status: 'done', doneAt: '2026-11-01' }), item({ id: 'd', projectId: 'p2' })]);
  app.run(`finishProject('p1')`);
  const it = Object.fromEntries(app.run('getItems()').map((i) => [i.id, i]));
  assert.deepEqual([it.a.status, it.a.repeat, it.b.status, it.c.doneAt, it.d.status], ['done', null, 'done', '2026-11-01', 'next']);
  assert.deepEqual(app.run('getProjects().map((p) => [p.id, p.status])'), [['p1', 'done'], ['p2', 'active']]);
  assert.equal(app.run('getItems().length'), 4, 'pas d’occurrence suivante créée');
  assert.throws(() => app.run(`finishProject('nope')`), /Projet introuvable/);

  const other = createApp();
  other.set('gtd_projects', [project({ id: 'p1' })]);
  other.set('gtd_items', [item({ id: 'a', projectId: 'p1' })]);
  const before = { items: other.store.gtd_items, projects: other.store.gtd_projects };
  other.run(`
    const realSet = localStorage.setItem;
    localStorage.setItem = (k, v) => { if (k === STORAGE_KEYS.PROJECTS) throw new Error('quota'); return realSet.call(localStorage, k, v); };
  `);
  assert.throws(() => other.run(`finishProject('p1')`), /enregistrer/);
  assert.equal(other.store.gtd_items, before.items, 'les actions sont restaurées');
  assert.equal(other.store.gtd_projects, before.projects);
});

test('finishProject : un projet à cycle est marqué fini', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  const { project: p } = app.run(`startFlow(getTemplates()[0].id, 'Sciences')`);
  app.run(`finishProject('${p.id}')`);
  assert.equal(app.run('getProjects()[0].flow.finished'), true);
  assert.equal(app.run('getProjects()[0].status'), 'done');
});
