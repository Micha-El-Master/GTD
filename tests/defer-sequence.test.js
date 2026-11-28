const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, item, project } = require('./helpers');

const J = (v) => JSON.stringify(v);
const TODAY = '2026-11-18'; // mercredi

const ids = (app, expr) => app.run(`${expr}.map((i) => i.id)`);

// --- Date de début ---------------------------------------------------------------------------------------

test('une action différée est cachée jusqu’à sa date, puis apparaît le jour même', () => {
  const app = createApp();
  const items = [
    item({ id: 'now' }),
    item({ id: 'future', startDate: '2026-11-19' }),
    item({ id: 'today', startDate: TODAY }),
    item({ id: 'past', startDate: '2026-11-01' }),
  ];
  const avail = (today) => app.run(`filterNextActions(${J(items)}, [], { today: '${today}' }).map((i) => i.id).sort()`);
  assert.deepEqual(avail(TODAY), ['now', 'past', 'today']);
  assert.deepEqual(avail('2026-11-19'), ['future', 'now', 'past', 'today']);
  assert.deepEqual(app.run(`filterNextActions(${J(items)}, []).map((i) => i.id).sort()`), ['now', 'past', 'today'], 'sans date fournie : aujourd’hui');
});

test('isDeferred : seulement les actions suivantes, jamais les terminées ni les attentes', () => {
  const app = createApp();
  const d = (i) => app.run(`isDeferred(${J(i)}, '${TODAY}')`);
  assert.equal(d(item({ startDate: '2026-12-01' })), true);
  assert.equal(d(item({ startDate: TODAY })), false);
  assert.equal(d(item({ startDate: null })), false);
  assert.equal(d(item({ startDate: '2026-12-01', status: 'done' })), false);
  assert.equal(d(item({ startDate: '2026-12-01', status: 'waiting' })), false);
});

test('deferredActions : la plus proche en tête, projets inactifs exclus', () => {
  const app = createApp();
  const projects = [project({ id: 'on' }), project({ id: 'off', status: 'someday' })];
  const items = [
    item({ id: 'b', startDate: '2026-12-20' }),
    item({ id: 'a', startDate: '2026-11-25' }),
    item({ id: 'c', startDate: '2026-11-25', projectId: 'on' }),
    item({ id: 'hidden', startDate: '2026-11-25', projectId: 'off' }),
    item({ id: 'available' }),
  ];
  assert.deepEqual(app.run(`deferredActions(${J(items)}, ${J(projects)}, '${TODAY}').map((i) => i.id)`).slice(0, 2).sort(), ['a', 'c']);
  assert.equal(app.run(`deferredActions(${J(items)}, ${J(projects)}, '${TODAY}').map((i) => i.id)`).at(-1), 'b');
  assert.ok(!app.run(`deferredActions(${J(items)}, ${J(projects)}, '${TODAY}').some((i) => i.id === 'hidden')`));
});

test('editItem : date de début validée (date réelle, avant l’échéance, actions suivantes seulement)', () => {
  const app = createApp();
  const n = item();
  assert.equal(app.run(`editItem(${J(n)}, { startDate: '2026-12-01' }, []).startDate`), '2026-12-01');
  assert.equal(app.run(`editItem(${J(item({ startDate: '2026-12-01' }))}, { startDate: '' }, []).startDate`), null);
  assert.throws(() => app.run(`editItem(${J(n)}, { startDate: '2026-02-31' }, [])`), /Date invalide/);
  assert.throws(() => app.run(`editItem(${J(item({ dueDate: '2026-12-01' }))}, { startDate: '2026-12-02' }, [])`), /avant l’échéance/);
  assert.doesNotThrow(() => app.run(`editItem(${J(item({ dueDate: '2026-12-01' }))}, { startDate: '2026-12-01' }, [])`));
  // Avancer l'échéance avant une date de début existante est aussi refusé.
  assert.throws(() => app.run(`editItem(${J(item({ startDate: '2026-12-10' }))}, { dueDate: '2026-12-05' }, [])`), /avant l’échéance/);
  assert.throws(() => app.run(`editItem(${J(item({ status: 'waiting', waitingFor: 'X' }))}, { startDate: '2026-12-01' }, [])`), /actions suivantes/);
});

