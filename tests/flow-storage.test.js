const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const J = (v) => JSON.stringify(v);
// « Aujourd'hui » vaut 2026-11-18 (mercredi) dans les tests ; le délai de 3 jours donne donc le 21.

function started(app, title = 'Sciences — partie 1') {
  app.run('ensureDefaultTemplates()');
  const tpl = app.run('getTemplates()[0]');
  return app.run(`startFlow('${tpl.id}', ${J(title)})`);
}

test('les modèles fournis sont copiés une seule fois, même après suppression', () => {
  const app = createApp();
  assert.equal(app.run('getTemplates().length'), 0);
  app.run('ensureDefaultTemplates()');
  assert.equal(app.run('getTemplates().length'), 1);
  assert.equal(app.run('getTemplates()[0].name'), 'Enseignement continu');
  app.run('ensureDefaultTemplates()');
  assert.equal(app.run('getTemplates().length'), 1, 'pas de doublon');
  app.run(`removeTemplate(getTemplates()[0].id)`);
  app.run('ensureDefaultTemplates()');
  assert.equal(app.run('getTemplates().length'), 0, 'un modèle supprimé ne revient pas');
  assert.equal(app.run('getSettings().templatesSeeded'), true);
});

test('saveTemplate : crée, met à jour, valide ; removeTemplate refuse l’inconnu', () => {
  const app = createApp();
  const draft = { name: 'Lecture', steps: [{ title: 'Lire', kind: 'action' }, { title: 'Fiche', kind: 'action' }], timer: null };
  const created = app.run(`saveTemplate(${J(draft)})`);
  assert.ok(created.id);
  assert.equal(app.run('getTemplates().length'), 1);
  app.run(`saveTemplate(${J({ ...draft, id: created.id, name: 'Lecture suivie' })})`);
  assert.equal(app.run('getTemplates().length'), 1);
  assert.equal(app.run('getTemplates()[0].name'), 'Lecture suivie');
  const before = app.store.gtd_templates;
  assert.throws(() => app.run(`saveTemplate(${J({ ...draft, steps: [] })})`), /au moins une étape/);
  assert.equal(app.store.gtd_templates, before, 'un modèle invalide ne change rien');
  assert.throws(() => app.run(`removeTemplate('nope')`), /introuvable/);
});

test('startFlow : crée le projet et la première étape (attente) ; modèle inconnu refusé', () => {
  const app = createApp();
  const { project, item } = started(app);
  assert.equal(app.run('getProjects().length'), 1);
  assert.equal(app.run('getItems().length'), 1);
  assert.equal(item.status, 'waiting');
  assert.equal(item.waitingSince, '2026-11-18');
  assert.equal(project.flow.step, 0);
  assert.throws(() => app.run(`startFlow('nope', 'X')`), /Modèle introuvable/);
  assert.throws(() => app.run(`startFlow(getTemplates()[0].id, '  ')`), /nom de projet/);
  assert.equal(app.run('getProjects().length'), 1, 'rien d’écrit après un échec');
});

test('startFlow : retour arrière si l’écriture des éléments échoue', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  const tpl = app.run('getTemplates()[0]');
  app.run(`
    const realSet = localStorage.setItem;
    localStorage.setItem = (k, v) => { if (k === STORAGE_KEYS.ITEMS) throw new Error('quota'); return realSet.call(localStorage, k, v); };
  `);
  assert.throws(() => app.run(`startFlow('${tpl.id}', 'Test')`), /enregistrer/);
  assert.equal(app.run('getProjects().length'), 0);
});

