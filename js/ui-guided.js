// Revue guidée : un assistant qui fait passer, étape par étape, ce qu'il faut revoir cette semaine.
// Les files d'éléments viennent de gtd.js (guidedQueues) et sont recalculées depuis les données à chaque affichage :
// une action terminée quitte la file, et « Annuler » la fait revenir. Seul l'état de la session (étape, éléments gardés,
// bilan) est conservé, dans sessionStorage, pour pouvoir quitter et reprendre.

const GUIDED_KEY = 'gtd_guided';
let guidedMemory = null; // repli si sessionStorage est indisponible
let session = null;

function newGuidedSession() {
  return { stage: 'intro', skipped: [], initial: {}, stats: emptyGuidedStats(), saved: false };
}

function loadGuided() {
  try {
    const v = JSON.parse(sessionStorage.getItem(GUIDED_KEY) || 'null');
    if (v && GUIDED_STAGES.some((s) => s.id === v.stage)) {
      return { ...newGuidedSession(), ...v, stats: { ...emptyGuidedStats(), ...(v.stats || {}) }, skipped: Array.isArray(v.skipped) ? v.skipped : [], initial: v.initial && typeof v.initial === 'object' ? v.initial : {} };
    }
  } catch (e) { /* session illisible : on repart de zéro */ }
  return guidedMemory;
}

function saveGuided() {
  guidedMemory = session;
  try { sessionStorage.setItem(GUIDED_KEY, JSON.stringify(session)); } catch (e) { /* mémoire seulement */ }
}

function clearGuided() {
  guidedMemory = null;
  try { sessionStorage.removeItem(GUIDED_KEY); } catch (e) { /* ignoré */ }
}

const isGuidedPage = () => new URLSearchParams(location.search).get('guided') === '1';

// --- Aides ------------------------------------------------------------------------------------------

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const skipKey = (stage, id) => `${stage}:${id}`;

function bump(stat, by = 1) {
  session.stats[stat] = Math.max(0, session.stats[stat] + by);
  saveGuided();
}

// Fait une modification avec « Annuler » ; le bilan suit (et se corrige si on annule).
// `skip` : clé d'un élément à ne plus montrer pendant cette revue ; l'annulation le remet dans la file.
function act(message, fn, stat, skip) {
  try {
    runWithUndo(message, fn, () => {
      if (stat) bump(stat, -1);
      if (skip) { session.skipped = session.skipped.filter((k) => k !== skip); saveGuided(); }
      renderGuided();
    });
    if (stat) bump(stat);
    if (skip) { session.skipped.push(skip); saveGuided(); }
    renderGuided();
  } catch (err) {
    showToast(err.message);
  }
}

function go(stage) {
  session.stage = stage;
  saveGuided();
  renderGuided();
  window.scrollTo(0, 0);
}

// Éléments restants d'une étape (hors ceux qu'on a décidé de garder), et position « 2 sur 5 ».
function remainingOf(stage, queue) {
  const id = (x) => x.id || x.level;
  const rest = queue.filter((x) => !session.skipped.includes(skipKey(stage, id(x))));
  const total = Math.max(session.initial[stage] || 0, queue.length);
  if (session.initial[stage] !== total) { session.initial[stage] = total; saveGuided(); }
  return { rest, position: Math.min(total, total - rest.length + 1), total };
}

const projectName = (data, id) => (data.projects.find((p) => p.id === id) || {}).title;

// --- Étapes -----------------------------------------------------------------------------------------

function introView(plan, today, data) {
  const list = plan.filter((s) => !['intro', 'finish'].includes(s.id)).map((s) => `<li>${esc(s.label)}${s.count ? ` <span class="badge">${s.count}</span>` : ''}</li>`).join('');
  const s = summarize(data, today);
  return `<h2 style="margin-top:0">Revue hebdomadaire</h2>
    <p>Une revue régulière garde votre système fiable : vous y videz votre tête, vous relisez ce qui est en cours, et vous décidez de ce qui compte. Comptez 15 à 30 minutes.</p>
    <p class="muted small">${s.lastReview ? `Dernière revue : ${esc(formatDateFr(s.lastReview))}.` : 'Première revue.'} ${s.reviewStreak ? `${plural(s.reviewStreak, 'semaine', 'semaines')} d’affilée.` : ''}</p>
    <p><strong>Au programme aujourd’hui :</strong></p><ol>${list}</ol>
    <p class="muted small">Vous pouvez quitter à tout moment et reprendre ensuite : votre progression est gardée.</p>`;
}