test('clarification : une action suivante peut être différée', () => {
  const app = createApp();
  const i = item({ status: 'inbox' });
  const r = app.run(`clarify(${J(i)}, { type: 'next', startDate: '2026-12-15', dueDate: '2026-12-20' }, '${TODAY}')`);
  assert.deepEqual([r.item.startDate, r.item.dueDate], ['2026-12-15', '2026-12-20']);
  assert.throws(() => app.run(`clarify(${J(i)}, { type: 'next', startDate: '2026-12-25', dueDate: '2026-12-20' }, '${TODAY}')`), /avant l’échéance/);
  assert.throws(() => app.run(`clarify(${J(i)}, { type: 'next', startDate: 'demain' }, '${TODAY}')`), /Date invalide/);
  assert.equal(app.run(`clarify(${J(i)}, { type: 'next' }, '${TODAY}').item.startDate`), null);
});

test('addNextAction : date de début acceptée et validée', () => {
  const app = createApp();
  const a = app.run(`addNextAction('Plus tard', { startDate: '2026-12-01' })`);
  assert.equal(a.startDate, '2026-12-01');
  assert.throws(() => app.run(`addNextAction('X', { startDate: '2026-12-09', dueDate: '2026-12-01' })`), /avant l’échéance/);
});

test('renvoyer dans la boîte efface la date de début', () => {
  const app = createApp();
  assert.equal(app.run(`sendBackToInbox(${J(item({ startDate: '2026-12-01' }))}).startDate`), null);
});

test('une action différée ne bloque pas le projet et ne compte pas dans les actions disponibles', () => {
  const app = createApp();
  const projects = [project({ id: 'p1' })];
  const items = [item({ projectId: 'p1', startDate: '2026-12-15' })];
  const h = app.run(`projectHealth(${J(projects)}, ${J(items)})[0]`);
  assert.deepEqual([h.nextCount, h.stalled], [1, false]);
  assert.equal(app.run(`summarize({ items: ${J(items)}, projects: ${J(projects)} }, '${TODAY}').next`), 0);
});

test('récurrence : la date de début garde le même écart avec l’échéance', () => {
  const app = createApp();
  const weekly = item({ dueDate: '2026-11-20', startDate: '2026-11-16', repeat: { unit: 'week', every: 1 } });
  const r = app.run(`completeWithRepeat(${J(weekly)}, '${TODAY}')`);
  assert.deepEqual([r.next.dueDate, r.next.startDate], ['2026-11-27', '2026-11-23']);
  const monthly = item({ dueDate: '2026-11-30', startDate: '2026-11-25', repeat: { unit: 'month', every: 1 } });
  const m = app.run(`completeWithRepeat(${J(monthly)}, '${TODAY}')`);
  assert.deepEqual([m.next.dueDate, m.next.startDate], ['2026-12-30', '2026-12-25']);
  const noDue = item({ startDate: '2026-11-18', repeat: { unit: 'day', every: 3 } });
  const n = app.run(`completeWithRepeat(${J(noDue)}, '${TODAY}')`);
  assert.deepEqual([n.next.dueDate, n.next.startDate], ['2026-11-21', '2026-11-21']);
  const plain = app.run(`completeWithRepeat(${J(item({ dueDate: '2026-11-20', repeat: { unit: 'week', every: 1 } }))}, '${TODAY}')`);
  assert.equal(plain.next.startDate, null);
});

test('import / export : date de début conservée, incohérente refusée, anciennes sauvegardes acceptées', () => {
  const app = createApp();
  app.run(`addNextAction('Différée', { startDate: '2026-12-01', dueDate: '2026-12-10' })`);
  const good = app.run('collectExportData()');
  const other = createApp();
  other.run(`importData(${J(J(good))})`);
  assert.equal(other.run('getItems()[0].startDate'), '2026-12-01');
  const bad = (mutate, re) => {
    const copy = JSON.parse(J(good));
    mutate(copy);
    assert.throws(() => createApp().run(`importData(${J(J(copy))})`), re);
  };
  bad((d) => (d.items[0].startDate = '2026-02-31'), /Date invalide/);
  bad((d) => (d.items[0].startDate = '2026-12-20'), /avant l’échéance/);
  const old = JSON.parse(J(good));
  delete old.items[0].startDate;
  assert.doesNotThrow(() => createApp().run(`importData(${J(J(old))})`));
});

