const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, item, project } = require('./helpers');

const TODAY = '2026-11-18'; // mercredi
const J = (v) => JSON.stringify(v);

// --- Édition ---------------------------------------------------------------------------------------

test('editItem : ne change que les champs fournis et valide tout', () => {
  const app = createApp();
  const i = item({ title: 'Ancien', context: '@maison', timeMin: 5 });
  const r = app.run(`editItem(${J(i)}, { title: '  Nouveau   titre ', notes: ' voir https://exemple.fr ', energy: 'high', dueDate: '2026-12-01' }, [])`);
  assert.equal(r.title, 'Nouveau titre');
  assert.equal(r.notes, 'voir https://exemple.fr');
  assert.equal(r.energy, 'high');
  assert.equal(r.dueDate, '2026-12-01');
  assert.equal(r.context, '@maison'); // intact
  assert.equal(r.timeMin, 5);
  assert.throws(() => app.run(`editItem(${J(i)}, { title: '   ' }, [])`), /titre/);
  assert.throws(() => app.run(`editItem(${J(i)}, { timeMin: 5000 }, [])`), /Durée/);
  assert.throws(() => app.run(`editItem(${J(i)}, { dueDate: '2026-13-01' }, [])`), /Date/);
  assert.throws(() => app.run(`editItem(${J(i)}, { notes: 42 }, [])`), /Notes/);
  assert.throws(() => app.run(`editItem(${J(i)}, { projectId: 'fantome' }, [])`), /Projet introuvable/);
  assert.equal(app.run(`editItem(${J(i)}, { context: '' }, []).context`), null);
});

test('editItem : une attente garde un nom, la répétition est réservée aux actions suivantes', () => {
  const app = createApp();
  const w = item({ status: 'waiting', waitingFor: 'Marie' });
  assert.throws(() => app.run(`editItem(${J(w)}, { waitingFor: ' ' }, [])`), /qui vous attendez/);
  assert.equal(app.run(`editItem(${J(w)}, { waitingFor: 'Paul' }, []).waitingFor`), 'Paul');
  assert.throws(() => app.run(`editItem(${J(w)}, { repeat: { unit: 'week', every: 1 } }, [])`), /actions suivantes/);
  const n = item();
  assert.deepEqual(app.run(`editItem(${J(n)}, { repeat: { unit: 'week', every: 2 } }, []).repeat`), { unit: 'week', every: 2 });
  assert.equal(app.run(`editItem(${J(n)}, { repeat: null }, []).repeat`), null);
  assert.throws(() => app.run(`editItem(${J(n)}, { repeat: { unit: 'siècle', every: 1 } }, [])`), /Répétition/);
  assert.throws(() => app.run(`editItem(${J(n)}, { repeat: { unit: 'day', every: 0 } }, [])`), /Répétition/);
});

test('editProject : domaine et objectif doivent exister et être du bon niveau', () => {
  const app = createApp();
  const horizons = [{ id: 'a1', level: 'areas', title: 'Santé' }, { id: 'g1', level: 'goals', title: '10 km' }];
  const p = project();
  const r = app.run(`editProject(${J(p)}, { title: 'Nouveau', outcome: 'Fini', areaId: 'a1', goalId: 'g1' }, ${J(horizons)})`);
  assert.deepEqual([r.title, r.outcome, r.areaId, r.goalId], ['Nouveau', 'Fini', 'a1', 'g1']);
  assert.throws(() => app.run(`editProject(${J(p)}, { areaId: 'g1' }, ${J(horizons)})`), /Horizon introuvable/);
  assert.throws(() => app.run(`editProject(${J(p)}, { title: '' }, ${J(horizons)})`), /titre/);
  assert.equal(app.run(`editProject(${J(r)}, { areaId: '' }, ${J(horizons)}).areaId`), null);
});

