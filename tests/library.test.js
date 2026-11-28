const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const J = (v) => JSON.stringify(v);

// Une bibliothèque de test avec deux entrées, injectée à la place de celle de l'application.
const TWO = `
  builtinTemplates = () => [
    { key: 'a', name: 'Modèle A', description: 'Premier', steps: [{ title: 'Un', kind: 'action' }], timer: null },
    { key: 'b', name: 'Modèle B', description: 'Second', steps: [{ title: 'Deux', kind: 'action' }, { title: 'Trois', kind: 'action' }], timer: null },
  ];
`;

// --- Bibliothèque ------------------------------------------------------------------------------------

test('la bibliothèque fournie est valide : clés uniques et stables, descriptions, modèles corrects', () => {
  const app = createApp();
  const entries = app.run('builtinTemplates()');
  assert.ok(entries.length >= 1);
  const keys = entries.map((e) => e.key);
  assert.equal(new Set(keys).size, keys.length, 'clés uniques');
  assert.ok(keys.includes('enseignement-continu'), 'la clé publiée ne doit jamais changer');
  for (const e of entries) {
    assert.match(e.key, /^[a-z0-9-]+$/, e.key);
    assert.ok(e.description && e.description.length > 10, `${e.key} sans description`);
    assert.doesNotThrow(() => app.run(`cleanTemplate(${J(e)})`), e.key);
  }
});

test('libraryStatus : déjà ajouté (par clé ou, avant la bibliothèque, par nom) et nouveau', () => {
  const app = createApp();
  app.run(TWO);
  const status = (templates, seen) => app.run(`libraryStatus(builtinTemplates(), ${J(templates)}, ${J(seen)}).map((e) => [e.key, e.added, e.isNew])`);
  assert.deepEqual(status([], []), [['a', false, true], ['b', false, true]]);
  assert.deepEqual(status([], ['a']), [['a', false, false], ['b', false, true]]);
  assert.deepEqual(status([{ libraryKey: 'a', name: 'Renommé par l’utilisateur' }], []), [['a', true, false], ['b', false, true]]);
  assert.deepEqual(status([{ name: 'Modèle B' }], []), [['a', false, true], ['b', true, false]]); // copie d'avant la bibliothèque
  assert.deepEqual(status([{ libraryKey: 'x', name: 'Modèle B' }], []), [['a', false, true], ['b', false, true]]); // autre clé : pas ce modèle
});

test('première utilisation : le modèle fourni est copié avec sa clé, tout est marqué vu', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  assert.equal(app.run('getTemplates()[0].libraryKey'), 'enseignement-continu');
  assert.deepEqual(app.run('getSettings().librarySeen'), ['enseignement-continu']);
  assert.equal(app.run('libraryNewCount()'), 0);
  const [entry] = app.run('libraryItems()');
  assert.deepEqual([entry.added, entry.isNew], [true, false]);
});

test('un modèle ajouté plus tard à la bibliothèque est « nouveau » chez ceux qui ont déjà démarré', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  assert.equal(app.run('libraryNewCount()'), 0);
  app.run(TWO.replace("key: 'a'", "key: 'enseignement-continu'")); // la bibliothèque s'agrandit d'une entrée « b »
  assert.equal(app.run('libraryNewCount()'), 1);
  assert.equal(app.run('libraryItems().find((e) => e.key === "b").isNew'), true);
  app.run('markLibrarySeen()');
  assert.equal(app.run('libraryNewCount()'), 0, 'consultée : plus nouveau');
  assert.equal(app.run('libraryItems().find((e) => e.key === "b").added'), false, 'mais pas ajouté pour autant');
});

