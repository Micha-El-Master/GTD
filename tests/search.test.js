const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, item, project } = require('./helpers');

const J = (v) => JSON.stringify(v);

const search = (app, data, q, opts = {}) => app.run(`searchData(${J(data)}, ${J(q)}, ${J(opts)})`);
const titles = (r) => r.results.map((x) => x.title);

test('foldText et findMatchRanges : accents et casse ignorés, positions fidèles au texte d’origine', () => {
  const app = createApp();
  assert.equal(app.run(`foldText('Café ÉTÉ Crème Brûlée')`), 'cafe ete creme brulee');
  const text = 'Un café très chaud, CAFÉ!';
  const ranges = app.run(`findMatchRanges(${J(text)}, ['cafe'])`);
  assert.deepEqual(ranges.map(([a, b]) => text.slice(a, b)), ['café', 'CAFÉ']);
  assert.deepEqual(app.run(`findMatchRanges('abc', ['zz'])`), []);
  // Plages qui se chevauchent : fusionnées.
  assert.deepEqual(app.run(`findMatchRanges('abcdef', ['abc', 'cde'])`), [[0, 5]]);
  // Caractère composé (e + accent séparé) : l'extrait d'origine reste entier.
  const decomposed = 'café noir';
  const r = app.run(`findMatchRanges(${J(decomposed)}, ['cafe'])`);
  assert.equal(decomposed.slice(r[0][0], r[0][1]), 'café');
});

test('searchTerms : mots uniques, limités à 6, vides ignorés', () => {
  const app = createApp();
  assert.deepEqual(app.run(`searchTerms('  Café   café  LAIT ')`), ['cafe', 'lait']);
  assert.equal(app.run(`searchTerms('a b c d e f g h')`).length, 6);
  assert.deepEqual(app.run(`searchTerms('   ')`), []);
});

test('une requête trop courte ou vide ne retourne rien', () => {
  const app = createApp();
  const data = { items: [item({ title: 'Acheter du pain' })] };
  assert.equal(search(app, data, '').results.length, 0);
  assert.equal(search(app, data, 'a').results.length, 0);
  assert.equal(search(app, data, ' a ').results.length, 0);
  assert.equal(search(app, data, 'ac').results.length, 1);
});

test('tous les mots doivent être présents, dans n’importe quel champ, sans tenir compte des accents', () => {
  const app = createApp();
  const p = project({ id: 'p1', title: 'Déménagement' });
  const data = {
    projects: [p],
    items: [
      item({ id: 'a', title: 'Réserver le camion', projectId: 'p1' }),
      item({ id: 'b', title: 'Appeler le notaire', notes: 'Demander le numéro du dossier', context: '@téléphone' }),
      item({ id: 'c', title: 'Camion de location', notes: 'agence Dupont' }),
    ],
  };
  assert.deepEqual(titles(search(app, data, 'camion')).sort(), ['Camion de location', 'Réserver le camion']);
  assert.deepEqual(titles(search(app, data, 'camion demenagement')), ['Réserver le camion'], 'un mot est dans le projet');
  assert.deepEqual(titles(search(app, data, 'dossier notaire')), ['Appeler le notaire'], 'un mot dans le titre, l’autre dans les notes');
  assert.deepEqual(titles(search(app, data, 'TELEPHONE')), ['Appeler le notaire'], 'contexte, sans accent ni casse');
  assert.deepEqual(titles(search(app, data, 'camion notaire')), [], 'un mot manque : aucun résultat');
  assert.deepEqual(titles(search(app, data, 'dupont')), ['Camion de location']);
});

test('l’attente se trouve par la personne attendue', () => {
  const app = createApp();
  const data = { items: [item({ title: 'Recevoir le devis', status: 'waiting', waitingFor: 'Marie Lefèvre' })] };
  const r = search(app, data, 'lefevre');
  assert.deepEqual([r.results[0].group, r.results[0].waitingFor], ['waiting', 'Marie Lefèvre']);
});

test('classement : titre avant notes, début du titre avant le milieu', () => {
  const app = createApp();
  const data = {
    items: [
      item({ id: 'notes', title: 'Autre chose', notes: 'penser au budget', createdAt: '2026-11-03T10:00:00.000Z' }),
      item({ id: 'milieu', title: 'Revoir le budget annuel', createdAt: '2026-11-02T10:00:00.000Z' }),
      item({ id: 'debut', title: 'Budget du mois', createdAt: '2026-11-01T10:00:00.000Z' }),
    ],
  };
  assert.deepEqual(search(app, data, 'budget').results.map((r) => r.id), ['debut', 'milieu', 'notes']);
});

test('à score égal, le plus récent d’abord', () => {
  const app = createApp();
  const data = { items: [item({ id: 'old', title: 'Rapport', createdAt: '2026-01-01T00:00:00.000Z' }), item({ id: 'new', title: 'Rapport', createdAt: '2026-11-01T00:00:00.000Z' })] };
  assert.deepEqual(search(app, data, 'rapport').results.map((r) => r.id), ['new', 'old']);
});

