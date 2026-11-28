const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, item, project } = require('./helpers');

const TODAY = '2026-11-18'; // mercredi

test('clarify : corbeille, référence, fait', () => {
  const app = createApp();
  const i = item({ status: 'inbox' });
  app.set('x', '');
  const run = (d, projects = []) => app.run(`clarify(${JSON.stringify(i)}, ${JSON.stringify(d)}, '${TODAY}', ${JSON.stringify(projects)})`);
  assert.deepEqual(run({ type: 'trash' }), { remove: true });
  assert.equal(run({ type: 'reference' }).item.status, 'reference');
  const done = run({ type: 'done' }).item;
  assert.equal(done.status, 'done');
  assert.equal(done.doneAt, TODAY);
});

test('clarify : un jour/peut-être programme une date de réexamen à 30 jours', () => {
  const app = createApp();
  const i = item({ status: 'inbox' });
  const r = app.run(`clarify(${JSON.stringify(i)}, { type: 'someday' }, '${TODAY}')`);
  assert.equal(r.item.status, 'someday');
  assert.equal(r.item.reviewAt, '2026-12-18');
});

test('clarify : action suivante nettoie et valide les champs', () => {
  const app = createApp();
  const i = item({ status: 'inbox' });
  const r = app.run(`clarify(${JSON.stringify(i)}, { type: 'next', title: '  Appeler   le plombier ', context: '@téléphone', timeMin: '15', energy: 'low', dueDate: '2026-11-20' }, '${TODAY}')`);
  assert.equal(r.item.title, 'Appeler le plombier');
  assert.equal(r.item.status, 'next');
  assert.equal(r.item.timeMin, 15);
  assert.equal(r.item.energy, 'low');
  assert.throws(() => app.run(`clarify(${JSON.stringify(i)}, { type: 'next', timeMin: 0 }, '${TODAY}')`), /Durée invalide/);
  assert.throws(() => app.run(`clarify(${JSON.stringify(i)}, { type: 'next', energy: 'extreme' }, '${TODAY}')`), /Énergie invalide/);
  assert.throws(() => app.run(`clarify(${JSON.stringify(i)}, { type: 'next', dueDate: '2026-02-31' }, '${TODAY}')`), /Date invalide/);
  assert.throws(() => app.run(`clarify(${JSON.stringify(i)}, { type: 'next', projectId: 'inconnu' }, '${TODAY}', [])`), /Projet introuvable/);
});

test('clarify : en attente exige un nom et date le début de l’attente', () => {
  const app = createApp();
  const i = item({ status: 'inbox' });
  assert.throws(() => app.run(`clarify(${JSON.stringify(i)}, { type: 'waiting' }, '${TODAY}')`), /qui vous attendez/);
  const r = app.run(`clarify(${JSON.stringify(i)}, { type: 'waiting', waitingFor: 'Marie' }, '${TODAY}')`);
  assert.equal(r.item.status, 'waiting');
  assert.equal(r.item.waitingFor, 'Marie');
  assert.equal(r.item.waitingSince, TODAY);
});

test('clarify : plusieurs étapes = un projet + une première action suivante', () => {
  const app = createApp();
  const i = item({ status: 'inbox', title: 'Organiser le déménagement' });
  assert.throws(() => app.run(`clarify(${JSON.stringify(i)}, { type: 'project' }, '${TODAY}')`), /première action/);
  const r = app.run(`clarify(${JSON.stringify(i)}, { type: 'project', nextAction: 'Demander trois devis', outcome: 'Installé dans le nouvel appartement' }, '${TODAY}')`);
  assert.equal(r.project.title, 'Organiser le déménagement');
  assert.equal(r.project.status, 'active');
  assert.equal(r.item.title, 'Demander trois devis');
  assert.equal(r.item.status, 'next');
  assert.equal(r.item.projectId, r.project.id);
});

test('filterNextActions : contexte, durée, énergie, projets inactifs masqués', () => {
  const app = createApp();
  const active = project({ id: 'pa' });
  const parked = project({ id: 'pz', status: 'someday' });
  const items = [
    item({ id: 'a', context: '@maison', timeMin: 10, energy: 'low' }),
    item({ id: 'b', context: '@maison', timeMin: 60, energy: 'high' }),
    item({ id: 'c', context: '@bureau' }), // sans durée ni énergie : jamais masquée par ces filtres
    item({ id: 'd', projectId: 'pa' }),
    item({ id: 'e', projectId: 'pz' }), // projet en « un jour » : masquée
    item({ id: 'f', status: 'waiting' }),
  ];
  const ids = (filters) => app.run(`filterNextActions(${JSON.stringify(items)}, ${JSON.stringify([active, parked])}, ${JSON.stringify(filters)}).map(i => i.id).sort()`);
  assert.deepEqual(ids({}), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids({ context: '@maison' }), ['a', 'b']);
  assert.deepEqual(ids({ maxMinutes: 15 }), ['a', 'c', 'd']);
  assert.deepEqual(ids({ energy: 'low' }), ['a', 'c', 'd']);
  assert.deepEqual(ids({ energy: 'medium', maxMinutes: 30, context: '@maison' }), ['a']);
});

