// Modèles de projet : liste, démarrage d'un cycle, éditeur d'étapes (actions ou attentes, questions, délai).
let editing = null; // brouillon en cours d'édition, ou null pour la liste
let editError = '';
let focusKey = null;

const COUNT_OPTIONS = [['', 'rien de particulier'], ['round', 'un nouveau tour'], ['part', 'une nouvelle partie']];

function blankStep() {
  return { title: '', kind: 'action', waitingFor: '', ask: null };
}

function toDraft(template) {
  const t = template ? JSON.parse(JSON.stringify(template)) : { name: '', steps: [blankStep()], timer: null };
  t.steps = t.steps.map((s) => ({ waitingFor: '', ...s, ask: s.ask || null }));
  return t;
}

function timerText(t) {
  return t.timer ? ` · délai de ${t.timer.days} jour${t.timer.days > 1 ? 's' : ''} de l’étape ${t.timer.from + 1} à l’étape ${t.timer.to + 1}` : '';
}

// --- Liste ---------------------------------------------------------------------------------------

let libOpen = false; // la bibliothèque reste ouverte pendant qu'on y choisit

function stepList(t) {
  return `<ol class="small" style="margin:6px 0 10px;padding-left:20px">${t.steps.map((s) => `<li>${s.kind === 'waiting' ? '⏳ ' : ''}${esc(s.title)}${s.ask ? ' ❓' : ''}</li>`).join('')}</ol>`;
}

function renderList() {
  const templates = getTemplates();
  const library = libraryItems();
  const newCount = library.filter((e) => e.isNew).length;
  const cards = templates.map((t) => `
    <section class="card" data-template="${esc(t.id)}" aria-label="${esc(t.name)}">
      <div class="row between"><strong>${esc(t.name)}</strong><span class="badge">${t.steps.length} étape${t.steps.length > 1 ? 's' : ''}</span></div>
      <p class="muted small" style="margin:4px 0">${esc(timerText(t).replace(/^ · /, '') || 'Sans délai')}</p>
      ${stepList(t)}
      <div class="row"><button type="button" class="primary" data-start>Démarrer</button><button type="button" data-edit>Modifier</button><button type="button" data-dup>Dupliquer</button><button type="button" data-share>Partager</button><button type="button" class="danger" data-remove>Supprimer</button></div>
    </section>`).join('');
  const libraryCards = library.map((e) => `
    <section class="card" data-lib="${esc(e.key)}" aria-label="${esc(e.name)}">
      <div class="row between"><strong>${esc(e.name)}</strong>${e.isNew ? '<span class="badge warn">Nouveau</span>' : e.added ? '<span class="badge">Déjà dans vos modèles</span>' : ''}</div>
      <p class="muted small" style="margin:4px 0">${esc(e.description || '')}</p>
      <p class="muted small" style="margin:4px 0">${e.steps.length} étape${e.steps.length > 1 ? 's' : ''}${esc(timerText(e))}</p>
      ${stepList(e)}
      <button type="button" class="${e.added ? '' : 'primary'}" data-lib-add>${e.added ? 'Ajouter une autre copie' : 'Ajouter à mes modèles'}</button>
    </section>`).join('');
  document.getElementById('main').innerHTML = `
    <p><a href="projects.html">← Projets</a></p>
    <h2 style="margin-top:0">Mes modèles</h2>
    ${cards || '<div class="empty"><p>Aucun modèle pour l’instant.</p><p>Créez-en un, importez-en un, ou prenez-en un dans la bibliothèque ci-dessous.</p></div>'}
    <div class="row"><button type="button" class="primary" data-new>➕ Nouveau modèle</button><button type="button" data-import>📥 Importer un modèle</button></div>
    <details class="card" id="library" ${libOpen || newCount ? 'open' : ''}>
      <summary>📚 Bibliothèque (${library.length})${newCount ? ` · <span class="badge warn">${newCount} nouveau${newCount > 1 ? 'x' : ''}</span>` : ''}</summary>
      <p class="muted small">Des modèles prêts à l’emploi. « Ajouter » en fait une copie que vous pouvez modifier ou supprimer librement.</p>
      ${libraryCards}
    </details>
    <p class="muted small">❓ = une question est posée à la fin de l’étape. ⏳ = une attente. Les projets déjà démarrés gardent leur propre copie : modifier un modèle ne les change pas.</p>`;
  // Les nouveautés viennent d'être montrées : elles ne seront plus signalées « nouveau » (ni sur la page Projets) à la prochaine visite.
  if (newCount) markLibrarySeen();
}