test('utilisateur d’avant la bibliothèque : le modèle qu’il a déjà n’est pas « nouveau »', () => {
  const app = createApp();
  // État d'avant : modèles copiés, réglage de bibliothèque absent.
  app.set('gtd_templates', [{ id: 't1', createdAt: '2026-11-01T00:00:00.000Z', name: 'Enseignement continu', steps: [{ title: 'A', kind: 'action' }], timer: null }]);
  app.set('gtd_settings', { templatesSeeded: true });
  assert.equal(app.run('getSettings().librarySeen'), null);
  assert.equal(app.run('libraryNewCount()'), 0);
  // Même s'il l'avait supprimé : la clé existait déjà, elle n'est pas présentée comme nouvelle.
  app.set('gtd_templates', []);
  assert.equal(app.run('libraryNewCount()'), 0);
  assert.equal(app.run('libraryItems()[0].added'), false);
});

test('nouvel utilisateur qui n’a rien démarré : tout est nouveau', () => {
  const app = createApp();
  assert.equal(app.run('libraryNewCount()'), 1);
});

test('addLibraryTemplate : ajoute une copie indépendante, plusieurs fois possible, clé inconnue refusée', () => {
  const app = createApp();
  app.run(TWO);
  const added = app.run(`addLibraryTemplate('b')`);
  assert.equal(added.name, 'Modèle B');
  assert.equal(added.libraryKey, 'b');
  assert.equal(app.run('getTemplates().length'), 1);
  assert.equal(app.run('libraryItems().find((e) => e.key === "b").added'), true);
  // Modifier la copie ne touche pas à la bibliothèque.
  app.run(`saveTemplate(${J({ id: added.id, name: 'Ma version', steps: [{ title: 'Autre', kind: 'action' }], timer: null })})`);
  assert.equal(app.run('getTemplates()[0].name'), 'Ma version');
  assert.equal(app.run('getTemplates()[0].libraryKey'), 'b', 'le lien avec la bibliothèque survit à un renommage');
  assert.equal(app.run('builtinTemplates().find((e) => e.key === "b").name'), 'Modèle B');
  assert.equal(app.run('libraryItems().find((e) => e.key === "b").added'), true, 'renommé, toujours reconnu comme ajouté');
  app.run(`addLibraryTemplate('b')`);
  assert.equal(app.run('getTemplates().length'), 2);
  assert.throws(() => app.run(`addLibraryTemplate('zzz')`), /introuvable dans la bibliothèque/);
  assert.equal(app.run('getSettings().librarySeen.includes("a")'), true, 'ajouter marque la bibliothèque comme vue');
});

test('supprimer un modèle ne le supprime pas de la bibliothèque, et il ne revient pas tout seul', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  app.run(`removeTemplate(getTemplates()[0].id)`);
  app.run('ensureDefaultTemplates()');
  assert.equal(app.run('getTemplates().length'), 0);
  assert.equal(app.run('libraryItems()[0].added'), false);
  app.run(`addLibraryTemplate('enseignement-continu')`);
  assert.equal(app.run('getTemplates().length'), 1);
});

// --- Dupliquer ---------------------------------------------------------------------------------------

test('duplicateDraft : copie indépendante, sans identifiant, nom « Copie de … » limité à 80 caractères', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  const original = app.run('getTemplates()[0]');
  const draft = app.run(`duplicateDraft(getTemplates()[0])`);
  assert.equal(draft.name, 'Copie de Enseignement continu');
  assert.equal(draft.id, undefined);
  assert.equal(draft.libraryKey, undefined);
  assert.equal(draft.steps.length, 7);
  assert.deepEqual(draft.timer, original.timer);
  assert.doesNotThrow(() => app.run(`cleanTemplate(${J(draft)})`));
  draft.steps[0].title = 'Modifié';
  assert.equal(app.run('getTemplates()[0].steps[0].title'), 'Recevoir l’audio', 'l’original est intact');
  const long = app.run(`duplicateDraft(${J({ name: 'x'.repeat(80), steps: [{ title: 'A', kind: 'action' }], timer: null })}).name`);
  assert.equal(long.length, 80);
});