function collectView() {
  return `<h2 style="margin-top:0">Rassembler le vrac</h2>
    <p>Notez tout ce qui traîne encore dans votre tête ou sur votre bureau : papiers, mails, idées, engagements, « il faudrait que… ». Une idée par ligne : une liste collée est découpée pour vous.</p>
    <label for="g-collect" class="visually-hidden">Ce qui traîne encore</label>
    <textarea id="g-collect" rows="4" placeholder="Une idée par ligne…" maxlength="${MAX_TITLE * MAX_CAPTURE_LINES}"></textarea>
    <p class="muted small" id="g-collect-hint" aria-live="polite">${session.stats.captured ? `${plural(session.stats.captured, 'idée ajoutée', 'idées ajoutées')} jusqu’ici.` : ''}</p>
    <button type="button" class="primary block" data-collect-add>Ajouter à la boîte</button>`;
}

function inboxView(q) {
  const n = q.inbox.length;
  return `<h2 style="margin-top:0">Boîte de réception</h2>
    ${n
      ? `<p><strong>${plural(n, 'élément', 'éléments')}</strong> à clarifier : décidez pour chacun s’il faut agir, déléguer, ranger ou jeter.</p>
         <a class="btn primary block" href="inbox.html?review=1">Vider la boîte (${n})</a>
         <p class="muted small">Un lien vous ramène ici ensuite.</p>`
      : '<p class="status-ok">✓ La boîte est vide.</p>'}`;
}

function overdueView(data, q, today) {
  const { rest, position, total } = remainingOf('overdue', q.overdue);
  if (!rest.length) return '<h2 style="margin-top:0">Actions échues</h2><p class="status-ok">✓ Plus d’action échue à revoir.</p>';
  const i = rest[0];
  const project = projectName(data, i.projectId);
  return `<h2 style="margin-top:0">Actions échues <span class="badge">${position} sur ${total}</span></h2>
    <div class="card warn" data-card data-id="${esc(i.id)}">
      <div class="item-big">${esc(i.title)}</div>
      <p class="small" style="margin:4px 0">${actionMeta(i, today)}${project ? ` · 📁 ${esc(project)}` : ''}</p>
      ${notesHtml(i)}
    </div>
    <p class="muted small">Que faites-vous de cette échéance dépassée ?</p>
    <div class="stack">
      <button type="button" class="primary block" data-complete>✓ C’est fait</button>
      <button type="button" class="block" data-postpone>Reporter d’une semaine</button>
      <button type="button" class="block" data-edit>Modifier…</button>
      <button type="button" class="block" data-keep>Garder tel quel</button>
      <button type="button" class="block danger" data-delete>Supprimer</button>
    </div>`;
}

