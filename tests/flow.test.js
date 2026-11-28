const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const J = (v) => JSON.stringify(v);

// Joue une suite d'étapes sur un projet à cycle : chaque étape est terminée à une date donnée.
function player(app, template) {
  const start = app.run(`createFlowProject(${J(template)}, 'Enseignement', '2026-11-16')`);
  let project = start.project;
  let item = start.item;
  const log = [];
  return {
    get project() { return project; },
    get item() { return item; },
    log,
    complete(date, answer) {
      const r = app.run(`completeFlowStep(${J(project)}, ${J(item)}, ${J(answer || null)}, '${date}')`);
      project = r.project;
      item = r.nextItem;
      log.push({ date, step: project.flow.step, done: r.done });
      return r;
    },
  };
}

const builtin = (app) => app.run('builtinTemplates()[0]');

test('le modèle fourni est valide et décrit votre cycle', () => {
  const app = createApp();
  const t = builtin(app);
  const clean = app.run(`cleanTemplate(${J(t)})`);
  assert.equal(clean.name, 'Enseignement continu');
  assert.equal(clean.steps.length, 7);
  assert.deepEqual(clean.steps.map((s) => s.kind), ['waiting', 'action', 'action', 'action', 'action', 'action', 'waiting']);
  assert.deepEqual(clean.timer, { from: 0, to: 3, days: 3 });
  assert.equal(clean.steps[3].ask.options.length, 2);
  assert.equal(clean.steps[6].ask.result.label, 'Note obtenue');
});

test('cleanTemplate : refuse les modèles incohérents avec un message précis', () => {
  const app = createApp();
  const ok = () => ({ name: 'M', steps: [{ title: 'A', kind: 'action' }, { title: 'B', kind: 'action' }], timer: null });
  const bad = (mutate, re) => {
    const t = ok();
    mutate(t);
    assert.throws(() => app.run(`cleanTemplate(${J(t)})`), re);
  };
  assert.doesNotThrow(() => app.run(`cleanTemplate(${J(ok())})`));
  bad((t) => (t.name = '  '), /besoin d’un nom/);
  bad((t) => (t.steps = []), /au moins une étape/);
  bad((t) => (t.steps = Array.from({ length: 31 }, () => ({ title: 'x', kind: 'action' }))), /30 étapes/);
  bad((t) => (t.steps[1].title = ''), /L’étape 2 n’a pas de titre/);
  bad((t) => (t.steps[0].kind = 'magie'), /type inconnu/);
  bad((t) => (t.steps[0].kind = 'waiting'), /ce que vous attendez/);
  bad((t) => (t.steps[0].ask = { question: '', options: [] }), /la question est vide/);
  bad((t) => (t.steps[0].ask = { question: 'Q ?', options: [{ label: 'Oui', goto: 1 }] }), /deux à quatre/);
  bad((t) => (t.steps[0].ask = { question: 'Q ?', options: [{ label: 'Oui', goto: 1 }, { label: 'Non', goto: 9 }] }), /n’existe pas/);
  bad((t) => (t.steps[0].ask = { question: 'Q ?', options: [{ label: 'Oui', goto: 1, count: 'zzz' }, { label: 'Non', goto: 'end' }] }), /comptage inconnu/);
  bad((t) => (t.timer = { from: 1, to: 1, days: 3 }), /étape vers une étape suivante/);
  bad((t) => (t.timer = { from: 0, to: 5, days: 3 }), /étape vers une étape suivante/);
  bad((t) => (t.timer = { from: 0, to: 1, days: 0 }), /1 à 365 jours/);
});

test('démarrer un cycle : projet actif et première étape (attente de l’audio), sans échéance', () => {
  const app = createApp();
  const { project, item } = app.run(`createFlowProject(${J(builtin(app))}, '  Sciences — partie 1 ', '2026-11-16')`);
  assert.equal(project.title, 'Sciences — partie 1');
  assert.equal(project.status, 'active');
  assert.deepEqual([project.flow.step, project.flow.part, project.flow.round, project.flow.deadline], [0, 1, 1, null]);
  assert.equal(item.status, 'waiting');
  assert.equal(item.waitingFor, 'l’audio de l’enseignement');
  assert.equal(item.waitingSince, '2026-11-16');
  assert.equal(item.projectId, project.id);
  assert.equal(item.flowStep, 0);
  assert.equal(item.dueDate, null);
  assert.throws(() => app.run(`createFlowProject(${J(builtin(app))}, '   ', '2026-11-16')`), /nom de projet/);
});