test('groupes dans l’ordre : actions, attentes, boîte, un jour, référence, projets, horizons, modèles, terminées', () => {
  const app = createApp();
  const data = {
    items: [
      item({ title: 'voyage terminé', status: 'done', doneAt: '2026-11-01' }),
      item({ title: 'voyage ref', status: 'reference' }),
      item({ title: 'voyage someday', status: 'someday' }),
      item({ title: 'voyage inbox', status: 'inbox' }),
      item({ title: 'voyage attente', status: 'waiting', waitingFor: 'X' }),
      item({ title: 'voyage action' }),
    ],
    projects: [project({ title: 'Projet voyage' })],
    horizons: [{ id: 'h1', level: 'goals', title: 'Voyage en Asie', notes: '', createdAt: '2026-11-01T00:00:00.000Z' }],
    templates: [{ id: 't1', name: 'Voyage organisé', steps: [{ title: 'Réserver' }], createdAt: '2026-11-01T00:00:00.000Z' }],
  };
  const groups = search(app, data, 'voyage').results.map((r) => r.group);
  assert.deepEqual(groups, ['next', 'waiting', 'inbox', 'someday', 'reference', 'project', 'horizon', 'template', 'done']);
});

test('les terminées peuvent être exclues', () => {
  const app = createApp();
  const data = { items: [item({ title: 'Facture payée', status: 'done', doneAt: '2026-11-01' }), item({ title: 'Facture à payer' })] };
  assert.equal(search(app, data, 'facture').results.length, 2);
  assert.deepEqual(titles(search(app, data, 'facture', { includeDone: false })), ['Facture à payer']);
});

test('projets, horizons et modèles sont cherchés avec leurs champs', () => {
  const app = createApp();
  const data = {
    projects: [project({ id: 'p1', title: 'Cuisine', outcome: 'Plan de travail installé', areaId: 'h1' })],
    horizons: [{ id: 'h1', level: 'areas', title: 'Maison', notes: 'Entretien général', createdAt: '2026-11-01T00:00:00.000Z' }],
    templates: [{ id: 't1', name: 'Enseignement', steps: [{ title: 'Écouter l’audio' }, { title: 'Prendre des notes' }], createdAt: '2026-11-01T00:00:00.000Z' }],
  };
  assert.deepEqual(search(app, data, 'plan travail').results.map((r) => [r.kind, r.title]), [['project', 'Cuisine']]);
  assert.deepEqual(search(app, data, 'cuisine maison').results.map((r) => r.kind), ['project'], 'l’horizon rattaché compte pour le projet');
  assert.deepEqual(search(app, data, 'entretien').results.map((r) => r.kind), ['horizon']);
  assert.deepEqual(search(app, data, 'domaines').results.map((r) => r.kind), ['horizon'], 'intitulé du niveau d’horizon');
  assert.deepEqual(search(app, data, 'ecouter audio').results.map((r) => [r.kind, r.title]), [['template', 'Enseignement']]);
});

test('limite de résultats, avec le total réel', () => {
  const app = createApp();
  const data = { items: Array.from({ length: 30 }, (_, i) => item({ title: `Tâche numéro ${i}` })) };
  const r = search(app, data, 'tache', { limit: 10 });
  assert.equal(r.results.length, 10);
  assert.equal(r.total, 30);
});

test('données incomplètes ou étranges : jamais d’erreur', () => {
  const app = createApp();
  assert.doesNotThrow(() => search(app, {}, 'abc'));
  assert.doesNotThrow(() => search(app, { items: [{ id: 'x', status: 'next', title: 'Ok' }], projects: [{ id: 'p' }], horizons: [{ id: 'h' }], templates: [{ id: 't' }] }, 'ok'));
  assert.equal(search(app, { items: [item({ title: '(x+y)* [ab] \\ $' })] }, '(x+y)* [ab]').results.length, 1, 'les caractères spéciaux sont du texte, pas une expression régulière');
  assert.deepEqual(search(app, { items: [item({ title: 'a.b' }), item({ title: 'axb' })] }, 'a.b').results.map((r) => r.title), ['a.b']);
});

test('searchSnippet : court tel quel, long coupé autour du premier mot avec « … »', () => {
  const app = createApp();
  assert.equal(app.run(`searchSnippet('Texte court', ['court'])`), 'Texte court');
  const long = 'x '.repeat(100) + 'AIGUILLE' + ' y'.repeat(100);
  const s = app.run(`searchSnippet(${J(long)}, ['aiguille'], 20)`);
  assert.ok(s.startsWith('…') && s.endsWith('…'));
  assert.ok(s.includes('AIGUILLE'));
  assert.ok(s.length < 60);
  assert.equal(app.run(`searchSnippet('', ['a'])`), '');
  assert.equal(app.run(`searchSnippet(null, ['a'])`), '');
});

test('recherche sur les vraies données du stockage', () => {
  const app = createApp();
  app.run(`addNextAction('Appeler le plombier', { context: '@téléphone' })`);
  app.run(`addProject('Salle de bain')`);
  const r = app.run(`searchData(loadData(), 'plombier')`);
  assert.equal(r.results.length, 1);
  assert.equal(r.results[0].context, '@téléphone');
});