function projectsView(data, q, today) {
  const { rest, position, total } = remainingOf('projects', q.projects);
  if (!rest.length) return '<h2 style="margin-top:0">Projets</h2><p class="status-ok">✓ Tous les projets ont été relus.</p>';
  const p = rest[0];
  const mine = projectSequenceItems(p, data.items);
  const health = projectHealth([p], data.items)[0];
  const info = p.sequential ? sequenceInfo(p, data.items, today) : null;
  const rows = mine.slice(0, 6).map((i, n) => `<li>${i.status === 'waiting' ? '⏳' : p.sequential ? `${n + 1}.` : '○'} ${esc(i.title)}${i.status === 'waiting' ? ` <span class="muted small">en attente de ${esc(i.waitingFor)}</span>` : ''}${i.startDate && i.startDate > today ? ` <span class="muted small">dès le ${esc(formatDateFr(i.startDate, false))}</span>` : ''}</li>`).join('');
  return `<h2 style="margin-top:0">Projets <span class="badge">${position} sur ${total}</span></h2>
    <div class="card ${health.stalled ? 'warn' : ''}" data-card data-id="${esc(p.id)}">
      <div class="item-big">${esc(p.title)}</div>
      ${p.outcome ? `<p class="muted small" style="margin:4px 0">Résultat voulu : ${esc(p.outcome)}</p>` : ''}
      ${health.stalled ? '<p style="margin:6px 0"><span class="badge warn">Bloqué : aucune prochaine action</span></p>' : `<p class="muted small" style="margin:6px 0">${plural(health.nextCount, 'action suivante', 'actions suivantes')}${health.waitingCount ? ` · ${health.waitingCount} en attente` : ''}${info ? ' · dans l’ordre' : ''}</p>`}
      ${rows ? `<ul class="small" style="margin:6px 0;padding-left:18px;list-style:none">${rows}</ul>` : ''}
      ${mine.length > 6 ? `<p class="muted small">… et ${mine.length - 6} autres.</p>` : ''}
    </div>
    <p class="muted small">${health.stalled ? 'Quelle est la prochaine action physique pour avancer ?' : 'Ce projet avance-t-il ? A-t-il toujours une prochaine action claire ?'}</p>
    <form data-add-action class="row" novalidate>
      <label class="visually-hidden" for="g-next">Prochaine action pour ${esc(p.title)}</label>
      <input id="g-next" name="title" type="text" maxlength="${MAX_TITLE}" placeholder="Prochaine action (verbe + objet)" autocomplete="off" style="flex:1;min-width:150px" ${health.stalled ? 'data-autofocus' : ''}>
      <button type="submit" class="primary">Ajouter</button>
    </form>
    <div class="stack" style="margin-top:10px">
      <button type="button" class="block" data-project-ok>${health.stalled ? 'Garder tel quel' : 'Tout va bien'}</button>
      <button type="button" class="block" data-finish-project>Terminer le projet</button>
      <button type="button" class="block" data-park-project>Un jour / peut-être</button>
    </div>`;
}

function waitingView(data, q, today) {
  const { rest, position, total } = remainingOf('waiting', q.waiting);
  if (!rest.length) return '<h2 style="margin-top:0">En attente</h2><p class="status-ok">✓ Toutes les attentes ont été relues.</p>';
  const i = rest[0];
  const days = i.waitingSince ? daysBetween(i.waitingSince, today) : 0;
  const stale = days >= WAITING_STALE_DAYS;
  const project = projectName(data, i.projectId);
  return `<h2 style="margin-top:0">En attente <span class="badge">${position} sur ${total}</span></h2>
    <div class="card ${stale ? 'warn' : ''}" data-card data-id="${esc(i.id)}">
      <div class="item-big">${esc(i.title)}</div>
      <p class="small" style="margin:4px 0">⏳ ${esc(i.waitingFor || '?')} · depuis ${plural(days, 'jour', 'jours')}${stale ? ' <span class="badge warn">à relancer</span>' : ''}${i.dueDate ? ` · prévu le ${esc(formatDateFr(i.dueDate, false))}` : ''}${project ? ` · 📁 ${esc(project)}` : ''}</p>
      ${notesHtml(i)}
    </div>
    <p class="muted small">${stale ? 'Cela fait longtemps : relancez, ou abandonnez.' : 'Avez-vous reçu ce que vous attendiez ?'}</p>
    <div class="stack">
      <button type="button" class="primary block" data-received>Reçu / fait</button>
      <button type="button" class="block" data-nudge>Je l’ai relancé</button>
      <button type="button" class="block" data-tome>C’est à moi de faire</button>
      <button type="button" class="block" data-keep>Garder tel quel</button>
      <button type="button" class="block danger" data-delete>Abandonner</button>
    </div>`;
}

function somedayView(data, q) {
  const { rest, position, total } = remainingOf('someday', q.someday);
  if (!rest.length) return '<h2 style="margin-top:0">Un jour / peut-être</h2><p class="status-ok">✓ Plus rien à réexaminer.</p>';
  const i = rest[0];
  return `<h2 style="margin-top:0">Un jour / peut-être <span class="badge">${position} sur ${total}</span></h2>
    <div class="card" data-card data-id="${esc(i.id)}">
      <div class="item-big">${esc(i.title)}</div>
      <p class="muted small" style="margin:4px 0">${i.reviewAt ? `À réexaminer depuis le ${esc(formatDateFr(i.reviewAt, false))}` : 'Sans date de réexamen'}</p>
      ${notesHtml(i)}
    </div>
    <p class="muted small">Est-ce le moment de s’y mettre ?</p>
    <div class="stack">
      <button type="button" class="primary block" data-activate>Je m’y mets</button>
      <button type="button" class="block" data-keep30>Garder (revoir dans ${SOMEDAY_REVIEW_DAYS} jours)</button>
      <button type="button" class="block danger" data-delete>Supprimer</button>
    </div>`;
}