test('cycle complet avec le stockage : réception, délai de 3 jours, question, test, résultat', () => {
  const app = createApp();
  started(app);
  const current = () => app.run(`getItems().filter((i) => i.status === 'next' || i.status === 'waiting')`);
  assert.equal(current().length, 1);

  // 1. Audio reçu : le délai démarre.
  app.run(`completeAction(getItems()[0].id)`);
  let open = current();
  assert.equal(open.length, 1);
  assert.deepEqual([open[0].title, open[0].status, open[0].dueDate], ['Écouter l’audio', 'next', '2026-11-21']);
  assert.equal(app.run('getProjects()[0].flow.deadline'), '2026-11-21');

  // 2-3. Écouter, noter.
  app.run(`completeAction(getItems().find((i) => i.status === 'next').id)`);
  app.run(`completeAction(getItems().find((i) => i.status === 'next').id)`);
  open = current();
  assert.deepEqual([open[0].title, open[0].dueDate], ['Faire le résumé et l’envoyer', '2026-11-21']);

  // 4. Résumé : la question est obligatoire.
  const id = open[0].id;
  assert.throws(() => app.run(`completeAction('${id}')`), (e) => e.code === 'answer');
  assert.equal(app.run('getItems().length'), 4, 'rien n’a changé sans réponse');
  const res = app.run(`completeAction('${id}', { option: 0 })`);
  assert.equal(res.next.title, 'Recevoir l’audio');
  assert.equal(res.flow.round, 2);
  assert.equal(app.run('getProjects()[0].flow.cycles.length'), 1);
  assert.equal(app.run('getProjects()[0].flow.cycles[0].onTime'), true);

  // Nouveau tour, puis partie terminée → test.
  for (let i = 0; i < 3; i++) app.run(`completeAction(getItems().find((x) => x.status === 'next' || x.status === 'waiting').id)`);
  const summary = app.run(`getItems().find((i) => i.status === 'next')`);
  assert.equal(summary.title, 'Faire le résumé et l’envoyer');
  app.run(`completeAction('${summary.id}', { option: 1 })`);
  assert.equal(current()[0].title, 'Me préparer au test');
  app.run(`completeAction('${current()[0].id}')`);
  app.run(`completeAction('${current()[0].id}')`);
  const waiting = current()[0];
  assert.deepEqual([waiting.title, waiting.status], ['Obtenir les résultats', 'waiting']);
  app.run(`completeAction('${waiting.id}', { option: 0, result: '17/20' })`);
  const flow = app.run('getProjects()[0].flow');
  assert.deepEqual([flow.part, flow.round, flow.step], [2, 1, 0]);
  assert.deepEqual(flow.results.map((r) => r.value), ['17/20']);
  assert.equal(current()[0].title, 'Recevoir l’audio');
  assert.equal(app.run('getProjects()[0].status'), 'active');
});

test('completeAction : retour arrière si l’écriture des éléments échoue en plein cycle', () => {
  const app = createApp();
  started(app);
  const before = { items: app.store.gtd_items, projects: app.store.gtd_projects };
  app.run(`
    const realSet = localStorage.setItem;
    localStorage.setItem = (k, v) => { if (k === STORAGE_KEYS.ITEMS) throw new Error('quota'); return realSet.call(localStorage, k, v); };
  `);
  assert.throws(() => app.run(`completeAction(getItems()[0].id)`), /enregistrer/);
  assert.equal(app.store.gtd_projects, before.projects, 'le projet n’a pas avancé');
  assert.equal(app.store.gtd_items, before.items);
});

test('une action normale se termine comme avant (sans cycle ni réponse)', () => {
  const app = createApp();
  const a = app.run(`addNextAction('Simple')`);
  const r = app.run(`completeAction('${a.id}')`);
  assert.equal(r.done.status, 'done');
  assert.equal(r.next, null);
  assert.equal(r.flow, undefined);
});

test('un projet à cycle terminé : plus de cycle, l’étape orpheline se termine comme une action', () => {
  const app = createApp();
  app.run(`saveTemplate(${J({ name: 'Court', steps: [{ title: 'Un', kind: 'action' }], timer: null })})`);
  const { project } = app.run(`startFlow(getTemplates()[0].id, 'Court')`);
  const r = app.run(`completeAction(getItems()[0].id)`);
  assert.equal(r.finished, true);
  assert.equal(app.run('getProjects()[0].status'), 'done');
  assert.equal(app.run('getItems().filter((i) => i.status === "next").length'), 0);
  assert.equal(project.flow.steps.length, 1);
});

test('resumeFlow : recrée l’étape en cours si elle a disparu, sans doublon', () => {
  const app = createApp();
  const { project } = started(app);
  app.run(`completeAction(getItems()[0].id)`);
  assert.equal(app.run(`resumeFlow('${project.id}')`), null, 'déjà une étape ouverte');
  app.run(`removeItem(getItems().find((i) => i.status === 'next').id)`);
  const item = app.run(`resumeFlow('${project.id}')`);
  assert.equal(item.title, 'Écouter l’audio');
  assert.equal(item.dueDate, '2026-11-21', 'l’échéance du cycle est conservée');
  assert.equal(app.run(`getItems().filter((i) => i.status === 'next').length`), 1);
  assert.throws(() => app.run(`resumeFlow('nope')`), /pas de cycle/);
});

test('modifier un modèle ne touche pas aux projets déjà démarrés', () => {
  const app = createApp();
  const { project } = started(app);
  app.run(`saveTemplate(${J({ id: app.run('getTemplates()[0].id'), name: 'Autre', steps: [{ title: 'Seule étape', kind: 'action' }], timer: null })})`);
  assert.equal(app.run('getProjects()[0].flow.steps.length'), 7);
  assert.equal(app.run('getProjects()[0].flow.name'), 'Enseignement continu');
  app.run(`completeAction(getItems()[0].id)`);
  assert.equal(app.run(`getItems().find((i) => i.status === 'next').title`), 'Écouter l’audio');
  assert.ok(project.id);
});