test('filterNextActions : échéances d’abord, puis les plus anciennes', () => {
  const app = createApp();
  const items = [
    item({ id: 'old', createdAt: '2026-10-01T00:00:00.000Z' }),
    item({ id: 'new', createdAt: '2026-11-10T00:00:00.000Z' }),
    item({ id: 'late', dueDate: '2026-11-25' }),
    item({ id: 'soon', dueDate: '2026-11-19' }),
  ];
  const order = app.run(`filterNextActions(${JSON.stringify(items)}, [], {}).map(i => i.id)`);
  assert.deepEqual(order, ['soon', 'late', 'old', 'new']);
});

test('projectHealth : un projet actif sans action suivante ni attente est bloqué', () => {
  const app = createApp();
  const projects = [project({ id: 'p1' }), project({ id: 'p2' }), project({ id: 'p3' }), project({ id: 'p4', status: 'done' })];
  const items = [item({ projectId: 'p1' }), item({ projectId: 'p2', status: 'waiting' }), item({ projectId: 'p3', status: 'done' })];
  const health = app.run(`projectHealth(${JSON.stringify(projects)}, ${JSON.stringify(items)}).map(h => [h.project.id, h.stalled])`);
  assert.deepEqual(health, [['p1', false], ['p2', false], ['p3', true]]);
});

test('en attente : « ancien » à partir de 14 jours ; un jour/peut-être : date de réexamen atteinte', () => {
  const app = createApp();
  const items = [
    item({ id: 'w1', status: 'waiting', waitingSince: '2026-11-04' }),
    item({ id: 'w2', status: 'waiting', waitingSince: '2026-11-05' }),
    item({ id: 's1', status: 'someday', reviewAt: '2026-11-18' }),
    item({ id: 's2', status: 'someday', reviewAt: '2026-11-19' }),
    item({ id: 's3', status: 'someday', reviewAt: null }),
  ];
  assert.deepEqual(app.run(`staleWaiting(${JSON.stringify(items)}, '${TODAY}').map(i => i.id)`), ['w1']);
  assert.deepEqual(app.run(`somedayDue(${JSON.stringify(items)}, '${TODAY}').map(i => i.id)`), ['s1', 's3']);
});

test('horizons : vide, due (jamais revu ou trop ancien), à jour', () => {
  const app = createApp();
  const horizons = [
    { id: 'h1', level: 'areas', title: 'Santé' },
    { id: 'h2', level: 'goals', title: 'Courir un 10 km' },
    { id: 'h3', level: 'vision', title: 'Vivre à la campagne' },
  ];
  const settings = { horizonReviews: { areas: '2026-11-01', goals: '2026-07-01' } };
  const st = app.run(`horizonsStatus(${JSON.stringify(horizons)}, ${JSON.stringify(settings)}, '${TODAY}').map(h => [h.level, h.count, h.empty, h.due])`);
  assert.deepEqual(st, [['areas', 1, false, false], ['goals', 1, false, true], ['vision', 1, false, true], ['purpose', 0, true, false]]);
});

test('série de revues : semaines consécutives, la semaine en cours ne casse pas la série', () => {
  const app = createApp();
  const streak = (reviews) => app.run(`reviewStreak(${JSON.stringify(reviews)}, '${TODAY}')`);
  assert.equal(streak([]), 0);
  assert.equal(streak(['2026-11-16']), 1); // cette semaine
  assert.equal(streak(['2026-11-10']), 1); // semaine dernière seulement : série intacte
  assert.equal(streak(['2026-11-10', '2026-11-03', '2026-10-27']), 3);
  assert.equal(streak(['2026-11-10', '2026-10-27']), 1); // semaine du 3 novembre manquée
  assert.equal(streak(['2026-11-02']), 0); // il y a deux semaines : cassée
});

test('revue due après 7 jours sans revue', () => {
  const app = createApp();
  assert.equal(app.run(`reviewDue([], '${TODAY}')`), true);
  assert.equal(app.run(`reviewDue(['2026-11-12'], '${TODAY}')`), false);
  assert.equal(app.run(`reviewDue(['2026-11-11'], '${TODAY}')`), true);
});

test('buildReview : compte ce qui reste à traiter et dit si la revue est prête', () => {
  const app = createApp();
  const data = {
    items: [item({ status: 'inbox' }), item({ status: 'next', dueDate: '2026-11-10' })],
    projects: [project({ id: 'p1' })],
    horizons: [],
    settings: {},
  };
  const review = app.run(`buildReview(${JSON.stringify(data)}, '${TODAY}')`);
  const byId = Object.fromEntries(review.steps.map((s) => [s.id, s]));
  assert.equal(byId.inbox.count, 1);
  assert.equal(byId.actions.count, 1);
  assert.equal(byId.projects.count, 1);
  assert.equal(byId.collect.ok, null);
  assert.equal(review.ready, false);
  const clean = app.run(`buildReview({ items: [], projects: [], horizons: [], settings: {} }, '${TODAY}')`);
  assert.equal(clean.ready, true);
});

test('sendBackToInbox remet l’élément à zéro', () => {
  const app = createApp();
  const i = item({ context: '@maison', timeMin: 5, projectId: 'p1', dueDate: '2026-11-20' });
  const back = app.run(`sendBackToInbox(${JSON.stringify(i)})`);
  assert.equal(back.status, 'inbox');
  assert.equal(back.context, null);
  assert.equal(back.projectId, null);
  assert.equal(back.dueDate, null);
});