test('applyItemEdit / applyProjectEdit : enregistrent, et refusent sans rien écrire', () => {
  const app = createApp();
  const it = app.run(`addNextAction('Appeler')`);
  app.run(`applyItemEdit('${it.id}', { notes: 'important' })`);
  assert.equal(app.run('getItems()[0].notes'), 'important');
  const before = app.store.gtd_items;
  assert.throws(() => app.run(`applyItemEdit('${it.id}', { timeMin: -1 })`), /Durée/);
  assert.equal(app.store.gtd_items, before);
  assert.throws(() => app.run(`applyItemEdit('nope', {})`), /introuvable/);
  const p = app.run(`addProject('Projet')`);
  app.run(`applyProjectEdit('${p.id}', { outcome: 'Résultat' })`);
  assert.equal(app.run('getProjects()[0].outcome'), 'Résultat');
});

test('capture : peut recevoir des notes (partage depuis une autre application)', () => {
  const app = createApp();
  const it = app.run(`captureItem('Article à lire', 'https://exemple.fr/a')`);
  assert.equal(it.notes, 'https://exemple.fr/a');
  assert.equal(app.run(`captureItem('Sans notes').notes`), '');
});

// --- Récurrence ------------------------------------------------------------------------------------

test('addMonthsISO : garde le jour, sinon le dernier jour du mois, sans dérive', () => {
  const app = createApp();
  assert.equal(app.run(`addMonthsISO('2026-01-31', 1)`), '2026-02-28');
  assert.equal(app.run(`addMonthsISO('2028-01-31', 1)`), '2028-02-29'); // année bissextile
  assert.equal(app.run(`addMonthsISO('2026-11-15', 3)`), '2027-02-15');
  assert.equal(app.run(`addMonthsISO('2026-12-10', 1)`), '2027-01-10');
  assert.equal(app.run(`addMonthsISO('2026-03-31', -1)`), '2026-02-28');
});

test('nextOccurrence : toujours après aujourd’hui, calculée depuis la date de base', () => {
  const app = createApp();
  const next = (base, repeat) => app.run(`nextOccurrence('${base}', ${J(repeat)}, '${TODAY}')`);
  assert.equal(next(TODAY, { unit: 'day', every: 1 }), '2026-11-19');
  assert.equal(next('2026-11-20', { unit: 'week', every: 1 }), '2026-11-27'); // échéance future : une occurrence après
  assert.equal(next('2026-10-01', { unit: 'week', every: 1 }), '2026-11-19'); // en retard : saute les occurrences passées
  assert.equal(next('2026-01-31', { unit: 'month', every: 1 }), '2026-11-30'); // 31 janvier → fin de mois, pas de dérive vers le 28
  assert.equal(next('2025-11-18', { unit: 'year', every: 1 }), '2027-11-18');
  assert.equal(next(TODAY, { unit: 'day', every: 3 }), '2026-11-21');
});

test('completeWithRepeat : crée l’occurrence suivante, une action simple n’en crée pas', () => {
  const app = createApp();
  const rep = item({ title: 'Arroser', dueDate: '2026-11-18', repeat: { unit: 'week', every: 1 }, context: '@maison' });
  const r = app.run(`completeWithRepeat(${J(rep)}, '${TODAY}')`);
  assert.equal(r.done.status, 'done');
  assert.equal(r.done.doneAt, TODAY);
  assert.equal(r.done.repeat, null);
  assert.equal(r.next.status, 'next');
  assert.equal(r.next.dueDate, '2026-11-25');
  assert.equal(r.next.context, '@maison');
  assert.notEqual(r.next.id, rep.id);
  assert.deepEqual(r.next.repeat, { unit: 'week', every: 1 });
  assert.equal(app.run(`completeWithRepeat(${J(item())}, '${TODAY}')`).next, null);
  const noDue = app.run(`completeWithRepeat(${J(item({ repeat: { unit: 'day', every: 2 } }))}, '${TODAY}')`);
  assert.equal(noDue.next.dueDate, '2026-11-20'); // sans échéance : à partir d'aujourd'hui
});

