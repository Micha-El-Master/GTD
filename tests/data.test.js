const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, item, project } = require('./helpers');

test('capture : crée un élément dans la boîte, refuse le vide, normalise les espaces', () => {
  const app = createApp();
  assert.equal(app.run(`captureItem('   ')`), null);
  assert.equal(app.run(`captureItem(42)`), null);
  const it = app.run(`captureItem('  Appeler   Paul ')`);
  assert.equal(it.title, 'Appeler Paul');
  assert.equal(it.status, 'inbox');
  assert.equal(app.run('getItems().length'), 1);
});

test('capture : titre tronqué à 500 caractères ; échec d’écriture renvoie null', () => {
  const app = createApp();
  assert.equal(app.run(`captureItem('x'.repeat(900)).title.length`), 500);
  app.store.__failWrites = true;
  assert.equal(app.run(`captureItem('perdu')`), null);
});

test('applyClarification : projet créé avec sa première action, puis retour arrière si l’écriture échoue', () => {
  const app = createApp();
  const it = app.run(`captureItem('Refaire la salle de bain')`);
  const r = app.run(`applyClarification('${it.id}', { type: 'project', nextAction: 'Mesurer la pièce' })`);
  assert.equal(r.project.title, 'Refaire la salle de bain');
  assert.equal(app.run('getProjects().length'), 1);
  assert.equal(app.run(`getItems()[0].projectId`), r.project.id);

  const it2 = app.run(`captureItem('Autre idée')`);
  const before = app.store.gtd_projects;
  const original = app.store.gtd_items;
  // Les projets s'écrivent, puis l'écriture des éléments échoue : le projet doit être retiré.
  app.run(`
    const realSet = localStorage.setItem;
    localStorage.setItem = (k, v) => { if (k === STORAGE_KEYS.ITEMS) throw new Error('quota'); return realSet.call(localStorage, k, v); };
  `);
  assert.throws(() => app.run(`applyClarification('${it2.id}', { type: 'project', nextAction: 'Premier pas' })`), /enregistrer/);
  assert.equal(app.store.gtd_projects, before);
  assert.equal(app.store.gtd_items, original);
});

test('applyClarification : corbeille supprime, élément inconnu lève une erreur', () => {
  const app = createApp();
  const it = app.run(`captureItem('Spam')`);
  app.run(`applyClarification('${it.id}', { type: 'trash' })`);
  assert.equal(app.run('getItems().length'), 0);
  assert.throws(() => app.run(`applyClarification('nope', { type: 'trash' })`), /introuvable/);
});

test('addNextAction : valide le projet et les champs', () => {
  const app = createApp();
  const p = app.run(`addProject('Voyage', { outcome: 'Billets réservés' })`);
  const a = app.run(`addNextAction('Comparer les vols', { projectId: '${p.id}', context: '@ordinateur', timeMin: 20 })`);
  assert.equal(a.status, 'next');
  assert.equal(a.projectId, p.id);
  assert.throws(() => app.run(`addNextAction('x', { projectId: 'inconnu' })`), /Projet introuvable/);
  assert.throws(() => app.run(`addNextAction('   ')`), /titre/);
});

test('horizons : ajout, revue, suppression qui détache les projets', () => {
  const app = createApp();
  const area = app.run(`addHorizonEntry('areas', 'Santé')`);
  const p = app.run(`addProject('Bilan médical', { areaId: '${area.id}' })`);
  assert.equal(p.areaId, area.id);
  assert.throws(() => app.run(`addHorizonEntry('inconnu', 'x')`), /Horizon inconnu/);
  assert.throws(() => app.run(`addHorizonEntry('goals', '  ')`), /titre/);
  app.run(`markHorizonReviewed('areas', '2026-11-18')`);
  assert.equal(app.run(`getSettings().horizonReviews.areas`), '2026-11-18');
  app.run(`removeHorizonEntry('${area.id}')`);
  assert.equal(app.run('getHorizons().length'), 0);
  assert.equal(app.run('getProjects()[0].areaId'), null);
});

test('recordReview : une seule entrée par jour, triées', () => {
  const app = createApp();
  app.run(`recordReview('2026-11-10')`);
  app.run(`recordReview('2026-11-03')`);
  assert.deepEqual(app.run(`recordReview('2026-11-10')`), ['2026-11-03', '2026-11-10']);
});

function sample(app) {
  const area = { id: 'h1', level: 'areas', title: 'Santé', notes: '', createdAt: '2026-11-01T10:00:00.000Z' };
  const p = project({ id: 'p1', areaId: 'h1' });
  app.set('gtd_items', [item({ id: 'i1', status: 'inbox' }), item({ id: 'i2', projectId: 'p1', context: '@maison', timeMin: 10, energy: 'low' })]);
  app.set('gtd_projects', [p]);
  app.set('gtd_horizons', [area]);
  app.set('gtd_reviews', ['2026-11-10']);
}