// --- Projets séquentiels ---------------------------------------------------------------------------------

const seq = (extra = {}) => project({ id: 'p1', sequential: true, ...extra });
const step = (id, createdAt, extra = {}) => item({ id, projectId: 'p1', createdAt, ...extra });

test('un projet « dans l’ordre » n’offre que sa première action, par date de création', () => {
  const app = createApp();
  const items = [step('c', '2026-11-03T10:00:00.000Z'), step('a', '2026-11-01T10:00:00.000Z'), step('b', '2026-11-02T10:00:00.000Z'), item({ id: 'free' })];
  assert.deepEqual(app.run(`filterNextActions(${J(items)}, ${J([seq()])}).map((i) => i.id).sort()`), ['a', 'free']);
  // Un projet en parallèle les offre toutes.
  assert.deepEqual(app.run(`filterNextActions(${J(items)}, ${J([project({ id: 'p1' })])}).map((i) => i.id).sort()`), ['a', 'b', 'c', 'free']);
});

test('l’ordre choisi (project.order) prime sur la date de création ; les absentes suivent', () => {
  const app = createApp();
  const items = [step('a', '2026-11-01T10:00:00.000Z'), step('b', '2026-11-02T10:00:00.000Z'), step('c', '2026-11-03T10:00:00.000Z')];
  const order = (o) => app.run(`projectSequenceItems(${J(seq({ order: o }))}, ${J(items)}).map((i) => i.id)`);
  assert.deepEqual(order([]), ['a', 'b', 'c']);
  assert.deepEqual(order(['c', 'a', 'b']), ['c', 'a', 'b']);
  assert.deepEqual(order(['b']), ['b', 'a', 'c']);
  assert.deepEqual(order(['fantome', 'c']), ['c', 'a', 'b'], 'les identifiants disparus sont ignorés');
});

test('une attente en tête bloque la suite ; une première action différée aussi', () => {
  const app = createApp();
  const waiting = [step('w', '2026-11-01T10:00:00.000Z', { status: 'waiting', waitingFor: 'Marie' }), step('b', '2026-11-02T10:00:00.000Z')];
  assert.deepEqual(app.run(`filterNextActions(${J(waiting)}, ${J([seq()])}).map((i) => i.id)`), []);
  const info = app.run(`sequenceInfo(${J(seq())}, ${J(waiting)}, '${TODAY}')`);
  assert.deepEqual([info.blockedByWaiting, info.available, info.upcoming.map((i) => i.id)], [true, null, ['b']]);

  const deferred = [step('a', '2026-11-01T10:00:00.000Z', { startDate: '2026-12-01' }), step('b', '2026-11-02T10:00:00.000Z')];
  assert.deepEqual(app.run(`filterNextActions(${J(deferred)}, ${J([seq()])}).map((i) => i.id)`), []);
  assert.equal(app.run(`sequenceInfo(${J(seq())}, ${J(deferred)}, '${TODAY}').blockedByDate`), true);
});

test('projet séquentiel inactif ou terminé : ses actions ne sont pas filtrées par l’ordre', () => {
  const app = createApp();
  const items = [step('a', '2026-11-01T10:00:00.000Z'), step('b', '2026-11-02T10:00:00.000Z')];
  assert.deepEqual(app.run(`sequentialBlockedIds(${J([seq({ status: 'someday' })])}, ${J(items)}).size`), 0);
});