// --- Partager et importer ------------------------------------------------------------------------

function previewHtml(t) {
  const exists = getTemplates().some((x) => x.name === t.name);
  return `<div class="card"><strong>${esc(t.name)}</strong> <span class="badge">${t.steps.length} étape${t.steps.length > 1 ? 's' : ''}</span>
    <p class="muted small" style="margin:4px 0">${esc(timerText(t).replace(/^ · /, '') || 'Sans délai')}</p>${stepList(t)}
    ${exists ? '<p class="small">Vous avez déjà un modèle de ce nom : une copie sera ajoutée.</p>' : ''}</div>`;
}

function shareSheet(id) {
  const template = getTemplates().find((t) => t.id === id);
  if (!template) return;
  const canShare = typeof navigator.share === 'function';
  const sheet = openSheet({
    title: `Partager « ${template.name} »`,
    html: `<p class="muted small">Envoyez ce code ou ce fichier : l’autre personne le colle ou le choisit dans Modèles → Importer. Seul le contenu du modèle est partagé, jamais vos projets.</p>
      <label for="share-code">Code du modèle</label>
      <textarea id="share-code" readonly rows="4" spellcheck="false" aria-label="Code du modèle" placeholder="Préparation du code…"></textarea>
      <div class="row" style="margin-top:8px"><button type="button" data-copy>Copier le code</button><button type="button" data-file>Télécharger le fichier</button>${canShare ? '<button type="button" data-native>Partager…</button>' : ''}</div>`,
    submitLabel: 'Fermer',
    hideCancel: true,
    onSubmit: () => {},
  });
  const box = sheet.form.querySelector('#share-code');
  let code = '';
  buildTemplateCode(template).then((c) => { code = c; box.value = c; }, (err) => { box.value = ''; sheet.setMessage(err.message); });
  sheet.form.querySelector('[data-copy]').addEventListener('click', async () => {
    if (!code) return;
    box.select();
    try { await navigator.clipboard.writeText(code); sheet.setMessage('Code copié.'); } catch (e) { sheet.setMessage('Copiez le code sélectionné (appui long, puis Copier).'); }
  });
  sheet.form.querySelector('[data-file]').addEventListener('click', () => {
    try {
      downloadBlob(new Blob([JSON.stringify(templateToShare(template), null, 2)], { type: 'application/json' }), templateFileName(template.name));
      sheet.setMessage('Fichier téléchargé.');
    } catch (err) {
      sheet.setMessage(err.message);
    }
  });
  const native = sheet.form.querySelector('[data-native]');
  if (native) {
    native.addEventListener('click', async () => {
      if (!code) return;
      try { await navigator.share({ title: `Modèle GTD : ${template.name}`, text: code }); } catch (e) { /* partage annulé */ }
    });
  }
}

// Importer : on colle un code ou on choisit un fichier, on voit un aperçu, puis on confirme.
function importSheet() {
  let parsed = null;
  const sheet = openSheet({
    title: 'Importer un modèle',
    html: `<label for="imp-code">Collez le code d’un modèle</label>
      <textarea id="imp-code" name="code" rows="4" spellcheck="false" placeholder="GTDM1:…" data-autofocus></textarea>
      <label for="imp-file">… ou choisissez un fichier</label>
      <input id="imp-file" type="file" accept=".json,application/json">
      <div id="imp-preview" role="status"></div>`,
    submitLabel: 'Lire le modèle',
    onSubmit: async (values, { form }) => {
      if (parsed) {
        saveTemplate(parsed);
        showToast('Modèle importé ✓');
        render();
        return undefined;
      }
      if (!String(values.code || '').trim()) throw new Error('Collez un code ou choisissez un fichier.');
      parsed = await readSharedTemplate(values.code);
      form.querySelector('#imp-preview').innerHTML = previewHtml(parsed);
      form.querySelector('button[type=submit]').textContent = 'Ajouter à mes modèles';
      return 'keep';
    },
  });
  const reset = () => {
    parsed = null;
    sheet.form.querySelector('#imp-preview').innerHTML = '';
    sheet.form.querySelector('button[type=submit]').textContent = 'Lire le modèle';
  };
  sheet.form.querySelector('#imp-code').addEventListener('input', reset);
  sheet.form.querySelector('#imp-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_SHARED_TEMPLATE_BYTES) { sheet.setMessage('Fichier trop volumineux pour un modèle.'); return; }
    try {
      sheet.form.querySelector('#imp-code').value = await file.text();
      reset();
      sheet.setMessage('');
    } catch (err) {
      sheet.setMessage('Lecture du fichier impossible.');
    }
  });
}