test('recevoir l’audio démarre le délai de 3 jours : écouter, noter et résumer portent la même échéance', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  const r = p.complete('2026-11-17'); // audio reçu un mardi
  assert.equal(p.project.flow.clockStart, '2026-11-17');
  assert.equal(p.project.flow.deadline, '2026-11-20');
  assert.equal(r.nextItem.title, 'Écouter l’audio');
  assert.equal(r.nextItem.dueDate, '2026-11-20');
  p.complete('2026-11-18');
  assert.equal(p.item.title, 'Prendre des notes');
  assert.equal(p.item.dueDate, '2026-11-20');
  p.complete('2026-11-19');
  assert.equal(p.item.title, 'Faire le résumé et l’envoyer');
  assert.equal(p.item.dueDate, '2026-11-20');
});

test('envoyer le résumé dans les temps : le cycle est enregistré, la question est posée', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  p.complete('2026-11-17');
  p.complete('2026-11-18');
  p.complete('2026-11-19');
  assert.throws(() => p.complete('2026-11-19'), /Choisissez une réponse/); // la question exige une réponse
  assert.throws(() => p.complete('2026-11-19', { option: 7 }), /Choisissez une réponse/);
  p.complete('2026-11-19', { option: 0 }); // même partie
  const flow = p.project.flow;
  assert.deepEqual(flow.cycles, [{ part: 1, round: 1, start: '2026-11-17', end: '2026-11-19', days: 2, onTime: true }]);
  assert.deepEqual([flow.step, flow.part, flow.round], [0, 1, 2]);
  assert.equal(flow.deadline, null);
  assert.equal(p.item.title, 'Recevoir l’audio');
  assert.equal(p.item.status, 'waiting');
  assert.equal(p.item.dueDate, null);
});

test('un résumé envoyé trop tard est compté en retard', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  p.complete('2026-11-17');
  p.complete('2026-11-18');
  p.complete('2026-11-19');
  p.complete('2026-11-21', { option: 0 }); // 4 jours après la réception
  const c = p.project.flow.cycles[0];
  assert.deepEqual([c.days, c.onTime], [4, false]);
  const sum = app.run(`flowSummary(${J(p.project.flow)}, '2026-11-21')`);
  assert.deepEqual([sum.cycles, sum.onTime], [1, 0]);
});

test('le jour de la réception compte : résumé envoyé le jour 3 est dans les temps, le jour 4 non', () => {
  const app = createApp();
  const run = (sendDate) => {
    const p = player(app, builtin(app));
    p.complete('2026-11-10');
    p.complete('2026-11-10');
    p.complete('2026-11-10');
    p.complete(sendDate, { option: 0 });
    return p.project.flow.cycles[0].onTime;
  };
  assert.equal(run('2026-11-13'), true);
  assert.equal(run('2026-11-14'), false);
});

test('partie terminée : on passe à la préparation du test, sans échéance de cycle', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  for (const d of ['2026-11-17', '2026-11-18', '2026-11-19']) p.complete(d);
  p.complete('2026-11-19', { option: 1 }); // partie terminée
  assert.equal(p.item.title, 'Me préparer au test');
  assert.equal(p.item.status, 'next');
  assert.equal(p.item.dueDate, null);
  assert.deepEqual([p.project.flow.part, p.project.flow.round], [1, 1]);
  p.complete('2026-11-25');
  assert.equal(p.item.title, 'Passer le test');
  p.complete('2026-11-26');
  assert.equal(p.item.title, 'Obtenir les résultats');
  assert.equal(p.item.status, 'waiting');
  assert.equal(p.item.waitingFor, 'les résultats du test');
});