function horizonsView(data, q) {
  const { rest, position, total } = remainingOf('horizons', q.horizons);
  if (!rest.length) return '<h2 style="margin-top:0">Horizons</h2><p class="status-ok">✓ Tous les horizons ont été relus.</p>';
  const h = rest[0];
  const entries = data.horizons.filter((e) => e.level === h.level);
  return `<h2 style="margin-top:0">Horizons <span class="badge">${position} sur ${total}</span></h2>
    <div class="card" data-card data-id="${esc(h.level)}">
      <div class="item-big">${esc(h.label)}</div>
      <p class="muted small" style="margin:4px 0">${esc(h.hint)}</p>
      <ul class="small">${entries.map((e) => `<li>${esc(e.title)}</li>`).join('')}</ul>
      <p class="muted small">${h.last ? `Relu le ${esc(formatDateFr(h.last, false))}` : 'Jamais relu'}</p>
    </div>
    <p class="muted small">Cela reste-t-il juste ? Y a-t-il quelque chose à ajouter ou à retirer ?</p>
    <div class="stack">
      <button type="button" class="primary block" data-horizon-ok>Relu, tout est juste</button>
      <a class="btn block" href="horizons.html">Modifier mes horizons…</a>
      <button type="button" class="block" data-keep>Plus tard</button>
    </div>`;
}

function finishView(data, q, today) {
  if (session.saved) {
    const s = summarize(data, today);
    return `<h2 style="margin-top:0">Revue enregistrée 🎉</h2>
      <p>Bravo : ${s.reviewStreak > 1 ? `${s.reviewStreak} semaines de revue d’affilée.` : 'votre première semaine de revue.'}</p>
      <div class="stack"><a class="btn primary block" href="index.html">Retour à l’accueil</a><button type="button" class="block" data-restart>Faire une nouvelle revue</button></div>`;
  }
  const lines = guidedSummaryLines(session.stats);
  const left = [
    q.inbox.length && `${plural(q.inbox.length, 'élément', 'éléments')} dans la boîte de réception`,
    q.overdue.filter((x) => !session.skipped.includes(skipKey('overdue', x.id))).length && `${plural(q.overdue.filter((x) => !session.skipped.includes(skipKey('overdue', x.id))).length, 'action échue', 'actions échues')}`,
  ].filter(Boolean);
  return `<h2 style="margin-top:0">Bilan</h2>
    ${lines.length ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '<p class="muted">Aucune modification pendant cette revue : votre système était déjà à jour.</p>'}
    ${left.length ? `<p class="card warn">Il reste : ${left.map(esc).join(', ')}.</p>` : '<p class="status-ok">✓ Rien d’urgent ne reste en suspens.</p>'}
    <button type="button" class="primary block" data-record>Enregistrer la revue</button>
    <p class="muted small">La date du jour est enregistrée et compte pour votre série de semaines de revue.</p>`;
}

// --- Cadre et affichage -----------------------------------------------------------------------------