test('enregistrer une copie crée un second modèle sans lien avec la bibliothèque', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  app.run(`saveTemplate(duplicateDraft(getTemplates()[0]))`);
  const all = app.run('getTemplates()');
  assert.equal(all.length, 2);
  assert.equal(all[1].name, 'Copie de Enseignement continu');
  assert.equal(all[1].libraryKey, undefined);
  assert.notEqual(all[0].id, all[1].id);
});

// --- Partage -----------------------------------------------------------------------------------------

test('templateToShare : seul le contenu du modèle voyage', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  const shared = app.run('templateToShare(getTemplates()[0])');
  assert.deepEqual(Object.keys(shared).sort(), ['app', 'kind', 'schemaVersion', 'template']);
  assert.deepEqual(Object.keys(shared.template).sort(), ['name', 'steps', 'timer']);
  const text = J(shared);
  assert.ok(!/"id"|createdAt|libraryKey/.test(text), 'ni identifiant, ni date, ni clé de bibliothèque');
});

test('code de partage : aller-retour fidèle, renvois et délai conservés', async () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  const original = app.run('cleanTemplate(getTemplates()[0])');
  const code = await app.run('buildTemplateCode(getTemplates()[0])');
  assert.match(code, /^GTDM1:/);
  assert.ok(code.length < 2000, 'un code court, à copier-coller');
  const back = await app.run(`readSharedTemplate(${J(code)})`);
  assert.deepEqual(back, original);
  // Espaces et retours à la ligne ajoutés par une messagerie : acceptés.
  const wrapped = code.replace(/(.{40})/g, '$1\n  ');
  assert.deepEqual(await app.run(`readSharedTemplate(${J('  ' + wrapped + '\n')})`), original);
});

test('fichier de partage (JSON brut) : aller-retour fidèle', async () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  const json = J(app.run('templateToShare(getTemplates()[0])'));
  const back = await app.run(`readSharedTemplate(${J(json)})`);
  assert.equal(back.name, 'Enseignement continu');
  assert.equal(back.steps.length, 7);
});

test('un modèle importé est nettoyé : champs inconnus, identifiant et clé de bibliothèque ignorés', async () => {
  const app = createApp();
  const hostile = {
    app: 'GTD', kind: 'template', schemaVersion: 1,
    template: { id: 'pirate', libraryKey: 'enseignement-continu', name: '  Mon   modèle ', secret: 'x', steps: [{ title: ' Étape ', kind: 'action', extra: 1 }], timer: null },
  };
  const t = await app.run(`readSharedTemplate(${J(J(hostile))})`);
  assert.deepEqual(t, { name: 'Mon modèle', steps: [{ title: 'Étape', kind: 'action', waitingFor: null, ask: null }], timer: null });
});

test('import d’un modèle : messages précis pour tout ce qui n’est pas un bon modèle', async () => {
  const app = createApp();
  const ok = { app: 'GTD', kind: 'template', schemaVersion: 1, template: { name: 'M', steps: [{ title: 'A', kind: 'action' }], timer: null } };
  const bad = async (value, re) => {
    await assert.rejects(app.run(`readSharedTemplate(${J(typeof value === 'string' ? value : J(value))})`), re);
  };
  await bad('du texte quelconque', /pas un modèle GTD/);
  await bad('{"a": 1}', /Ce n’est pas un modèle GTD/);
  await bad({ ...ok, app: 'Autre' }, /Ce n’est pas un modèle GTD/);
  await bad({ ...ok, kind: 'sauvegarde' }, /Ce n’est pas un modèle GTD/);
  await bad({ ...ok, schemaVersion: 9 }, /Version de modèle inconnue/);
  await bad({ ...ok, template: { ...ok.template, steps: [] } }, /au moins une étape/);
  await bad({ ...ok, template: { ...ok.template, name: '' } }, /besoin d’un nom/);
  await bad({ ...ok, template: { ...ok.template, steps: [{ title: 'A', kind: 'action', ask: { question: 'Q', options: [{ label: 'x', goto: 5 }, { label: 'y', goto: 'end' }] } }] } }, /n’existe pas/);
  await bad('GTDM1:AAAA', /Code invalide/);
  await bad('GTDM9:AAAA', /Code invalide/);
  await bad('GTDM0:!!!pas du base64!!!', /Code invalide/);
  await bad('x'.repeat(500 * 1024), /trop volumineux/);
  await bad(J({ ...ok, padding: 'x'.repeat(250 * 1024) }), /trop volumineux/);
});

