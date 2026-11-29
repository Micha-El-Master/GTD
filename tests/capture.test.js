const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const J = (v) => JSON.stringify(v);
const split = (app, text) => app.run(`splitCaptureLines(${J(text)})`);

test('splitCaptureLines : une idée par ligne, lignes vides ignorées, espaces nettoyés', () => {
  const app = createApp();
  assert.deepEqual(split(app, 'Acheter du pain'), ['Acheter du pain']);
  assert.deepEqual(split(app, 'Un\n\n  Deux   mots  \r\nTrois\n'), ['Un', 'Deux mots', 'Trois']);
  assert.deepEqual(split(app, ''), []);
  assert.deepEqual(split(app, '   \n \n'), []);
  assert.deepEqual(split(app, null), []);
});

test('splitCaptureLines : les puces, numéros et cases d’une liste collée sont retirés', () => {
  const app = createApp();
  const text = ['- Acheter du pain', '* Appeler Paul', '• Idée', '– Tiret demi-cadratin', '1. Premier', '2) Deuxième', '12. Douzième', '[ ] Case vide', '[x] Case cochée', '☐ Case Unicode', '☑ Cochée'].join('\n');
  assert.deepEqual(split(app, text), ['Acheter du pain', 'Appeler Paul', 'Idée', 'Tiret demi-cadratin', 'Premier', 'Deuxième', 'Douzième', 'Case vide', 'Case cochée', 'Case Unicode', 'Cochée']);
});

test('splitCaptureLines : ne mange pas le début d’un vrai titre', () => {
  const app = createApp();
  assert.deepEqual(split(app, '-5 degrés dehors\n2026-11-18 rendez-vous\n3 pommes\nvitamine C - matin\n(a) option'), ['-5 degrés dehors', '2026-11-18 rendez-vous', '3 pommes', 'vitamine C - matin', '(a) option']);
  assert.deepEqual(split(app, '- \n-\n• '), ['-'], 'une puce seule disparaît, un tiret collé reste');
});

test('splitCaptureLines : chaque ligne est limitée à la taille d’un titre', () => {
  const app = createApp();
  const lines = split(app, `${'x'.repeat(900)}\ncourte`);
  assert.equal(lines[0].length, 500);
  assert.equal(lines[1], 'courte');
});

test('appendTranscript : nouvelle ligne, majuscule initiale, phrases vides ignorées', () => {
  const app = createApp();
  const a = (cur, t) => app.run(`appendTranscript(${J(cur)}, ${J(t)})`);
  assert.equal(a('', 'acheter du pain'), 'Acheter du pain');
  assert.equal(a('Acheter du pain', '  appeler   Paul '), 'Acheter du pain\nAppeler Paul');
  assert.equal(a('Déjà là\n', 'suite'), 'Déjà là\nSuite', 'pas de ligne vide en trop');
  assert.equal(a('Texte', '   '), 'Texte');
  assert.equal(a('Texte', null), 'Texte');
  assert.equal(a('', ''), '');
  assert.equal(a('', 'élan'), 'Élan');
});

test('captureItems : tous les éléments en une écriture, dans l’ordre de saisie', () => {
  const app = createApp();
  const created = app.run(`captureItems(['Un', 'Deux', 'Trois'])`);
  assert.deepEqual(created.map((i) => i.title), ['Un', 'Deux', 'Trois']);
  assert.ok(created.every((i) => i.status === 'inbox'));
  const stamps = created.map((i) => i.createdAt);
  assert.deepEqual([...stamps].sort(), stamps, 'dates croissantes : la boîte garde l’ordre de saisie');
  assert.equal(new Set(stamps).size, 3, 'dates toutes différentes');
  assert.equal(new Set(created.map((i) => i.id)).size, 3);
  assert.equal(app.run('getItems().length'), 3);
});

test('captureItems : ajoute aux éléments existants, nettoie, ignore le vide', () => {
  const app = createApp();
  app.run(`captureItem('Déjà là')`);
  assert.deepEqual(app.run(`captureItems(['  A   B ', '', '   ', 42, null, 'C']).map((i) => i.title)`), ['A B', 'C']);
  assert.equal(app.run('getItems().length'), 3);
  assert.deepEqual(app.run(`captureItems([])`), []);
  assert.deepEqual(app.run(`captureItems('pas un tableau')`), []);
  assert.deepEqual(app.run(`captureItems(['x'.repeat(900)])[0].title.length`), 500);
});

test('captureItems : une écriture qui échoue ne crée rien (tout ou rien)', () => {
  const app = createApp();
  app.run(`captureItem('Déjà là')`);
  const before = app.store.gtd_items;
  app.store.__failWrites = true;
  assert.equal(app.run(`captureItems(['A', 'B', 'C'])`), null);
  app.store.__failWrites = false;
  assert.equal(app.store.gtd_items, before);
});

test('dictée : consentement refusé par défaut, validé et conservé à l’import', () => {
  const app = createApp();
  assert.equal(app.run('getSettings().voiceConsent'), false);
  app.set('gtd_settings', { voiceConsent: 'oui' });
  assert.equal(app.run('getSettings().voiceConsent'), false, 'valeur invalide : retombe sur « non »');
  app.set('gtd_settings', { voiceConsent: true });
  const good = app.run('collectExportData()');
  const other = createApp();
  other.run(`importData(${J(J(good))})`);
  assert.equal(other.run('getSettings().voiceConsent'), true);
  const bad = JSON.parse(J(good));
  bad.settings.voiceConsent = 'peut-être';
  assert.throws(() => createApp().run(`importData(${J(J(bad))})`), /Choix de dictée invalide/);
  const old = JSON.parse(J(good));
  delete old.settings.voiceConsent;
  assert.doesNotThrow(() => createApp().run(`importData(${J(J(old))})`));
});