// --- Éditeur -------------------------------------------------------------------------------------

function stepOptions(draft, selected) {
  return `<option value=""${selected === null || selected === undefined ? ' selected' : ''}>— choisir —</option>` +
    draft.steps.map((s, i) => `<option value="${i}"${selected === i ? ' selected' : ''}>Étape ${i + 1}${s.title.trim() ? ` — ${esc(s.title.trim().slice(0, 40))}` : ''}</option>`).join('') +
    `<option value="end"${selected === 'end' ? ' selected' : ''}>Fin du projet</option>`;
}

function renderStep(draft, step, i) {
  const k = (name) => `${i}-${name}`;
  const ask = step.ask;
  const askBox = ask ? `
    <div class="ask-box">
      <label for="q-${i}" style="margin-top:0">Question posée à la fin de l’étape</label>
      <input id="q-${i}" type="text" maxlength="200" value="${esc(ask.question)}" data-step="${i}" data-f="question" data-key="${k('q')}" placeholder="Ex. : Continue-t-on avec la même partie ?">
      ${ask.options.map((o, j) => `
        <div class="option-row">
          <label for="o-${i}-${j}">Réponse ${j + 1}</label>
          <input id="o-${i}-${j}" type="text" maxlength="80" value="${esc(o.label)}" data-step="${i}" data-opt="${j}" data-f="label" data-key="${k(`o${j}`)}">
          <div class="row" style="align-items:flex-start">
            <div style="flex:1;min-width:150px"><label for="g-${i}-${j}">Mène à</label><select id="g-${i}-${j}" data-step="${i}" data-opt="${j}" data-f="goto" data-key="${k(`g${j}`)}">${stepOptions(draft, o.goto)}</select></div>
            <div style="flex:1;min-width:150px"><label for="c-${i}-${j}">Compte pour</label><select id="c-${i}-${j}" data-step="${i}" data-opt="${j}" data-f="count" data-key="${k(`c${j}`)}">${COUNT_OPTIONS.map(([v, l]) => `<option value="${v}"${(o.count || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
          </div>
          ${ask.options.length > 2 ? `<button type="button" class="small danger" data-del-opt data-step="${i}" data-opt="${j}" style="margin-top:6px">Retirer cette réponse</button>` : ''}
        </div>`).join('')}
      ${ask.options.length < 4 ? `<button type="button" class="small" data-add-opt data-step="${i}" style="margin-top:8px">+ Ajouter une réponse</button>` : ''}
      <label class="inline-check"><input type="checkbox" data-step="${i}" data-f="hasResult" data-key="${k('hr')}" ${ask.result ? 'checked' : ''}> Demander un résultat (ex. une note)</label>
      ${ask.result ? `<label for="r-${i}">Intitulé du résultat</label><input id="r-${i}" type="text" maxlength="40" value="${esc(ask.result.label)}" data-step="${i}" data-f="resultLabel" data-key="${k('rl')}">` : ''}
    </div>` : '';
  return `
    <div class="step-card" data-step-card="${i}">
      <div class="head"><strong>Étape ${i + 1}</strong>
        <span class="row-actions">
          <button type="button" class="small" data-up data-step="${i}" aria-label="Monter l’étape ${i + 1}" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="small" data-down data-step="${i}" aria-label="Descendre l’étape ${i + 1}" ${i === draft.steps.length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" class="small danger" data-del-step data-step="${i}" aria-label="Supprimer l’étape ${i + 1}" ${draft.steps.length === 1 ? 'disabled' : ''}>✕</button>
        </span></div>
      <label for="t-${i}">Ce qu’il faut faire</label>
      <input id="t-${i}" type="text" maxlength="200" value="${esc(step.title)}" data-step="${i}" data-f="title" data-key="${k('t')}" placeholder="Verbe + objet : écouter l’audio">
      <label for="k-${i}">Type</label>
      <select id="k-${i}" data-step="${i}" data-f="kind" data-key="${k('k')}"><option value="action"${step.kind === 'action' ? ' selected' : ''}>Action à faire</option><option value="waiting"${step.kind === 'waiting' ? ' selected' : ''}>Attente (quelque chose à recevoir)</option></select>
      ${step.kind === 'waiting' ? `<label for="w-${i}">J’attends</label><input id="w-${i}" type="text" maxlength="80" value="${esc(step.waitingFor)}" data-step="${i}" data-f="waitingFor" data-key="${k('w')}" placeholder="Ex. : l’audio de l’enseignant">` : ''}
      <label class="inline-check"><input type="checkbox" data-step="${i}" data-f="hasAsk" data-key="${k('ha')}" ${ask ? 'checked' : ''}> Poser une question à la fin de cette étape</label>
      ${askBox}
    </div>`;
}

function renderEditor() {
  const d = editing;
  const timer = d.timer;
  const stepSelect = (name, selected) => `<select id="timer-${name}" data-f="timer-${name}" data-key="timer-${name}">${d.steps.map((s, i) => `<option value="${i}"${selected === i ? ' selected' : ''}>Étape ${i + 1}${s.title.trim() ? ` — ${esc(s.title.trim().slice(0, 40))}` : ''}</option>`).join('')}</select>`;
  document.getElementById('main').innerHTML = `
    <form data-editor novalidate>
      <h2 style="margin-top:0">${d.id ? 'Modifier le modèle' : 'Nouveau modèle'}</h2>
      <label for="m-name">Nom du modèle</label>
      <input id="m-name" type="text" maxlength="80" value="${esc(d.name)}" data-f="name" data-key="name" placeholder="Ex. : Enseignement continu">
      <h2>Étapes</h2>
      ${d.steps.map((s, i) => renderStep(d, s, i)).join('')}
      <button type="button" class="block" data-add-step>➕ Ajouter une étape</button>
      <h2>Délai</h2>
      <label class="inline-check"><input type="checkbox" data-f="hasTimer" data-key="hasTimer" ${timer ? 'checked' : ''} ${d.steps.length < 2 ? 'disabled' : ''}> Imposer un délai entre deux étapes</label>
      ${timer ? `<div class="row" style="align-items:flex-end;margin-top:8px">
          <div style="flex:2;min-width:180px"><label for="timer-from">Le délai démarre quand je termine</label>${stepSelect('from', timer.from)}</div>
          <div style="flex:2;min-width:180px"><label for="timer-to">et se termine quand je termine</label>${stepSelect('to', timer.to)}</div>
          <div style="flex:1;min-width:90px"><label for="timer-days">Jours</label><input id="timer-days" type="number" min="1" max="365" value="${esc(timer.days)}" data-f="timer-days" data-key="timer-days"></div>
        </div>
        <p class="muted small">Les étapes entre les deux reçoivent l’échéance du délai, et l’appli compte combien de tours l’ont respecté.</p>` : ''}
      <p class="card warn" role="alert" ${editError ? '' : 'hidden'}>${esc(editError)}</p>
      <div class="row between" style="margin-top:14px"><button type="button" data-cancel>Annuler</button><button type="submit" class="primary">Enregistrer le modèle</button></div>
    </form>`;
  if (focusKey) {
    const el = document.querySelector(`[data-key="${focusKey}"]`);
    if (el) el.focus();
    focusKey = null;
  }
}

function render() {
  if (editing) renderEditor();
  else {
    ensureDefaultTemplates();
    renderList();
  }
}

// --- Modifications du brouillon ------------------------------------------------------------------

// Quand on déplace ou supprime des étapes, les renvois des réponses et du délai suivent (ou deviennent « à choisir »).
function remap(draft, mapping) {
  draft.steps.forEach((s) => {
    if (s.ask) s.ask.options.forEach((o) => { if (Number.isInteger(o.goto)) o.goto = mapping(o.goto); });
  });
  if (draft.timer) {
    const from = mapping(draft.timer.from);
    const to = mapping(draft.timer.to);
    draft.timer = from === null || to === null || from >= to ? null : { ...draft.timer, from, to };
  }
}

function applyField(target) {
  const d = editing;
  const f = target.dataset.f;
  if (f === 'name') { d.name = target.value; return false; }
  if (f === 'timer-from' || f === 'timer-to' || f === 'timer-days') {
    if (!d.timer) return false;
    d.timer[f.slice(6)] = Number(target.value);
    return false;
  }
  if (f === 'hasTimer') {
    d.timer = target.checked ? { from: 0, to: Math.min(d.steps.length - 1, 3), days: 3 } : null;
    return true;
  }
  const step = d.steps[Number(target.dataset.step)];
  if (!step) return false;
  if (f === 'title') { step.title = target.value; return false; }
  if (f === 'waitingFor') { step.waitingFor = target.value; return false; }
  if (f === 'kind') { step.kind = target.value; return true; }
  if (f === 'hasAsk') {
    step.ask = target.checked ? { question: '', options: [{ label: '', goto: null, count: '' }, { label: '', goto: null, count: '' }], result: null } : null;
    return true;
  }
  if (f === 'question') { step.ask.question = target.value; return false; }
  if (f === 'hasResult') { step.ask.result = target.checked ? { label: 'Résultat' } : null; return true; }
  if (f === 'resultLabel') { step.ask.result.label = target.value; return false; }
  const opt = step.ask && step.ask.options[Number(target.dataset.opt)];
  if (!opt) return false;
  if (f === 'label') { opt.label = target.value; return false; }
  if (f === 'count') { opt.count = target.value; return false; }
  if (f === 'goto') { opt.goto = target.value === '' ? null : target.value === 'end' ? 'end' : Number(target.value); return false; }
  return false;
}

// Les listes « Mène à » et le délai affichent les titres des étapes : on les met à jour sur place pendant la frappe,
// sans redessiner le formulaire (un redessin pendant un clic ferait perdre ce clic).
function refreshStepLabels() {
  document.querySelectorAll('[data-f="goto"] option, [data-f="timer-from"] option, [data-f="timer-to"] option').forEach((o) => {
    if (!/^\d+$/.test(o.value)) return;
    const i = Number(o.value);
    const title = editing.steps[i] ? editing.steps[i].title.trim().slice(0, 40) : '';
    o.textContent = `Étape ${i + 1}${title ? ` — ${title}` : ''}`;
  });
}

document.addEventListener('input', (e) => {
  if (!editing || !e.target.dataset || !e.target.dataset.f || e.target.type === 'checkbox' || e.target.tagName === 'SELECT') return;
  applyField(e.target);
  if (e.target.dataset.f === 'title') refreshStepLabels();
});

document.addEventListener('change', (e) => {
  if (!editing || !e.target.dataset || !e.target.dataset.f) return;
  if (applyField(e.target)) {
    focusKey = e.target.dataset.key;
    renderEditor();
  }
});

function startSheet(id) {
  const template = getTemplates().find((t) => t.id === id);
  if (!template) return;
  openSheet({
    title: `Démarrer : ${template.name}`,
    html: `<label for="start-name">Nom du projet</label><input id="start-name" name="title" type="text" maxlength="${MAX_TITLE}" placeholder="Ex. : Sciences — partie 1" autocomplete="off" data-autofocus>
      <p class="muted small">La première étape (« ${esc(template.steps[0].title)} ») apparaît tout de suite${template.steps[0].kind === 'waiting' ? ' dans « en attente »' : ' dans vos actions'}.</p>`,
    submitLabel: 'Démarrer',
    onSubmit: (v) => {
      startFlow(id, v.title);
      location.href = 'projects.html';
    },
  });
}

document.addEventListener('click', (e) => {
  const t = e.target;
  if (!editing) {
    const card = t.closest('[data-template]');
    const lib = t.closest('[data-lib]');
    const tpl = card && getTemplates().find((x) => x.id === card.dataset.template);
    if (t.closest('[data-new]')) { editing = toDraft(null); editError = ''; render(); }
    else if (t.closest('[data-import]')) importSheet();
    else if (lib && t.closest('[data-lib-add]')) {
      try { addLibraryTemplate(lib.dataset.lib); libOpen = true; showToast('Ajouté à vos modèles ✓'); render(); } catch (err) { showToast(err.message); }
    }
    else if (tpl && t.closest('[data-start]')) startSheet(tpl.id);
    else if (tpl && t.closest('[data-edit]')) { editing = toDraft(tpl); editing.id = tpl.id; editError = ''; render(); }
    else if (tpl && t.closest('[data-dup]')) { editing = toDraft(duplicateDraft(tpl)); editError = ''; render(); }
    else if (tpl && t.closest('[data-share]')) shareSheet(tpl.id);
    else if (tpl && t.closest('[data-remove]')) {
      if (confirm(`Supprimer le modèle « ${tpl.name} » ? Les projets déjà démarrés ne sont pas touchés.`)) {
        try { removeTemplate(tpl.id); showToast('Modèle supprimé'); render(); } catch (err) { showToast(err.message); }
      }
    }
    return;
  }
  const d = editing;
  const si = t.dataset && t.dataset.step !== undefined ? Number(t.dataset.step) : null;
  const btn = t.closest('button');
  if (!btn) return;
  if (btn.matches('[data-cancel]')) { editing = null; editError = ''; render(); return; }
  if (btn.matches('[data-add-step]')) { d.steps.push(blankStep()); focusKey = `${d.steps.length - 1}-t`; renderEditor(); return; }
  if (btn.matches('[data-del-step]')) {
    const at = Number(btn.dataset.step);
    d.steps.splice(at, 1);
    remap(d, (n) => (n === at ? null : n > at ? n - 1 : n));
    renderEditor();
    return;
  }
  if (btn.matches('[data-up], [data-down]')) {
    const a = Number(btn.dataset.step);
    const b = btn.matches('[data-up]') ? a - 1 : a + 1;
    if (b < 0 || b >= d.steps.length) return;
    [d.steps[a], d.steps[b]] = [d.steps[b], d.steps[a]];
    remap(d, (n) => (n === a ? b : n === b ? a : n));
    if (d.timer && d.timer.from >= d.timer.to) d.timer = null; // l'ordre a changé : le délai doit être rechoisi
    renderEditor();
    return;
  }
  if (btn.matches('[data-add-opt]')) { d.steps[Number(btn.dataset.step)].ask.options.push({ label: '', goto: null, count: '' }); renderEditor(); return; }
  if (btn.matches('[data-del-opt]')) { d.steps[Number(btn.dataset.step)].ask.options.splice(Number(btn.dataset.opt), 1); renderEditor(); }
});

document.addEventListener('submit', (e) => {
  if (!editing || !e.target.matches('[data-editor]')) return;
  e.preventDefault();
  try {
    const d = editing;
    const draft = {
      id: d.id,
      name: d.name,
      steps: d.steps.map((s) => ({
        title: s.title,
        kind: s.kind,
        waitingFor: s.kind === 'waiting' ? s.waitingFor : null,
        ask: s.ask ? { question: s.ask.question, options: s.ask.options.map((o) => ({ label: o.label, goto: o.goto, count: o.count || '' })), result: s.ask.result } : null,
      })),
      timer: d.timer,
    };
    saveTemplate(draft);
    editing = null;
    editError = '';
    showToast('Modèle enregistré ✓');
    render();
  } catch (err) {
    editError = err.message;
    renderEditor();
    const alert = document.querySelector('[data-editor] [role=alert]');
    if (alert) alert.scrollIntoView({ block: 'center' });
  }
});

document.addEventListener('toggle', (e) => { if (e.target.id === 'library') libOpen = e.target.open; }, true);

registerRender(() => { if (!editing) render(); });