test('un code piégé qui se décompresse en énorme est refusé sans tout charger', async () => {
  const app = createApp();
  const zlib = require('zlib');
  const bomb = zlib.gzipSync(Buffer.alloc(5 * 1024 * 1024, 'a')); // 5 Mo de « a » : quelques Ko compressés
  assert.ok(bomb.length < 10000);
  await assert.rejects(app.run(`readSharedTemplate(${J('GTDM1:' + bomb.toString('base64'))})`), /trop volumineux/);
});

test('nom de fichier d’export : sûr et lisible', () => {
  const app = createApp();
  assert.equal(app.run(`templateFileName('Enseignement continu')`), 'enseignement-continu.gtd-modele.json');
  assert.equal(app.run(`templateFileName('Café — Étude n°2 !')`), 'cafe-etude-n-2.gtd-modele.json');
  assert.equal(app.run(`templateFileName('../../etc/passwd')`), 'etc-passwd.gtd-modele.json');
  assert.equal(app.run(`templateFileName('   ')`), 'modele.gtd-modele.json');
  assert.ok(app.run(`templateFileName('x'.repeat(200))`).length <= 40 + '.gtd-modele.json'.length);
});

// --- Sauvegardes -------------------------------------------------------------------------------------

test('export → import : la clé de bibliothèque et les modèles vus sont conservés', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  const json = J(app.run('collectExportData()'));
  const other = createApp();
  other.run(`importData(${J(json)})`);
  assert.equal(other.run('getTemplates()[0].libraryKey'), 'enseignement-continu');
  assert.deepEqual(other.run('getSettings().librarySeen'), ['enseignement-continu']);
  assert.equal(other.run('libraryNewCount()'), 0);
});

test('import : clé de bibliothèque et liste « vus » invalides refusées ; anciennes sauvegardes acceptées', () => {
  const app = createApp();
  app.run('ensureDefaultTemplates()');
  const good = app.run('collectExportData()');
  const before = { ...app.store };
  const bad = (mutate, re) => {
    const copy = JSON.parse(J(good));
    mutate(copy);
    assert.throws(() => app.run(`importData(${J(J(copy))})`), re);
    assert.deepEqual(app.store, before);
  };
  bad((d) => (d.templates[0].libraryKey = 42), /Modèle invalide/);
  bad((d) => (d.templates[0].libraryKey = 'x'.repeat(61)), /Modèle invalide/);
  bad((d) => (d.settings.librarySeen = 'oui'), /Bibliothèque invalide/);
  bad((d) => (d.settings.librarySeen = [1, 2]), /Bibliothèque invalide/);
  const old = JSON.parse(J(good));
  delete old.settings.librarySeen;
  old.templates.forEach((t) => delete t.libraryKey);
  assert.doesNotThrow(() => app.run(`importData(${J(J(old))})`));
  const nul = JSON.parse(J(good));
  nul.settings.librarySeen = null;
  assert.doesNotThrow(() => app.run(`importData(${J(J(nul))})`));
});

test('réglages corrompus : librarySeen retombe sur « jamais initialisé »', () => {
  const app = createApp();
  app.set('gtd_settings', { librarySeen: 'oups' });
  assert.equal(app.run('getSettings().librarySeen'), null);
});