test('bons résultats : la note est conservée et une nouvelle partie recommence à l’étape 1', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  for (const d of ['2026-11-17', '2026-11-18', '2026-11-19']) p.complete(d);
  p.complete('2026-11-19', { option: 1 });
  for (const d of ['2026-11-25', '2026-11-26']) p.complete(d);
  p.complete('2026-12-02', { option: 0, result: ' 16/20 ' });
  const flow = p.project.flow;
  assert.deepEqual(flow.results, [{ part: 1, date: '2026-12-02', value: '16/20' }]);
  assert.deepEqual([flow.step, flow.part, flow.round], [0, 2, 1]);
  assert.equal(p.item.title, 'Recevoir l’audio');
  assert.equal(p.project.status, 'active');
});

test('mauvais résultats : retour à la préparation du test, même partie', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  for (const d of ['2026-11-17', '2026-11-18', '2026-11-19']) p.complete(d);
  p.complete('2026-11-19', { option: 1 });
  for (const d of ['2026-11-25', '2026-11-26']) p.complete(d);
  p.complete('2026-12-02', { option: 1, result: '9/20' });
  const flow = p.project.flow;
  assert.deepEqual(flow.results, [{ part: 1, date: '2026-12-02', value: '9/20' }]);
  assert.deepEqual([flow.step, flow.part], [4, 1]);
  assert.equal(p.item.title, 'Me préparer au test');
});

test('le résultat est facultatif : sans note, rien n’est enregistré mais le cycle avance', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  for (const d of ['2026-11-17', '2026-11-18', '2026-11-19']) p.complete(d);
  p.complete('2026-11-19', { option: 1 });
  for (const d of ['2026-11-25', '2026-11-26']) p.complete(d);
  p.complete('2026-12-02', { option: 0, result: '   ' });
  assert.deepEqual(p.project.flow.results, []);
  assert.equal(p.project.flow.part, 2);
});

test('le cycle complet se répète : deuxième partie, délai de nouveau déclenché', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  for (const d of ['2026-11-17', '2026-11-18', '2026-11-19']) p.complete(d);
  p.complete('2026-11-19', { option: 1 });
  for (const d of ['2026-11-25', '2026-11-26']) p.complete(d);
  p.complete('2026-12-02', { option: 0, result: '17' });
  p.complete('2026-12-08'); // nouvel audio reçu
  assert.equal(p.project.flow.deadline, '2026-12-11');
  assert.equal(p.item.dueDate, '2026-12-11');
  p.complete('2026-12-09');
  p.complete('2026-12-09');
  p.complete('2026-12-10', { option: 0 });
  assert.deepEqual(p.project.flow.cycles.map((c) => [c.part, c.round, c.onTime]), [[1, 1, true], [2, 1, true]]);
  assert.deepEqual([p.project.flow.part, p.project.flow.round], [2, 2]);
});

test('revenir en arrière avant la fin du délai remet l’horloge à zéro', () => {
  const app = createApp();
  const t = {
    name: 'Test',
    steps: [
      { title: 'Départ', kind: 'action' },
      { title: 'Milieu', kind: 'action', ask: { question: 'Recommencer ?', options: [{ label: 'Oui', goto: 0 }, { label: 'Non', goto: 2 }] } },
      { title: 'Arrivée', kind: 'action' },
    ],
    timer: { from: 0, to: 2, days: 2 },
  };
  const p = player(app, t);
  p.complete('2026-11-10');
  assert.equal(p.project.flow.deadline, '2026-11-12');
  p.complete('2026-11-11', { option: 0 }); // on recommence : l'horloge repart de zéro
  assert.equal(p.project.flow.deadline, null);
  assert.equal(p.project.flow.clockStart, null);
  assert.equal(p.project.flow.cycles.length, 0);
  assert.equal(p.item.dueDate, null);
});