function renderGuided() {
  if (!isGuidedPage() || !session) return;
  const today = todayISO();
  const data = loadData();
  const plan = guidedPlan(data, today);
  const q = guidedQueues(data, today);
  const stage = session.stage;
  const order = GUIDED_STAGES.map((s) => s.id);
  const offeredIds = plan.map((s) => s.id);
  const position = offeredIds.filter((id) => order.indexOf(id) <= order.indexOf(stage)).length;
  const label = (GUIDED_STAGES.find((s) => s.id === stage) || {}).label;
  const views = { intro: () => introView(plan, today, data), collect: collectView, inbox: () => inboxView(q), overdue: () => overdueView(data, q, today), projects: () => projectsView(data, q, today), waiting: () => waitingView(data, q, today), someday: () => somedayView(data, q), horizons: () => horizonsView(data, q), finish: () => finishView(data, q, today) };
  const prev = guidedNeighbor(plan, stage, -1);
  const next = guidedNeighbor(plan, stage, 1);
  const queueStage = ['overdue', 'projects', 'waiting', 'someday', 'horizons'].includes(stage);
  const emptied = queueStage && remainingOf(stage, q[stage]).rest.length === 0;
  const nextLabel = emptied || ['inbox'].includes(stage) && !q.inbox.length ? 'Étape suivante →' : stage === 'intro' ? 'Commencer →' : 'Passer cette étape →';
  document.getElementById('main').innerHTML = `
    <div class="guided-progress" role="group" aria-label="Progression de la revue">
      <progress max="${offeredIds.length}" value="${position}" aria-label="Étape ${position} sur ${offeredIds.length}"></progress>
      <span class="muted small">Étape ${position} sur ${offeredIds.length} · ${esc(label)}</span>
    </div>
    <div class="card" id="stage" data-stage="${stage}">${views[stage]()}</div>
    ${session.saved ? '' : `<div class="row between guided-nav">
      ${prev ? '<button type="button" data-go-prev>← Précédent</button>' : '<span></span>'}
      ${next ? `<button type="button" class="${emptied || stage === 'intro' ? 'primary' : ''}" data-go-next>${nextLabel}</button>` : ''}
    </div>`}
    <p class="small"><a href="review.html" data-quit>Quitter la revue guidée</a> <span class="muted">(votre progression est gardée)</span></p>`;
  const auto = document.querySelector('#stage [data-autofocus]');
  if (auto) auto.focus();
}

// --- Actions ----------------------------------------------------------------------------------------

function currentCard() {
  const card = document.querySelector('#stage [data-card]');
  return card ? card.dataset.id : null;
}