test('l’édition d’une étape de cycle garde son rattachement', () => {
  const app = createApp();
  started(app);
  app.run(`completeAction(getItems()[0].id)`);
  const step = app.run(`getItems().find((i) => i.status === 'next')`);
  app.run(`applyItemEdit('${step.id}', { title: 'Écouter à 1,5×', notes: 'https://exemple.fr/audio' })`);
  const edited = app.run(`getItems().find((i) => i.id === '${step.id}')`);
  assert.equal(edited.flowStep, 1);
  assert.equal(edited.projectId, step.projectId);
  app.run(`completeAction('${step.id}')`);
  assert.equal(app.run(`getItems().find((i) => i.status === 'next').title`), 'Prendre des notes');
});

// --- Export / import ---------------------------------------------------------------------------------

test('export → import : modèles et cycle en cours restent intacts', () => {
  const app = createApp();
  started(app);
  app.run(`completeAction(getItems()[0].id)`);
  const json = J(app.run('collectExportData()'));
  const other = createApp();
  other.run(`importData(${J(json)})`);
  assert.equal(other.run('getTemplates().length'), 1);
  assert.equal(other.run('getProjects()[0].flow.deadline'), '2026-11-21');
  assert.equal(other.run('getProjects()[0].flow.step'), 1);
  other.run(`completeAction(getItems().find((i) => i.status === 'next').id)`); // le cycle continue après l'import
  assert.equal(other.run(`getItems().find((i) => i.status === 'next').title`), 'Prendre des notes');
});

test('les sauvegardes d’avant les cycles (sans modèles) restent valides', () => {
  const app = createApp();
  const old = { app: 'GTD', schemaVersion: 1, items: [], projects: [], horizons: [], reviews: [] };
  assert.doesNotThrow(() => app.run(`importData(${J(J(old))})`));
  assert.deepEqual(app.run('getTemplates()'), []);
});

test('import : refuse un cycle ou un modèle corrompu sans rien modifier', () => {
  const app = createApp();
  started(app);
  app.run(`completeAction(getItems()[0].id)`);
  const good = app.run('collectExportData()');
  const before = { ...app.store };
  const bad = (mutate, re) => {
    const copy = JSON.parse(J(good));
    mutate(copy);
    assert.throws(() => app.run(`importData(${J(J(copy))})`), re);
    assert.deepEqual(app.store, before);
  };
  bad((d) => (d.projects[0].flow.step = 42), /Étape de cycle invalide/);
  bad((d) => (d.projects[0].flow.steps[0].kind = 'x'), /type inconnu/);
  bad((d) => (d.projects[0].flow.results = [{ part: 0, date: '2026-11-18', value: 'x' }]), /Résultat invalide/);
  bad((d) => (d.items[1].flowStep = 99), /Étape de cycle invalide/);
  bad((d) => (d.items[1].flowStep = 1.5), /Étape de cycle invalide/);
  bad((d) => (d.items[1].projectId = null), /Étape de cycle invalide/);
  bad((d) => (d.templates[0].steps = []), /au moins une étape/);
  bad((d) => (d.templates[0].timer = { from: 3, to: 1, days: 3 }), /étape vers une étape suivante/);
  bad((d) => (d.templates[0].id = d.projects[0].id), /Identifiant invalide/);
  bad((d) => (d.templates = 'oui'), /Modèles invalides/);
});

test('aperçu d’import : compte les modèles', () => {
  const app = createApp();
  started(app);
  const preview = app.run(`buildImportPreview(${J(J(app.run('collectExportData()')))})`);
  assert.equal(preview.templates, 1);
});

test('effacer puis restaurer la copie de sécurité rend aussi les modèles', () => {
  const app = createApp();
  started(app);
  app.run('eraseAllData()');
  assert.equal(app.run('getTemplates().length'), 0);
  app.run('restoreLocalBackup()');
  assert.equal(app.run('getTemplates().length'), 1);
  assert.equal(app.run('getProjects()[0].flow.name'), 'Enseignement continu');
});

test('le code de transfert emporte les modèles et les cycles', async () => {
  const app = createApp();
  started(app);
  const code = await app.run('buildTransferCode()');
  const json = await app.run(`readTransferCode(${J(code)})`);
  const data = JSON.parse(json);
  assert.equal(data.templates.length, 1);
  assert.equal(data.projects[0].flow.steps.length, 7);
});