test('completeAction : une seule écriture, l’occurrence suivante apparaît', () => {
  const app = createApp();
  const a = app.run(`addNextAction('Payer le loyer', { dueDate: '2026-11-18' })`);
  app.run(`applyItemEdit('${a.id}', { repeat: { unit: 'month', every: 1 } })`);
  app.run(`completeAction('${a.id}')`);
  const items = app.run('getItems()');
  assert.equal(items.length, 2);
  assert.equal(items.find((i) => i.status === 'done').id, a.id);
  assert.equal(items.find((i) => i.status === 'next').dueDate, '2026-12-18');
  assert.throws(() => app.run(`completeAction('nope')`), /introuvable/);
});

// --- Historique ------------------------------------------------------------------------------------

test('doneStats : cette semaine (depuis lundi), semaine dernière, total', () => {
  const app = createApp();
  const items = [
    item({ status: 'done', doneAt: '2026-11-18' }),
    item({ status: 'done', doneAt: '2026-11-16' }), // lundi : compte cette semaine
    item({ status: 'done', doneAt: '2026-11-15' }), // dimanche : semaine dernière
    item({ status: 'done', doneAt: '2026-11-09' }), // lundi précédent : semaine dernière
    item({ status: 'done', doneAt: '2026-11-08' }), // avant
    item({ status: 'next' }),
  ];
  assert.deepEqual(app.run(`doneStats(${J(items)}, '${TODAY}')`), { total: 5, thisWeek: 2, lastWeek: 2 });
});

test('groupDoneByDate : du plus récent au plus ancien, regroupé par jour', () => {
  const app = createApp();
  const items = [item({ status: 'done', doneAt: '2026-11-10' }), item({ status: 'done', doneAt: '2026-11-18' }), item({ status: 'done', doneAt: '2026-11-18' }), item({ status: 'next' })];
  const g = app.run(`groupDoneByDate(${J(items)}).map(x => [x.date, x.items.length])`);
  assert.deepEqual(g, [['2026-11-18', 2], ['2026-11-10', 1]]);
});

test('purgeDone : supprime seulement les terminées de plus de N jours', () => {
  const app = createApp();
  app.set('gtd_items', [item({ id: 'old', status: 'done', doneAt: '2026-08-01' }), item({ id: 'recent', status: 'done', doneAt: '2026-11-01' }), item({ id: 'open', status: 'next' })]);
  assert.equal(app.run('purgeDone(90)'), 1);
  assert.deepEqual(app.run('getItems().map(i => i.id)'), ['recent', 'open']);
  assert.equal(app.run('purgeDone(90)'), 0);
});

test('reopenItem remet une terminée dans les actions suivantes', () => {
  const app = createApp();
  app.set('gtd_items', [item({ id: 'x', status: 'done', doneAt: '2026-11-10' })]);
  app.run(`reopenItem('x')`);
  assert.deepEqual(app.run('[getItems()[0].status, getItems()[0].doneAt]'), ['next', null]);
});

// --- Import / réglages -------------------------------------------------------------------------------

test('import : la répétition est validée, les anciennes sauvegardes sans répétition restent valides', () => {
  const app = createApp();
  const base = { app: 'GTD', schemaVersion: 1, items: [item({ id: 'i1' })], projects: [], horizons: [], reviews: [] };
  assert.doesNotThrow(() => app.run(`importData(${J(J(base))})`));
  const ok = { ...base, items: [{ ...base.items[0], repeat: { unit: 'week', every: 2 } }] };
  assert.doesNotThrow(() => app.run(`importData(${J(J(ok))})`));
  const bad = { ...base, items: [{ ...base.items[0], repeat: { unit: 'jamais', every: 2 } }] };
  assert.throws(() => app.run(`importData(${J(J(bad))})`), /Répétition/);
  const badDay = { ...base, settings: { reviewDay: 9 } };
  assert.throws(() => app.run(`importData(${J(J(badDay))})`), /Jour de revue/);
});

