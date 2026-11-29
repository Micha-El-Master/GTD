// Clarification guidée : l'arbre de décision de GTD, une question à la fois.
const TIME_OPTIONS = [5, 10, 15, 30, 45, 60, 90, 120];
let skipped = new Set();
let step = 'actionable';
let message = '';

function currentItem() {
  const inbox = getItems().filter((i) => i.status === 'inbox').sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return inbox.find((i) => !skipped.has(i.id)) || null;
}

function optionList(values, selected, labelOf = (v) => v, blank = '—') {
  return `<option value="">${blank}</option>` + values.map((v) => `<option value="${esc(v)}"${String(v) === String(selected) ? ' selected' : ''}>${esc(labelOf(v))}</option>`).join('');
}

function projectSelect(name = 'projectId') {
  const active = getProjects().filter((p) => p.status === 'active');
  if (!active.length) return '';
  return `<label for="f-${name}">Projet (facultatif)</label><select id="f-${name}" name="${name}">${optionList(active.map((p) => p.id), '', (id) => active.find((p) => p.id === id).title)}</select>`;
}

function detailFields() {
  const contexts = getSettings().contexts;
  return `
    <label for="f-context">Contexte</label>
    <select id="f-context" name="context">${optionList(contexts, '')}</select>
    <div class="row" style="align-items:flex-start">
      <div style="flex:1;min-width:120px"><label for="f-timeMin">Durée</label>
        <select id="f-timeMin" name="timeMin">${optionList(TIME_OPTIONS, '', (m) => `${m} min`)}</select></div>
      <div style="flex:1;min-width:120px"><label for="f-energy">Énergie requise</label>
        <select id="f-energy" name="energy">${optionList(ENERGY_LEVELS, '', (e) => ENERGY_LABELS[e])}</select></div>
    </div>`;
}

function answerButtons(buttons) {
  return `<div class="stack">${buttons.map((b) => `<button type="button" class="${b.cls || ''} block" data-go="${b.go || ''}" ${b.decide ? `data-decide="${b.decide}"` : ''}>${b.label}</button>`).join('')}</div>`;
}

function stepBody(item) {
  switch (step) {
    case 'actionable':
      return `<p class="question">Est-ce actionnable ?</p><p class="muted small">Y a-t-il quelque chose de concret à faire à ce sujet ?</p>` +
        answerButtons([{ label: 'Oui, il faut agir', go: 'multi', cls: 'primary' }, { label: 'Non', go: 'notaction' }]);
    case 'notaction':
      return `<p class="question">Que faire de cela ?</p>` +
        answerButtons([{ label: '🗑️ À la corbeille', decide: 'trash' }, { label: '📎 Garder comme référence', decide: 'reference' }, { label: '💭 Un jour / peut-être (réexamen dans 30 jours)', decide: 'someday' }, { label: '← Retour', go: 'actionable' }]);
    case 'multi':
      return `<p class="question">Faut-il plus d’une action pour y arriver ?</p><p class="muted small">Si oui, c’est un projet : on note le résultat voulu et la première action.</p>` +
        answerButtons([{ label: 'Oui, c’est un projet', go: 'project', cls: 'primary' }, { label: 'Non, une seule action', go: 'twomin' }, { label: '← Retour', go: 'actionable' }]);
    case 'twomin':
      return `<p class="question">Cela prend-il moins de 2 minutes ?</p><p class="muted small">Si oui, faites-le maintenant : c’est plus rapide que de le ranger.</p>` +
        answerButtons([{ label: 'Oui — je le fais maintenant', go: 'doit', cls: 'primary' }, { label: 'Non, plus long', go: 'delegate' }, { label: '← Retour', go: 'multi' }]);
    case 'doit':
      return `<p class="question">Faites-le maintenant.</p><p class="muted small">Revenez ici quand c’est terminé.</p>` +
        answerButtons([{ label: '✅ C’est fait', decide: 'done', cls: 'primary' }, { label: '← Finalement, c’est plus long', go: 'delegate' }]);
    case 'delegate':
      return `<p class="question">Est-ce à vous de le faire ?</p>` +
        answerButtons([{ label: 'Oui, c’est à moi', go: 'next', cls: 'primary' }, { label: 'Non, j’attends quelqu’un d’autre', go: 'waiting' }, { label: '← Retour', go: 'twomin' }]);
    case 'next':
      return `<p class="question">Action suivante</p><form data-form="next" novalidate>${detailFields()}
        <label for="f-dueDate">Échéance (seulement si elle est réelle)</label><input id="f-dueDate" name="dueDate" type="date">
        <label for="f-startDate">Disponible à partir du (facultatif)</label><input id="f-startDate" name="startDate" type="date">
        ${projectSelect()}
        <div class="row between" style="margin-top:14px"><button type="button" data-go="delegate">← Retour</button><button type="submit" class="primary">Enregistrer</button></div></form>`;
    case 'waiting':
      return `<p class="question">En attente</p><form data-form="waiting" novalidate>
        <label for="f-waitingFor">Qui attendez-vous ?</label><input id="f-waitingFor" name="waitingFor" type="text" maxlength="80" required autocomplete="off">
        <label for="f-dueDate">Date prévue (facultatif)</label><input id="f-dueDate" name="dueDate" type="date">
        ${projectSelect()}
        <div class="row between" style="margin-top:14px"><button type="button" data-go="delegate">← Retour</button><button type="submit" class="primary">Enregistrer</button></div></form>`;
    case 'project': {
      const horizons = getHorizons();
      const areas = horizons.filter((h) => h.level === 'areas');
      const goals = horizons.filter((h) => h.level === 'goals');
      const pick = (label, name, list) => (list.length ? `<label for="f-${name}">${label}</label><select id="f-${name}" name="${name}">${optionList(list.map((h) => h.id), '', (id) => list.find((h) => h.id === id).title)}</select>` : '');
      return `<p class="question">Nouveau projet</p><form data-form="project" novalidate>
        <label for="f-projectTitle">Nom du projet</label><input id="f-projectTitle" name="projectTitle" type="text" maxlength="${MAX_TITLE}" value="${esc(item.title)}">
        <label for="f-outcome">Résultat voulu : à quoi ressemble « terminé » ?</label><textarea id="f-outcome" name="outcome" maxlength="1000"></textarea>
        <label for="f-nextAction">Première action physique à faire</label><input id="f-nextAction" name="nextAction" type="text" maxlength="${MAX_TITLE}" required autocomplete="off" placeholder="Commence par un verbe : appeler, écrire, chercher…">
        ${detailFields()}${pick('Domaine de responsabilité', 'areaId', areas)}${pick('Objectif lié', 'goalId', goals)}
        <div class="row between" style="margin-top:14px"><button type="button" data-go="multi">← Retour</button><button type="submit" class="primary">Créer le projet</button></div></form>`;
    }
    default:
      return '';
  }
}