test('export → import : aller-retour identique et copie de sécurité créée', async () => {
  const app = createApp();
  sample(app);
  const json = JSON.stringify(app.run('collectExportData()'));
  const other = createApp();
  other.run(`captureItem('à remplacer')`);
  other.run(`importData(${JSON.stringify(json)})`);
  assert.equal(other.run('getItems().length'), 2);
  assert.equal(other.run('getProjects()[0].id'), 'p1');
  assert.deepEqual(other.run('getReviews()'), ['2026-11-10']);
  const backup = other.run('getLocalBackup()');
  assert.equal(backup.source, 'import');
  assert.equal(backup.snapshot.items[0].title, 'à remplacer');
});

test('import : refuse les fichiers invalides sans toucher aux données', () => {
  const app = createApp();
  sample(app);
  const good = app.run('collectExportData()');
  const before = { ...app.store };
  const bad = (mutate) => {
    const copy = JSON.parse(JSON.stringify(good));
    mutate(copy);
    assert.throws(() => app.run(`importData(${JSON.stringify(JSON.stringify(copy))})`));
    assert.deepEqual(app.store, before);
  };
  bad((d) => (d.app = 'Autre'));
  bad((d) => (d.schemaVersion = 99));
  bad((d) => (d.items[0].status = 'bizarre'));
  bad((d) => (d.items[0].title = '   '));
  bad((d) => (d.items[1].projectId = 'fantome'));
  bad((d) => (d.items[1].dueDate = '2026-02-31'));
  bad((d) => (d.items[1].timeMin = 0));
  bad((d) => (d.items[1].energy = 'max'));
  bad((d) => (d.items[1].id = 'i1')); // identifiant en double
  bad((d) => (d.projects[0].areaId = 'fantome'));
  bad((d) => (d.horizons[0].level = 'rien'));
  bad((d) => (d.reviews = ['hier']));
  bad((d) => (d.settings = { contexts: [12] }));
  assert.throws(() => app.run(`importData('pas du json')`), /JSON invalide/);
  assert.throws(() => app.run(`importData('x'.repeat(6 * 1024 * 1024))`), /volumineuse/);
});

test('import : retour arrière si une écriture échoue en cours de route', () => {
  const app = createApp();
  sample(app);
  const json = JSON.stringify(app.run('collectExportData()'));
  const other = createApp();
  other.run(`captureItem('à garder')`);
  const before = other.store.gtd_items;
  other.run(`
    const realSet = localStorage.setItem;
    localStorage.setItem = (k, v) => { if (k === STORAGE_KEYS.REVIEWS) throw new Error('quota'); return realSet.call(localStorage, k, v); };
  `);
  assert.throws(() => other.run(`importData(${JSON.stringify(json)})`), /revues/);
  assert.equal(other.store.gtd_items, before);
  assert.equal(other.store.gtd_projects, undefined);
});

test('aperçu d’import : compte les éléments', () => {
  const app = createApp();
  sample(app);
  const preview = app.run(`buildImportPreview(${JSON.stringify(JSON.stringify(app.run('collectExportData()')))})`);
  assert.equal(preview.items, 2);
  assert.equal(preview.inbox, 1);
  assert.equal(preview.projects, 1);
  assert.equal(preview.horizons, 1);
});

test('copie de sécurité : restauration, et effacement qui garde la copie', () => {
  const app = createApp();
  sample(app);
  app.run('eraseAllData()');
  assert.equal(app.run('getItems().length'), 0);
  assert.equal(app.run('getProjects().length'), 0);
  assert.ok(app.store.gtd_backup_snapshot, 'la copie de sécurité survit à l’effacement');
  app.run('restoreLocalBackup()');
  assert.equal(app.run('getItems().length'), 2);
  assert.throws(() => createApp().run('restoreLocalBackup()'), /Aucune copie/);
});

test('code de transfert : aller-retour gzip, refus d’un code abîmé', async () => {
  const app = createApp();
  sample(app);
  const code = await app.run('buildTransferCode()');
  assert.match(code, /^GTD1:/);
  const json = await app.run(`readTransferCode(${JSON.stringify(code)})`);
  assert.equal(JSON.parse(json).items.length, 2);
  await assert.rejects(app.run(`readTransferCode('GTD1:AAAA')`), /Code invalide/);
  await assert.rejects(app.run(`readTransferCode('XXX1:AAAA')`), /Code invalide/);
});

test('rappel de sauvegarde : seuil de données, 7 jours, report', () => {
  const app = createApp();
  assert.equal(app.run('shouldRemindBackup()'), false);
  app.set('gtd_items', Array.from({ length: 5 }, () => item()));
  assert.equal(app.run('shouldRemindBackup()'), true);
  app.run('markBackup()');
  assert.equal(app.run('shouldRemindBackup()'), false);
  assert.equal(app.run('shouldRemindBackup(new Date(Date.now() + 8 * 86400000))'), true);
  app.run('snoozeBackupReminder(3)');
  assert.equal(app.run('shouldRemindBackup(new Date(Date.now() + 2 * 86400000))'), false);
});

test('données corrompues : retombe sur des valeurs sûres', () => {
  const app = createApp();
  app.set('gtd_items', '{pas du json');
  app.set('gtd_projects', { pas: 'une liste' });
  app.set('gtd_settings', '[1,2]');
  assert.deepEqual(app.run('getItems()'), []);
  assert.deepEqual(app.run('getProjects()'), []);
  assert.equal(app.run('getSettings().theme'), 'auto');
  assert.equal(app.run('getSettings().contexts.length'), 5);
});
