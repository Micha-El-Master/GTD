const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, item, project } = require('./helpers');

const J = (v) => JSON.stringify(v);

// Un projet « p1 » avec des actions dans chaque état, plus des éléments sans rapport.
function seed(app) {
  app.set('gtd_projects', [project({ id: 'p1' }), project({ id: 'p2' })]);
  app.set('gtd_items', [
    item({ id: 'next', projectId: 'p1', status: 'next', context: '@maison', timeMin: 5 }),
    item({ id: 'wait', projectId: 'p1', status: 'waiting', waitingFor: 'Marie', waitingSince: '2026-11-10' }),
    item({ id: 'some', projectId: 'p1', status: 'someday', reviewAt: '2027-01-01' }),
    item({ id: 'done', projectId: 'p1', status: 'done', doneAt: '2026-11-12' }),
    item({ id: 'ref', projectId: 'p1', status: 'reference' }),
    item({ id: 'other', projectId: 'p2', status: 'next' }),
    item({ id: 'free', status: 'next' }),
  ]);
}
const byId = (app) => Object.fromEntries(app.run('getItems()').map((i) => [i.id, i]));

test('applyProjectDeletion « tout » : le projet et ses actions disparaissent, le reste est intact', () => {
  const app = createApp();
  seed(app);
  const out = app.run(`applyProjectDeletion(getItems(), 'p1', 'all').map((i) => i.id)`);
  assert.deepEqual(out, ['other', 'free']);
});

test('applyProjectDeletion « détacher » : les actions restent, sans projet, avec leur statut', () => {
  const app = createApp();
  seed(app);
  const out = Object.fromEntries(app.run(`applyProjectDeletion(getItems(), 'p1', 'detach')`).map((i) => [i.id, i]));
  assert.equal(Object.keys(out).length, 7);
  for (const id of ['next', 'wait', 'some', 'done', 'ref']) assert.equal(out[id].projectId, null, id);
  assert.deepEqual([out.next.status, out.next.context, out.next.timeMin], ['next', '@maison', 5]);
  assert.deepEqual([out.wait.status, out.wait.waitingFor], ['waiting', 'Marie']);
  assert.equal(out.some.status, 'someday');
  assert.equal(out.done.status, 'done');
  assert.equal(out.other.projectId, 'p2');
});

test('applyProjectDeletion « boîte » : les actions en cours repassent à clarifier, les terminées restent', () => {
  const app = createApp();
  seed(app);
  const out = Object.fromEntries(app.run(`applyProjectDeletion(getItems(), 'p1', 'inbox')`).map((i) => [i.id, i]));
  for (const id of ['next', 'wait', 'some']) {
    assert.equal(out[id].status, 'inbox', id);
    assert.equal(out[id].projectId, null);
  }
  assert.deepEqual([out.next.context, out.next.timeMin, out.wait.waitingFor, out.some.reviewAt], [null, null, null, null]); // remis à zéro
  assert.deepEqual([out.done.status, out.done.projectId, out.done.doneAt], ['done', null, '2026-11-12']);
  assert.deepEqual([out.ref.status, out.ref.projectId], ['reference', null]);
});

test('applyProjectDeletion : choix inconnu refusé', () => {
  const app = createApp();
  seed(app);
  assert.throws(() => app.run(`applyProjectDeletion(getItems(), 'p1', 'magie')`), /Choix de suppression inconnu/);
});

test('projectContents : en cours, terminées, autres', () => {
  const app = createApp();
  seed(app);
  assert.deepEqual(app.run(`projectContents(getItems(), 'p1')`), { open: 3, done: 1, other: 1, total: 5 });
  assert.deepEqual(app.run(`projectContents(getItems(), 'rien')`), { open: 0, done: 0, other: 0, total: 0 });
});

test('deleteProject : supprime le projet, applique le choix, et les données restent valides à l’export', () => {
  for (const mode of ['all', 'detach', 'inbox']) {
    const app = createApp();
    seed(app);
    app.run(`deleteProject('p1', '${mode}')`);
    assert.deepEqual(app.run('getProjects().map((p) => p.id)'), ['p2'], mode);
    assert.ok(!app.run('getItems().some((i) => i.projectId === "p1")'), mode);
    // Aucune action ne pointe vers un projet supprimé : la sauvegarde exportée se réimporte sans erreur.
    const json = J(app.run('collectExportData()'));
    assert.doesNotThrow(() => createApp().run(`importData(${J(json)})`), mode);
  }
});