test('réglages : jour et heure de revue par défaut, valeurs invalides corrigées', () => {
  const app = createApp();
  assert.deepEqual(app.run('[getSettings().reviewDay, getSettings().reviewTime]'), [5, '16:00']);
  app.set('gtd_settings', { reviewDay: 12, reviewTime: '25:99' });
  assert.deepEqual(app.run('[getSettings().reviewDay, getSettings().reviewTime]'), [5, '16:00']);
});

// --- Agenda (.ics) ---------------------------------------------------------------------------------

test('buildReviewICS : événement hebdomadaire au bon jour, avec alarme', () => {
  const app = createApp(); // mercredi 18/11/2026 12:00
  const ics = app.run(`buildReviewICS({ reviewDay: 5, reviewTime: '16:00' }, 'https://exemple.fr/GTD/')`);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20261120T160000/); // vendredi 20
  assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=FR/);
  assert.match(ics, /BEGIN:VALARM/);
  assert.match(ics, /\r\nEND:VCALENDAR\r\n$/);
  // Si l'heure est déjà passée aujourd'hui, la première occurrence est la semaine suivante.
  const wed = app.run(`buildReviewICS({ reviewDay: 3, reviewTime: '08:00' })`);
  assert.match(wed, /DTSTART:20261125T080000/);
  const sameDayLater = app.run(`buildReviewICS({ reviewDay: 3, reviewTime: '18:00' })`);
  assert.match(sameDayLater, /DTSTART:20261118T180000/);
});