test('dernière étape sans question : le projet se termine', () => {
  const app = createApp();
  const t = { name: 'Court', steps: [{ title: 'Un', kind: 'action' }, { title: 'Deux', kind: 'action' }], timer: null };
  const p = player(app, t);
  p.complete('2026-11-10');
  const r = p.complete('2026-11-11');
  assert.equal(r.done, true);
  assert.equal(r.nextItem, null);
  assert.equal(p.project.status, 'done');
  assert.equal(p.project.doneAt, '2026-11-11');
  assert.equal(p.project.flow.finished, true);
  assert.throws(() => app.run(`completeFlowStep(${J(p.project)}, ${J(p.item)}, null, '2026-11-12')`), /pas de cycle en cours/);
});

test('une réponse « Fin du projet » termine aussi le projet', () => {
  const app = createApp();
  const t = { name: 'Q', steps: [{ title: 'A', kind: 'action', ask: { question: 'Fini ?', options: [{ label: 'Oui', goto: 'end' }, { label: 'Non', goto: 0 }] } }], timer: null };
  const p = player(app, t);
  assert.equal(p.complete('2026-11-10', { option: 1 }).done, false);
  assert.equal(p.complete('2026-11-11', { option: 0 }).done, true);
});

test('une étape qui n’est plus l’étape en cours ne peut pas être terminée', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  const stale = p.item;
  p.complete('2026-11-17');
  assert.throws(() => app.run(`completeFlowStep(${J(p.project)}, ${J(stale)}, null, '2026-11-18')`), /plus l’étape en cours/);
});

test('flowSummary et daysLeftLabel', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  p.complete('2026-11-17');
  const sum = app.run(`flowSummary(${J(p.project.flow)}, '2026-11-18')`);
  assert.deepEqual([sum.label, sum.step, sum.total, sum.stepTitle, sum.deadline, sum.daysLeft], ['Partie 1 · tour 1', 2, 7, 'Écouter l’audio', '2026-11-20', 2]);
  const label = (today) => app.run(`daysLeftLabel(${J(p.item)}, '${today}')`);
  assert.equal(label('2026-11-18'), 'J-2');
  assert.equal(label('2026-11-19'), 'demain');
  assert.equal(label('2026-11-20'), 'aujourd’hui');
  assert.equal(label('2026-11-21'), null); // échu : déjà signalé ailleurs
  assert.equal(app.run(`daysLeftLabel(${J({ flowStep: null, dueDate: '2026-11-20', status: 'next' })}, '2026-11-18')`), null);
});

test('cleanFlow : accepte un état valide, refuse un état corrompu', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  p.complete('2026-11-17');
  p.complete('2026-11-18');
  p.complete('2026-11-19');
  p.complete('2026-11-19', { option: 0 });
  assert.doesNotThrow(() => app.run(`cleanFlow(${J(p.project.flow)})`));
  const bad = (mutate, re) => {
    const f = JSON.parse(J(p.project.flow));
    mutate(f);
    assert.throws(() => app.run(`cleanFlow(${J(f)})`), re);
  };
  bad((f) => (f.step = 99), /Étape de cycle invalide/);
  bad((f) => (f.part = 0), /partie ou de tour/);
  bad((f) => (f.deadline = '2026-02-31'), /Date de cycle/);
  bad((f) => (f.finished = 'non'), /Cycle invalide/);
  bad((f) => (f.results = [{ part: 1, date: 'hier', value: 'x' }]), /Résultat invalide/);
  bad((f) => (f.cycles = [{ part: 1, round: 1, start: '2026-11-17', end: '2026-11-19', days: -1, onTime: true }]), /Historique de cycle/);
  bad((f) => (f.steps[0].kind = 'zzz'), /type inconnu/);
  bad((f) => (f.cycles = Array.from({ length: 501 }, () => ({ part: 1, round: 1, start: '2026-11-17', end: '2026-11-19', days: 2, onTime: true }))), /trop long/);
});

test('une étape de cycle ne peut pas être répétée', () => {
  const app = createApp();
  const p = player(app, builtin(app));
  p.complete('2026-11-17');
  assert.throws(() => app.run(`editItem(${J(p.item)}, { repeat: { unit: 'week', every: 1 } }, [])`), /étape de cycle/);
});