test('deleteProject : nombre d’éléments supprimés, projet inconnu refusé', () => {
  const app = createApp();
  seed(app);
  assert.equal(app.run(`deleteProject('p1', 'detach').removed`), 0);
  const other = createApp();
  seed(other);
  assert.equal(other.run(`deleteProject('p1', 'all').removed`), 5);
  assert.throws(() => other.run(`deleteProject('nope', 'all')`), /Projet introuvable/);
  assert.throws(() => other.run(`deleteProject('p2', 'zzz')`), /Choix de suppression inconnu/);
  assert.equal(other.run('getProjects().length'), 1, 'un choix invalide ne supprime rien');
});

test('deleteProject : retour arrière si l’écriture des projets échoue', () => {
  const app = createApp();
  seed(app);
  const before = { items: app.store.gtd_items, projects: app.store.gtd_projects };
  app.run(`
    const realSet = localStorage.setItem;
    localStorage.setItem = (k, v) => { if (k === STORAGE_KEYS.PROJECTS) throw new Error('quota'); return realSet.call(localStorage, k, v); };
  `);
  assert.throws(() => app.run(`deleteProject('p1', 'all')`), /enregistrer/);
  assert.equal(app.store.gtd_items, before.items, 'les actions sont restaurées');
  assert.equal(app.store.gtd_projects, before.projects);
});

test('supprimer un projet à cycle : ses étapes disparaissent, le modèle reste, les actions détachées deviennent ordinaires', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  const { project: p } = app.run(`startFlow(getTemplates()[0].id, 'Sciences')`);
  app.run(`completeAction(getItems()[0].id)`); // audio reçu : « Écouter l'audio » avec échéance
  app.run(`deleteProject('${p.id}', 'detach')`);
  assert.equal(app.run('getProjects().length'), 0);
  assert.equal(app.run('getTemplates().length'), 1, 'le modèle n’est pas touché');
  const step = app.run(`getItems().find((i) => i.status === 'next')`);
  assert.deepEqual([step.title, step.projectId, step.flowStep], ['Écouter l’audio', null, null]);
  // Détachée, l'action se termine comme une action normale : aucune réponse, aucun cycle.
  assert.doesNotThrow(() => app.run(`completeAction('${step.id}')`));
  assert.doesNotThrow(() => createApp().run(`importData(${J(J(app.run('collectExportData()')))})`));
});

test('reopenProject : rouvre un projet terminé ; refuse un projet actif ou inconnu', () => {
  const app = createApp();
  app.set('gtd_projects', [project({ id: 'p1', status: 'done', doneAt: '2026-11-10' }), project({ id: 'p2' })]);
  app.run(`reopenProject('p1')`);
  assert.deepEqual(app.run('[getProjects()[0].status, getProjects()[0].doneAt]'), ['active', null]);
  assert.throws(() => app.run(`reopenProject('p2')`), /pas terminé/);
  assert.throws(() => app.run(`reopenProject('nope')`), /introuvable/);
});

test('reopenProject : un projet à cycle terminé reprend à son étape, qui est recréée', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  const { project: p } = app.run(`startFlow(getTemplates()[0].id, 'Sciences')`);
  app.run(`completeAction(getItems()[0].id)`);
  // « Terminer le projet » en plein cycle : les actions ouvertes sont terminées et le cycle est marqué fini.
  app.run(`saveItems(getItems().map((i) => (i.status === 'next' ? { ...i, status: 'done', doneAt: todayISO() } : i)))`);
  app.run(`updateProject('${p.id}', { status: 'done', doneAt: todayISO(), flow: { ...getProjects()[0].flow, finished: true } })`);
  app.run(`reopenProject('${p.id}')`);
  assert.equal(app.run('getProjects()[0].status'), 'active');
  assert.equal(app.run('getProjects()[0].flow.finished'), false);
  const open = app.run(`getItems().filter((i) => i.status === 'next' || i.status === 'waiting')`);
  assert.equal(open.length, 1);
  assert.deepEqual([open[0].title, open[0].flowStep], ['Écouter l’audio', 1]);
  assert.equal(open[0].dueDate, '2026-11-21', 'l’échéance du cycle est conservée');
});