test('buildItemICS : journée entière, échappement, répétition reprise, erreur sans échéance', () => {
  const app = createApp();
  const i = item({ id: 'abc', title: 'Appeler Paul, Marie; urgent', dueDate: '2026-12-31', repeat: { unit: 'month', every: 2 }, notes: 'ligne 1\nligne 2' });
  const ics = app.run(`buildItemICS(${J(i)}, 'https://exemple.fr/')`);
  assert.match(ics, /DTSTART;VALUE=DATE:20261231/);
  assert.match(ics, /DTEND;VALUE=DATE:20270101/);
  assert.match(ics, /RRULE:FREQ=MONTHLY;INTERVAL=2/);
  assert.match(ics, /SUMMARY:Appeler Paul\\, Marie\\; urgent/);
  assert.match(ics, /DESCRIPTION:ligne 1\\nligne 2\\nhttps:\/\/exemple.fr\//);
  assert.match(ics, /UID:gtd-abc@gtd/);
  assert.throws(() => app.run(`buildItemICS(${J(item())})`), /pas d’échéance/);
});

test('icsFold : lignes de 75 caractères au plus, reconstituables', () => {
  const app = createApp();
  const long = 'SUMMARY:' + 'é'.repeat(200);
  const folded = app.run(`icsFold(${J(long)})`);
  for (const line of folded.split('\r\n')) assert.ok(Array.from(line).length <= 75, 'ligne trop longue');
  assert.equal(folded.replace(/\r\n /g, ''), long);
});

// --- Synchronisation WebDAV ------------------------------------------------------------------------

// Faux serveur : un seul fichier, ETag qui change à chaque écriture, authentification Basic.
function fakeServer({ user = 'moi', pass = 'secret', fail = null } = {}) {
  const state = { body: null, etag: null, version: 0, calls: [] };
  const fetchImpl = async (url, opts) => {
    state.calls.push({ url, ...opts });
    if (fail === 'network') throw new TypeError('Failed to fetch');
    const expected = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
    if (opts.headers.Authorization !== expected) return { status: 401, ok: false, headers: { get: () => null }, text: async () => '' };
    if (opts.method === 'GET') {
      if (state.body === null) return { status: 404, ok: false, headers: { get: () => null }, text: async () => '' };
      return { status: 200, ok: true, headers: { get: (h) => (h === 'ETag' ? state.etag : null) }, text: async () => state.body };
    }
    if (opts.method === 'PUT') {
      if (opts.headers['If-Match'] && opts.headers['If-Match'] !== state.etag) return { status: 412, ok: false, headers: { get: () => null }, text: async () => '' };
      state.body = opts.body;
      state.version++;
      state.etag = `"v${state.version}"`;
      return { status: state.version === 1 ? 201 : 204, ok: true, headers: { get: (h) => (h === 'ETag' ? state.etag : null) }, text: async () => '' };
    }
    return { status: 405, ok: false, headers: { get: () => null }, text: async () => '' };
  };
  return { state, fetchImpl };
}

function setup(app, extra = {}) {
  app.set('gtd_sync', { url: 'https://dav.exemple.fr/gtd.json', user: 'moi', pass: 'secret', ...extra });
}

test('sync : le premier envoi crée le fichier avec les identifiants en Basic', async () => {
  const app = createApp();
  setup(app);
  app.run(`captureItem('À synchroniser')`);
  const srv = fakeServer();
  app.sandbox.__fetch = srv.fetchImpl;
  await app.run('syncPush({ fetchImpl: __fetch })');
  assert.equal(srv.state.version, 1);
  const sent = JSON.parse(srv.state.body);
  assert.equal(sent.app, 'GTD');
  assert.equal(sent.items[0].title, 'À synchroniser');
  assert.ok(!JSON.stringify(sent).includes('secret'), 'les identifiants ne doivent jamais partir dans le fichier');
  const cfg = app.run('getSyncConfig()');
  assert.equal(cfg.remoteStamp, sent.exportedAt);
  assert.equal(cfg.etag, '"v1"');
  assert.ok(cfg.lastSyncAt);
  assert.ok(app.run('getSettings().lastBackupAt'), 'un envoi réussi compte comme sauvegarde');
});

test('sync : un deuxième envoi passe, avec If-Match', async () => {
  const app = createApp();
  setup(app);
  const srv = fakeServer();
  app.sandbox.__fetch = srv.fetchImpl;
  await app.run('syncPush({ fetchImpl: __fetch })');
  app.run(`captureItem('Deuxième')`);
  await app.run('syncPush({ fetchImpl: __fetch })');
  assert.equal(srv.state.version, 2);
  const put = srv.state.calls.filter((c) => c.method === 'PUT')[1];
  assert.equal(put.headers['If-Match'], '"v1"');
  assert.equal(JSON.parse(srv.state.body).items.length, 1);
});

test('sync : refuse d’écraser une version que cet appareil n’a pas vue, sauf envoi forcé', async () => {
  const a = createApp();
  setup(a);
  const srv = fakeServer();
  a.sandbox.__fetch = srv.fetchImpl;
  a.run(`captureItem('Depuis A')`);
  await a.run('syncPush({ fetchImpl: __fetch })');

  const b = createApp({ now: new Date(2026, 10, 19, 9, 0, 0) });
  setup(b);
  b.sandbox.__fetch = srv.fetchImpl;
  b.run(`captureItem('Depuis B')`);
  await assert.rejects(b.run('syncPush({ fetchImpl: __fetch })'), (e) => e.code === 'conflict');
  assert.equal(srv.state.version, 1, 'le serveur ne doit pas avoir changé');
  await b.run('syncPush({ force: true, fetchImpl: __fetch })');
  assert.equal(srv.state.version, 2);
  assert.equal(JSON.parse(srv.state.body).items[0].title, 'Depuis B');
});

test('sync : 412 sur If-Match est signalé comme un conflit', async () => {
  const app = createApp();
  setup(app);
  const srv = fakeServer();
  app.sandbox.__fetch = srv.fetchImpl;
  await app.run('syncPush({ fetchImpl: __fetch })');
  // Quelqu'un d'autre écrit entre la lecture et l'envoi : on simule en changeant l'ETag côté serveur après la lecture.
  const realFetch = srv.fetchImpl;
  app.sandbox.__fetch = async (url, opts) => {
    const res = await realFetch(url, opts);
    if (opts.method === 'GET') srv.state.etag = '"autre"';
    return res;
  };
  await assert.rejects(app.run('syncPush({ fetchImpl: __fetch })'), (e) => e.code === 'conflict');
});

test('sync : récupérer montre un aperçu sans rien modifier, puis applique avec copie de sécurité', async () => {
  const a = createApp();
  setup(a);
  const srv = fakeServer();
  a.sandbox.__fetch = srv.fetchImpl;
  a.run(`captureItem('Un')`);
  a.run(`captureItem('Deux')`);
  await a.run('syncPush({ fetchImpl: __fetch })');

  const b = createApp();
  setup(b);
  b.sandbox.__fetch = srv.fetchImpl;
  b.run(`captureItem('Local à remplacer')`);
  const before = b.store.gtd_items;
  const pull = await b.run('syncPull({ fetchImpl: __fetch })');
  assert.equal(pull.preview.items, 2);
  assert.equal(b.store.gtd_items, before, 'rien ne change avant confirmation');
  b.sandbox.__pull = pull;
  b.run('applySyncPull(__pull)');
  assert.deepEqual(b.run('getItems().map(i => i.title)'), ['Un', 'Deux']);
  assert.equal(b.run('getLocalBackup().snapshot.items[0].title'), 'Local à remplacer');
  assert.equal(b.run('getSyncConfig().remoteStamp'), pull.stamp);
  assert.equal(b.run('getSyncConfig().pass'), 'secret', 'les identifiants survivent à un import');
  // Après avoir récupéré, un envoi ne rencontre plus de conflit.
  await b.run('syncPush({ fetchImpl: __fetch })');
});

test('sync : erreurs claires (réseau, identifiants, fichier absent, fichier invalide, adresse)', async () => {
  const app = createApp();
  setup(app);
  app.sandbox.__fetch = fakeServer({ fail: 'network' }).fetchImpl;
  await assert.rejects(app.run('syncPush({ fetchImpl: __fetch })'), /injoignable.*CORS/);

  setup(app, { pass: 'mauvais' });
  app.sandbox.__fetch = fakeServer().fetchImpl;
  await assert.rejects(app.run('syncPush({ fetchImpl: __fetch })'), (e) => e.code === 'auth' && /Identifiants refusés/.test(e.message));

  setup(app);
  app.sandbox.__fetch = fakeServer().fetchImpl;
  await assert.rejects(app.run('syncPull({ fetchImpl: __fetch })'), (e) => e.code === 'missing');

  const srv = fakeServer();
  srv.state.body = '{"app":"Autre"}';
  app.sandbox.__fetch = srv.fetchImpl;
  await assert.rejects(app.run('syncPull({ fetchImpl: __fetch })'), /Fichier invalide/);

  for (const bad of ['pas une adresse', 'http://exemple.fr/gtd.json', 'ftp://exemple.fr/x']) {
    app.set('gtd_sync', { url: bad, user: 'moi', pass: 'secret' });
    await assert.rejects(app.run('syncPush({ fetchImpl: __fetch })'), /Adresse invalide|https/);
  }
  app.set('gtd_sync', { url: 'http://localhost:8080/gtd.json', user: 'moi', pass: 'secret' });
  app.sandbox.__fetch = fakeServer().fetchImpl;
  await app.run('syncPush({ fetchImpl: __fetch })'); // http est accepté pour localhost
});

test('sync : les identifiants ne sont ni exportés, ni dans le code de transfert, mais effacés avec les données', async () => {
  const app = createApp();
  setup(app);
  app.run(`captureItem('x')`);
  assert.ok(!JSON.stringify(app.run('collectExportData()')).includes('secret'));
  const code = await app.run('buildTransferCode()');
  const json = await app.run(`readTransferCode(${J(code)})`);
  assert.ok(!json.includes('secret'));
  app.run('eraseAllData()');
  assert.equal(app.store.gtd_sync, undefined);
});