// Ouverte depuis la revue guidée (?review=1) : un lien ramène à l'étape en cours.
const BACK_TO_REVIEW = new URLSearchParams(location.search).get('review') === '1'
  ? '<p><a class="btn primary" href="review.html?guided=1">← Retour à la revue</a></p>'
  : '';

function renderInbox() {
  const main = document.getElementById('main');
  const item = currentItem();
  const total = getItems().filter((i) => i.status === 'inbox').length;
  if (!item) {
    main.innerHTML = total === 0
      ? `${BACK_TO_REVIEW}<div class="empty"><p class="item-big">Boîte vide 🎉</p><p>Tout est clarifié. Capturez ce qui vous passe par la tête avec le bouton +.</p><a class="btn primary" href="actions.html">Voir les actions</a></div>`
      : `<div class="empty"><p class="item-big">Il reste ${total} élément${total > 1 ? 's' : ''} que vous avez passé${total > 1 ? 's' : ''}.</p><button type="button" data-unskip class="primary">Les reprendre</button></div>`;
    return;
  }
  main.innerHTML = `
    ${BACK_TO_REVIEW}
    <p class="muted small">${total} à clarifier${skipped.size ? ` · ${skipped.size} passé${skipped.size > 1 ? 's' : ''}` : ''}</p>
    <div class="card">
      <label for="item-title" class="small muted" style="margin-top:0">Élément (modifiable)</label>
      <input id="item-title" class="item-big" type="text" maxlength="${MAX_TITLE}" value="${esc(item.title)}">
    </div>
    ${message ? `<p class="card warn" role="alert">${esc(message)}</p>` : ''}
    <div class="card" id="step">${stepBody(item)}</div>
    <div class="row between"><button type="button" data-skip class="small">Passer pour l’instant</button><button type="button" data-delete class="small danger">Supprimer</button></div>`;
  const first = main.querySelector('#step input, #step select, #step button');
  if (first && step !== 'actionable') first.focus();
}

function decisionFromForm(kind, form) {
  const f = Object.fromEntries(new FormData(form).entries());
  const base = { context: f.context || null, timeMin: f.timeMin || null, energy: f.energy || null, dueDate: f.dueDate || null, projectId: f.projectId || null };
  if (kind === 'next') return { type: 'next', ...base, startDate: f.startDate || null };
  if (kind === 'waiting') return { type: 'waiting', waitingFor: f.waitingFor, dueDate: f.dueDate || null, projectId: f.projectId || null };
  return { type: 'project', projectTitle: f.projectTitle, outcome: f.outcome, nextAction: f.nextAction, context: base.context, timeMin: base.timeMin, energy: base.energy, areaId: f.areaId || null, goalId: f.goalId || null };
}

function decide(decision) {
  const item = currentItem();
  if (!item) return;
  const titleInput = document.getElementById('item-title');
  const title = titleInput ? titleInput.value.trim() : '';
  if (!title) {
    message = 'Le titre ne peut pas être vide.';
    renderInbox();
    return;
  }
  const labels = { trash: 'Supprimé', reference: 'Gardé en référence', someday: 'Rangé dans « un jour / peut-être »', done: 'Fait ✓', next: 'Action suivante ajoutée', waiting: 'Ajouté aux « en attente »', project: 'Projet créé' };
  const previousStep = step;
  message = '';
  step = 'actionable';
  try {
    runWithUndo(labels[decision.type], () => applyClarification(item.id, { ...decision, title: decision.type === 'project' ? undefined : title }));
  } catch (e) {
    step = previousStep;
    message = e.message;
    renderInbox();
  }
}

document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  const dec = e.target.closest('[data-decide]');
  if (dec) { decide({ type: dec.dataset.decide }); return; }
  if (go && go.dataset.go) { message = ''; step = go.dataset.go; renderInbox(); return; }
  if (e.target.closest('[data-skip]')) {
    const item = currentItem();
    if (item) skipped.add(item.id);
    step = 'actionable';
    message = '';
    renderInbox();
  }
  if (e.target.closest('[data-unskip]')) { skipped = new Set(); renderInbox(); }
  if (e.target.closest('[data-delete]')) {
    const item = currentItem();
    if (item && confirm('Supprimer cet élément ?')) decide({ type: 'trash' });
  }
});

document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  decide(decisionFromForm(form.dataset.form, form));
});

registerRender(renderInbox);