document.addEventListener('click', (e) => {
  if (!isGuidedPage() || !session) return;
  const t = e.target;
  const btn = t.closest('button, a');
  if (!btn) return;
  const stage = session.stage;
  const id = currentCard();
  const today = todayISO();
  const plan = guidedPlan(loadData(), today);

  if (btn.matches('[data-go-next]')) { const n = guidedNeighbor(plan, stage, 1); if (n) go(n); return; }
  if (btn.matches('[data-go-prev]')) { const n = guidedNeighbor(plan, stage, -1); if (n) go(n); return; }
  if (btn.matches('[data-restart]')) { clearGuided(); session = newGuidedSession(); saveGuided(); renderGuided(); return; }
  if (btn.matches('[data-record]')) {
    try {
      recordReview();
      session.saved = true;
      saveGuided();
      showToast('Revue enregistrée 🎉');
      notifyChanged();
      renderGuided();
    } catch (err) {
      showToast(err.message);
    }
    return;
  }
  if (btn.matches('[data-collect-add]')) {
    const box = document.getElementById('g-collect');
    const lines = splitCaptureLines(box.value);
    const hint = document.getElementById('g-collect-hint');
    if (!lines.length) { hint.textContent = 'Écrivez au moins une idée.'; box.focus(); return; }
    if (lines.length > MAX_CAPTURE_LINES) { hint.textContent = `Trop de lignes (${lines.length}) : ${MAX_CAPTURE_LINES} au maximum à la fois.`; return; }
    const created = captureItems(lines);
    if (!created) { hint.textContent = 'Enregistrement impossible (stockage plein ou bloqué).'; return; }
    bump('captured', created.length);
    notifyChanged();
    renderGuided();
    const again = document.getElementById('g-collect');
    if (again) again.focus();
    return;
  }

  if (!id) return;
  const keep = () => { session.skipped.push(skipKey(stage, id)); saveGuided(); renderGuided(); };
  if (btn.matches('[data-keep]')) { if (stage !== 'horizons') bump('kept'); keep(); return; }
  if (btn.matches('[data-project-ok]')) { bump('projectsReviewed'); keep(); return; }

  // Actions échues
  if (stage === 'overdue') {
    if (btn.matches('[data-complete]')) completeFlow(id, { onDone: () => { bump('done'); renderGuided(); }, onUndo: () => { bump('done', -1); renderGuided(); } });
    else if (btn.matches('[data-postpone]')) act('Reportée d’une semaine', () => applyItemEdit(id, { dueDate: addDaysISO(today, 7) }), 'postponed');
    else if (btn.matches('[data-edit]')) openEditItem(id);
    else if (btn.matches('[data-delete]')) { if (confirm('Supprimer cette action ?')) act('Supprimée', () => removeItem(id), 'deleted'); }
    return;
  }
  // Projets
  if (stage === 'projects') {
    if (btn.matches('[data-finish-project]')) {
      const open = getItems().filter((i) => i.projectId === id && (i.status === 'next' || i.status === 'waiting')).length;
      if (open && !confirm(`Ce projet a encore ${plural(open, 'action ouverte', 'actions ouvertes')}. Les terminer avec le projet ?`)) return;
      act('Projet terminé 🎉', () => finishProject(id), 'projectsDone');
    } else if (btn.matches('[data-park-project]')) {
      act('Projet mis de côté', () => updateProject(id, { status: 'someday' }), 'projectsParked');
    }
    return;
  }
  // Attentes
  if (stage === 'waiting') {
    if (btn.matches('[data-received]')) completeFlow(id, { onDone: () => { bump('received'); renderGuided(); }, onUndo: () => { bump('received', -1); renderGuided(); } });
    else if (btn.matches('[data-nudge]')) act('Relance notée', () => updateItem(id, { waitingSince: today }), 'nudged', skipKey('waiting', id));
    else if (btn.matches('[data-tome]')) act('Devenue une action suivante', () => updateItem(id, { status: 'next', waitingFor: null, waitingSince: null }), 'activated');
    else if (btn.matches('[data-delete]')) { if (confirm('Abandonner cette attente ?')) act('Abandonnée', () => removeItem(id), 'deleted'); }
    return;
  }
  // Un jour / peut-être
  if (stage === 'someday') {
    if (btn.matches('[data-activate]')) act('Ajoutée aux actions suivantes', () => updateItem(id, { status: 'next', reviewAt: null }), 'activated');
    else if (btn.matches('[data-keep30]')) act(`Revue dans ${SOMEDAY_REVIEW_DAYS} jours`, () => updateItem(id, { reviewAt: addDaysISO(today, SOMEDAY_REVIEW_DAYS) }), 'kept');
    else if (btn.matches('[data-delete]')) { if (confirm('Supprimer cet élément ?')) act('Supprimé', () => removeItem(id), 'deleted'); }
    return;
  }
  // Horizons
  if (stage === 'horizons' && btn.matches('[data-horizon-ok]')) {
    try { markHorizonReviewed(id); bump('horizons'); showToast('Horizon relu ✓'); notifyChanged(); renderGuided(); } catch (err) { showToast(err.message); }
  }
});

document.addEventListener('submit', (e) => {
  if (!isGuidedPage() || !session || !e.target.matches('[data-add-action]')) return;
  e.preventDefault();
  const id = currentCard();
  const title = String(new FormData(e.target).get('title') || '').trim();
  if (!id || !title) return;
  try {
    addNextAction(title, { projectId: id });
    bump('actionsAdded');
    showToast('Prochaine action ajoutée ✓');
    notifyChanged();
    renderGuided();
  } catch (err) {
    showToast(err.message);
  }
});

// Maj+Entrée = nouvelle ligne ; Entrée = ajouter (comme dans la capture rapide).
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'g-collect' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    document.querySelector('[data-collect-add]').click();
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id !== 'g-collect') return;
  const n = splitCaptureLines(e.target.value).length;
  document.getElementById('g-collect-hint').textContent = n > 1 ? `${n} éléments seront créés.` : '';
});

function startGuided() {
  if (!isGuidedPage()) return;
  if (new URLSearchParams(location.search).get('fresh') === '1') {
    clearGuided();
    history.replaceState(null, '', 'review.html?guided=1');
  }
  session = loadGuided();
  if (!session || session.saved) { session = newGuidedSession(); saveGuided(); }
  renderGuided();
}

document.addEventListener('DOMContentLoaded', startGuided);
document.addEventListener('gtd:changed', (e) => {
  if (!isGuidedPage() || !session) return;
  if (e.detail && e.detail.background && isMainDirty()) return;
  renderGuided();
});