test('terminer la première action débloque la suivante et le signale', () => {
  const app = createApp();
  app.set('gtd_projects', [seq()]);
  app.set('gtd_items', [step('a', '2026-11-01T10:00:00.000Z', { title: 'Première' }), step('b', '2026-11-02T10:00:00.000Z', { title: 'Deuxième' }), step('c', '2026-11-03T10:00:00.000Z', { title: 'Troisième' })]);
  assert.deepEqual(ids(app, 'filterNextActions(getItems(), getProjects())'), ['a']);
  const r = app.run(`completeAction('a')`);
  assert.equal(r.unlocked.id, 'b');
  assert.deepEqual(ids(app, 'filterNextActions(getItems(), getProjects())'), ['b']);
  assert.equal(app.run(`completeAction('b')`).unlocked.id, 'c');
  assert.equal(app.run(`completeAction('c')`).unlocked, null, 'plus rien à débloquer');
});

test('terminer une action hors de l’ordre est permis et ne débloque rien de plus', () => {
  const app = createApp();
  app.set('gtd_projects', [seq()]);
  app.set('gtd_items', [step('a', '2026-11-01T10:00:00.000Z'), step('b', '2026-11-02T10:00:00.000Z')]);
  const r = app.run(`completeAction('b')`);
  assert.equal(r.unlocked.id, 'a', 'la première reste la première');
  assert.deepEqual(ids(app, 'filterNextActions(getItems(), getProjects())'), ['a']);
});

test('terminer l’attente qui bloquait débloque la suivante (si elle est une action)', () => {
  const app = createApp();
  app.set('gtd_projects', [seq()]);
  app.set('gtd_items', [step('w', '2026-11-01T10:00:00.000Z', { status: 'waiting', waitingFor: 'Marie' }), step('b', '2026-11-02T10:00:00.000Z')]);
  assert.equal(app.run(`completeAction('w')`).unlocked.id, 'b');
});

test('un projet en parallèle ne signale rien à débloquer', () => {
  const app = createApp();
  app.set('gtd_projects', [project({ id: 'p1' })]);
  app.set('gtd_items', [step('a', '2026-11-01T10:00:00.000Z'), step('b', '2026-11-02T10:00:00.000Z')]);
  assert.equal(app.run(`completeAction('a')`).unlocked, null);
});

test('reorderIds : monter, descendre, bouts de liste, identifiant inconnu', () => {
  const app = createApp();
  const r = (list, id, d) => app.run(`reorderIds(${J(list)}, '${id}', ${d})`);
  assert.deepEqual(r(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
  assert.deepEqual(r(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
  assert.deepEqual(r(['a', 'b', 'c'], 'a', -1), ['a', 'b', 'c']);
  assert.deepEqual(r(['a', 'b', 'c'], 'c', 1), ['a', 'b', 'c']);
  assert.deepEqual(r(['a', 'b', 'c'], 'z', 1), ['a', 'b', 'c']);
});

test('moveInProject : l’ordre enregistré change l’action disponible', () => {
  const app = createApp();
  app.set('gtd_projects', [seq()]);
  app.set('gtd_items', [step('a', '2026-11-01T10:00:00.000Z'), step('b', '2026-11-02T10:00:00.000Z'), step('c', '2026-11-03T10:00:00.000Z'), step('done', '2026-11-04T10:00:00.000Z', { status: 'done', doneAt: '2026-11-05' })]);
  assert.deepEqual(app.run(`moveInProject('p1', 'c', -1)`), ['a', 'c', 'b']);
  assert.deepEqual(app.run(`moveInProject('p1', 'c', -1)`), ['c', 'a', 'b']);
  assert.deepEqual(ids(app, 'filterNextActions(getItems(), getProjects())'), ['c']);
  assert.deepEqual(app.run(`moveInProject('p1', 'c', -1)`), ['c', 'a', 'b'], 'déjà en tête : rien ne change');
  assert.ok(!app.run('getProjects()[0].order.includes("done")'), 'les actions terminées ne sont pas dans l’ordre');
  assert.throws(() => app.run(`moveInProject('p1', 'done', 1)`), /introuvable dans ce projet/);
  assert.throws(() => app.run(`moveInProject('nope', 'a', 1)`), /Projet introuvable/);
});

test('une nouvelle action s’ajoute en dernier, même après un ordre choisi', () => {
  const app = createApp();
  const p = app.run(`addProject('Rénovation', { sequential: true })`);
  const a = app.run(`addNextAction('Un', { projectId: '${p.id}' })`);
  const b = app.run(`addNextAction('Deux', { projectId: '${p.id}' })`);
  app.run(`moveInProject('${p.id}', '${b.id}', -1)`);
  const c = app.run(`addNextAction('Trois', { projectId: '${p.id}' })`);
  assert.deepEqual(app.run(`projectSequenceItems(getProjects()[0], getItems()).map((i) => i.title)`), ['Deux', 'Un', 'Trois']);
  assert.ok(a.id && c.id);
});

test('addProject / editProject : « dans l’ordre » par défaut désactivé, validé', () => {
  const app = createApp();
  assert.equal(app.run(`addProject('Parallèle').sequential`), false);
  const p = app.run(`addProject('Ordonné', { sequential: true })`);
  assert.equal(p.sequential, true);
  assert.equal(app.run(`editProject(${J(p)}, { sequential: false }, []).sequential`), false);
  assert.throws(() => app.run(`editProject(${J(p)}, { sequential: 'oui' }, [])`), /dans l’ordre/);
  app.run(`applyProjectEdit('${p.id}', { sequential: false })`);
  assert.equal(app.run('getProjects().find((x) => x.title === "Ordonné").sequential'), false);
  assert.equal(app.run(`createProject('Vieux').sequential`), false);
  assert.deepEqual(app.run(`createProject('Vieux').order`), []);
});

test('projet à cycle : un seul élément ouvert à la fois, l’ordre ne le gêne pas', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  const { project: p } = app.run(`startFlow(getTemplates()[0].id, 'Sciences')`);
  app.run(`updateProject('${p.id}', { sequential: true })`);
  app.run(`completeAction(getItems()[0].id)`);
  assert.deepEqual(app.run(`getItems().filter((i) => i.status === 'next').map((i) => i.title)`), ['Écouter l’audio']);
  assert.equal(app.run('filterNextActions(getItems(), getProjects()).length'), 1);
});

test('import / export : « dans l’ordre » et ordre conservés, valeurs invalides refusées', () => {
  const app = createApp();
  app.set('gtd_projects', [seq({ order: ['a', 'b'] })]);
  app.set('gtd_items', [step('a', '2026-11-01T10:00:00.000Z'), step('b', '2026-11-02T10:00:00.000Z')]);
  const good = app.run('collectExportData()');
  const other = createApp();
  other.run(`importData(${J(J(good))})`);
  assert.deepEqual(other.run('[getProjects()[0].sequential, getProjects()[0].order]'), [true, ['a', 'b']]);
  const bad = (mutate, re) => {
    const copy = JSON.parse(J(good));
    mutate(copy);
    assert.throws(() => createApp().run(`importData(${J(J(copy))})`), re);
  };
  bad((d) => (d.projects[0].sequential = 'oui'), /dans l’ordre/);
  bad((d) => (d.projects[0].order = 'a,b'), /Ordre des actions invalide/);
  bad((d) => (d.projects[0].order = [1, 2]), /Ordre des actions invalide/);
  bad((d) => (d.projects[0].order = Array.from({ length: 501 }, (_, i) => `i${i}`)), /Ordre des actions invalide/);
  const old = JSON.parse(J(good));
  delete old.projects[0].sequential;
  delete old.projects[0].order;
  assert.doesNotThrow(() => createApp().run(`importData(${J(J(old))})`));
});

test('séquentiel et différé ensemble : suppression du projet et réouverture restent cohérentes', () => {
  const app = createApp();
  app.set('gtd_projects', [seq()]);
  app.set('gtd_items', [step('a', '2026-11-01T10:00:00.000Z', { startDate: '2026-12-01' }), step('b', '2026-11-02T10:00:00.000Z')]);
  app.run(`deleteProject('p1', 'detach')`);
  // Détachées, les actions ne sont plus ordonnées : la différée reste cachée, l'autre devient disponible.
  assert.deepEqual(ids(app, 'filterNextActions(getItems(), getProjects())'), ['b']);
  assert.doesNotThrow(() => createApp().run(`importData(${J(J(app.run('collectExportData()')))})`));
});
