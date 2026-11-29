// Projets : chaque projet actif doit avoir au moins une action suivante (ou une attente).
function horizonTitle(horizons, id) {
  const h = horizons.find((x) => x.id === id);
  return h ? h.title : '';
}

// État d'un projet à cycle : partie, tour, étape, délai, respect du délai, résultats.
function flowBlock(project, today) {
  if (!project.flow) return '';
  const f = flowSummary(project.flow, today);
  let deadline = '';
  if (f.deadline) {
    const when = f.daysLeft > 1 ? `${f.daysLeft} jours restants` : f.daysLeft === 1 ? 'demain' : f.daysLeft === 0 ? 'aujourd’hui' : `en retard de ${-f.daysLeft} jour${f.daysLeft < -1 ? 's' : ''}`;
    deadline = `<p><strong>⏱ À rendre avant le ${esc(formatDateFr(f.deadline))}</strong> · ${when}</p>`;
  }
  const t = project.flow.timer;
  const respected = f.cycles ? `<p class="muted">Délai de ${t ? t.days : ''} jours respecté : ${f.onTime} tour${f.onTime > 1 ? 's' : ''} sur ${f.cycles}</p>` : '';
  const results = f.results.length ? `<p class="muted">Résultats : ${f.results.slice(-6).map((r) => `partie ${r.part} : ${esc(r.value)}`).join(' · ')}</p>` : '';
  return `<div class="flow small"><p>🔄 <strong>${esc(f.label)}</strong> · étape ${f.step}/${f.total} : ${esc(f.stepTitle)}</p>${deadline}${respected}${results}</div>`;
}

let doneOpen = false; // la section « terminés » reste ouverte pendant qu'on y travaille

// Une ligne d'action dans la carte d'un projet. Dans un projet « dans l'ordre » : numéro, « à suivre » et boutons ↑ ↓.
function projectRow(i, n, total, p, today) {
  const sequential = !!p.sequential;
  const upcoming = sequential && n > 0;
  const lead = i.status === 'next'
    ? `<button type="button" class="check" data-complete aria-label="Terminer : ${esc(i.title)}">${sequential ? n + 1 : '○'}</button>`
    : Number.isInteger(i.flowStep)
      ? `<button type="button" class="small primary" data-complete aria-label="Reçu : ${esc(i.title)}">Reçu</button>`
      : '<span class="check" aria-hidden="true" style="display:flex;align-items:center;justify-content:center">⏳</span>';
  const detail = i.status === 'waiting' ? `en attente de ${esc(i.waitingFor)}` : actionMeta(i, today);
  const moves = sequential && total > 1
    ? `<button type="button" class="small" data-move-up aria-label="Monter : ${esc(i.title)}" ${n === 0 ? 'disabled' : ''}>↑</button><button type="button" class="small" data-move-down aria-label="Descendre : ${esc(i.title)}" ${n === total - 1 ? 'disabled' : ''}>↓</button>`
    : '';
  return `<li data-id="${esc(i.id)}" ${upcoming ? 'class="upcoming"' : ''}>${lead}<div class="body"><div class="title">${esc(i.title)}${upcoming ? ' <span class="badge">à suivre</span>' : ''}</div><div class="muted small">${detail}</div>${notesHtml(i)}</div><div class="row-actions">${moves}<button type="button" class="small" data-edit-item aria-label="Modifier : ${esc(i.title)}" title="Modifier">✎</button></div></li>`;
}

// État d'un projet « dans l'ordre » : ce qui bloque la suite.
function sequenceNote(info) {
  if (info.blockedByWaiting) return '<p class="muted small" style="margin:4px 0">⏳ En attente : la suite est bloquée tant que ce n’est pas reçu.</p>';
  if (info.blockedByDate) return `<p class="muted small" style="margin:4px 0">📅 La prochaine action est différée jusqu’au ${esc(formatDateFr(info.first.startDate, false))}.</p>`;
  return '';
}

function renderProjects() {
  const today = todayISO();
  const data = loadData();
  const { items, projects, horizons } = data;
  const health = projectHealth(projects, items);
  const parked = projects.filter((p) => p.status === 'someday');
  const finished = projects.filter((p) => p.status === 'done').sort((a, b) => ((b.doneAt || '') < (a.doneAt || '') ? -1 : 1));
  const areas = horizons.filter((h) => h.level === 'areas');
  const goals = horizons.filter((h) => h.level === 'goals');
  const pick = (label, name, list) => (list.length ? `<label for="np-${name}">${label}</label><select id="np-${name}" name="${name}"><option value="">—</option>${list.map((h) => `<option value="${esc(h.id)}">${esc(h.title)}</option>`).join('')}</select>` : '');

  const card = ({ project: p, nextCount, waitingCount, stalled }) => {
    const info = p.sequential ? sequenceInfo(p, items, today) : null;
    const mine = p.sequential ? projectSequenceItems(p, items) : items.filter((i) => i.projectId === p.id && (i.status === 'next' || i.status === 'waiting')).sort(compareActions);
    const tags = [horizonTitle(horizons, p.areaId) && `🧭 ${esc(horizonTitle(horizons, p.areaId))}`, horizonTitle(horizons, p.goalId) && `🎯 ${esc(horizonTitle(horizons, p.goalId))}`].filter(Boolean).join(' · ');
    return `<div class="card ${stalled ? 'warn' : ''}" data-project="${esc(p.id)}">
      <div class="row between"><strong>${esc(p.title)}</strong><button type="button" class="small" data-edit-project aria-label="Modifier le projet ${esc(p.title)}" title="Modifier">✎</button></div>
      <div class="row between" style="margin-top:4px">${stalled ? '<span class="badge warn">Bloqué : aucune prochaine action</span>' : info
        ? `<span class="badge">Dans l’ordre · ${info.available ? '1 disponible' : 'aucune disponible'}${info.upcoming.length ? ` · ${info.upcoming.length} à suivre` : ''}</span>`
        : `<span class="badge">${nextCount} action${nextCount > 1 ? 's' : ''}${waitingCount ? ` · ${waitingCount} en attente` : ''}</span>`}</div>
      ${info ? sequenceNote(info) : ''}
      ${p.outcome ? `<p class="muted small" style="margin:4px 0">Résultat voulu : ${esc(p.outcome)}</p>` : ''}
      ${tags ? `<p class="muted small" style="margin:4px 0">${tags}</p>` : ''}
      ${flowBlock(p, today)}
      ${stalled && p.flow ? '<button type="button" class="small primary" data-resume-flow>Reprendre le cycle à l’étape en cours</button>' : ''}
      ${mine.length ? `<ul class="list">${mine.map((i, n) => projectRow(i, n, mine.length, p, today)).join('')}</ul>` : ''}
      <form data-add-action class="row" style="margin-top:8px" novalidate>
        <label class="visually-hidden" for="a-${esc(p.id)}">Nouvelle action pour ${esc(p.title)}</label>
        <input id="a-${esc(p.id)}" name="title" type="text" maxlength="${MAX_TITLE}" placeholder="Prochaine action (verbe + objet)" autocomplete="off" style="flex:1;min-width:140px">
        <button type="submit" class="primary">Ajouter</button>
      </form>
      <div class="row" style="margin-top:8px">
        <button type="button" class="small" data-finish>Terminer le projet</button>
        <button type="button" class="small" data-park>Un jour / peut-être</button>
        <button type="button" class="small danger" data-delete-project aria-label="Supprimer le projet ${esc(p.title)}">Supprimer</button>
      </div>
    </div>`;
  };

  document.getElementById('main').innerHTML = `
    <p><a class="btn" href="templates.html">📋 Modèles de projet (cycles à répéter)${libraryNewCount() ? ` · <span class="badge warn">${libraryNewCount()} nouveau${libraryNewCount() > 1 ? 'x' : ''}</span>` : ''}</a></p>
    ${health.length ? health.map(card).join('') : '<div class="empty"><p>Aucun projet actif.</p><p>Un projet naît à la clarification d’un élément qui demande plusieurs actions, ou ci-dessous.</p></div>'}
    ${parked.length ? `<h2>Un jour / peut-être</h2>${parked.map((p) => `<div class="card" data-project="${esc(p.id)}"><div class="row between"><span>${esc(p.title)}</span><span class="row-actions"><button type="button" class="small" data-activate>Réactiver</button><button type="button" class="small danger" data-delete-project aria-label="Supprimer le projet ${esc(p.title)}">Supprimer</button></span></div></div>`).join('')}` : ''}
    <details class="card"><summary>➕ Nouveau projet</summary>
      <form data-new-project novalidate>
        <label for="np-title">Nom du projet</label><input id="np-title" name="title" type="text" maxlength="${MAX_TITLE}" autocomplete="off">
        <label for="np-outcome">Résultat voulu</label><textarea id="np-outcome" name="outcome" maxlength="1000"></textarea>
        <label for="np-first">Première action</label><input id="np-first" name="first" type="text" maxlength="${MAX_TITLE}" autocomplete="off">
        <label class="inline-check"><input type="checkbox" name="sequential"> Dans l’ordre : une seule action disponible à la fois</label>
        ${pick('Domaine de responsabilité', 'areaId', areas)}${pick('Objectif lié', 'goalId', goals)}
        <p class="small muted" id="np-error" role="alert"></p>
        <button type="submit" class="primary block">Créer le projet</button>
      </form>
    </details>
    ${finished.length ? `<details class="card" id="done-projects" ${doneOpen ? 'open' : ''}><summary>Projets terminés (${finished.length})</summary>
      ${finished.map((p) => `<div class="card" data-project="${esc(p.id)}">
        <div><strong>${esc(p.title)}</strong></div>
        <p class="muted small" style="margin:4px 0">${p.doneAt ? `Terminé le ${esc(formatDateFr(p.doneAt, false))}` : 'Terminé'}${p.flow ? ` · cycle arrêté à la partie ${p.flow.part}${p.flow.results.length ? ` · ${p.flow.results.length} résultat${p.flow.results.length > 1 ? 's' : ''}` : ''}` : ''}</p>
        <div class="row"><button type="button" class="small" data-reopen-project>Rouvrir</button><button type="button" class="small danger" data-delete-project aria-label="Supprimer le projet ${esc(p.title)}">Supprimer</button></div>
      </div>`).join('')}
    </details>` : ''}`;
}

// Supprimer un projet : l'utilisateur décide du sort de ses actions (garder, boîte, tout supprimer), avec « Annuler » ensuite.
function openDeleteProject(id) {
  const project = getProjects().find((p) => p.id === id);
  if (!project) return;
  const c = projectContents(getItems(), id);
  const cycle = project.flow ? `<p class="muted small">Son cycle (partie ${project.flow.part}, tour ${project.flow.round}) est supprimé avec lui ; le modèle reste disponible.</p>` : '';
  const done = (message) => () => message;
  if (c.total === 0) {
    openSheet({
      title: `Supprimer « ${project.title} » ?`,
      html: `<p class="muted">Ce projet ne contient aucune action.</p>${cycle}`,
      submitLabel: 'Supprimer le projet',
      onSubmit: () => { runWithUndo(done('Projet supprimé'), () => deleteProject(id, 'all')); },
    });
    return;
  }
  const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
  const choices = [
    ['detach', 'Garder les actions, sans projet', 'Elles restent dans vos listes ; les terminées restent dans l’historique.', false],
    ['inbox', `Renvoyer ${plural(c.open, 'action')} en cours dans la boîte`, 'Pour les clarifier à nouveau.', c.open === 0],
    ['all', `Tout supprimer (${plural(c.total, 'élément')})`, 'Le projet et toutes ses actions, y compris celles déjà terminées.', false],
  ];
  openSheet({
    title: `Supprimer « ${project.title} » ?`,
    html: `<p class="muted small">${plural(c.open, 'action')} en cours, ${plural(c.done, 'terminée')}.</p>${cycle}
      <div class="stack" role="radiogroup" aria-label="Sort des actions">${choices.map(([value, label, hint, disabled], i) => `<label class="radio"><input type="radio" name="mode" value="${value}"${i === 0 ? ' checked' : ''}${disabled ? ' disabled' : ''}><span>${esc(label)}<br><span class="muted small">${esc(hint)}</span></span></label>`).join('')}</div>`,
    submitLabel: 'Supprimer le projet',
    onSubmit: (v) => {
      const mode = v.mode || 'detach';
      runWithUndo(() => ({ all: `Projet et ${plural(c.total, 'élément')} supprimés`, detach: 'Projet supprimé · actions gardées', inbox: `Projet supprimé · ${plural(c.open, 'action')} dans la boîte` }[mode]), () => deleteProject(id, mode));
    },
  });
}

document.addEventListener('toggle', (e) => { if (e.target.id === 'done-projects') doneOpen = e.target.open; }, true);

document.addEventListener('submit', (e) => {
  const addForm = e.target.closest('[data-add-action]');
  const newForm = e.target.closest('[data-new-project]');
  try {
    if (addForm) {
      e.preventDefault();
      const id = addForm.closest('[data-project]').dataset.project;
      const title = new FormData(addForm).get('title');
      if (!String(title).trim()) return;
      addNextAction(title, { projectId: id });
      notifyChanged();
    } else if (newForm) {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(newForm).entries());
      const err = document.getElementById('np-error');
      if (!String(f.title).trim()) { err.textContent = 'Donnez un nom au projet.'; return; }
      if (!String(f.first).trim()) { err.textContent = 'Un projet actif a besoin d’une première action.'; return; }
      const project = addProject(f.title, { outcome: f.outcome, areaId: f.areaId || null, goalId: f.goalId || null, sequential: f.sequential === 'on' });
      try {
        addNextAction(f.first, { projectId: project.id });
      } catch (inner) {
        updateProject(project.id, { status: 'someday' });
        throw inner;
      }
      showToast('Projet créé');
      notifyChanged();
    }
  } catch (err) {
    showToast(err.message);
  }
});

document.addEventListener('click', (e) => {
  const holder = e.target.closest('[data-project]');
  try {
    const move = e.target.closest('[data-move-up], [data-move-down]');
    if (holder && move) {
      const row = move.closest('li[data-id]');
      moveInProject(holder.dataset.project, row.dataset.id, move.matches('[data-move-up]') ? -1 : 1);
      notifyChanged();
    } else if (holder && e.target.closest('[data-delete-project]')) {
      openDeleteProject(holder.dataset.project);
    } else if (holder && e.target.closest('[data-reopen-project]')) {
      runWithUndo('Projet rouvert', () => reopenProject(holder.dataset.project));
    } else if (holder && e.target.closest('[data-resume-flow]')) {
      runWithUndo('Étape en cours recréée', () => resumeFlow(holder.dataset.project));
    } else if (e.target.closest('[data-complete]')) {
      const row = e.target.closest('li[data-id]');
      completeFlow(row.dataset.id);
    } else if (holder && e.target.closest('[data-finish]')) {
      const open = getItems().filter((i) => i.projectId === holder.dataset.project && (i.status === 'next' || i.status === 'waiting')).length;
      if (open && !confirm(`Ce projet a encore ${open} action${open > 1 ? 's' : ''} ouverte${open > 1 ? 's' : ''}. Les terminer avec le projet ?`)) return;
      runWithUndo('Projet terminé 🎉', () => {
        const today = todayISO();
        const pid = holder.dataset.project;
        // Les actions répétées ne se re-créent pas : terminer le projet les termine pour de bon.
        const items = getItems().map((i) => (i.projectId === pid && (i.status === 'next' || i.status === 'waiting') ? { ...i, status: 'done', doneAt: today, repeat: null } : i));
        if (!saveItems(items)) throw new Error('Impossible d’enregistrer');
        const project = getProjects().find((x) => x.id === pid);
        updateProject(pid, { status: 'done', doneAt: today, ...(project && project.flow ? { flow: { ...project.flow, finished: true } } : {}) });
      });
    } else if (holder && e.target.closest('[data-park]')) {
      runWithUndo('Projet mis de côté', () => updateProject(holder.dataset.project, { status: 'someday' }));
    } else if (holder && e.target.closest('[data-activate]')) {
      updateProject(holder.dataset.project, { status: 'active' });
      notifyChanged();
    }
  } catch (err) {
    showToast(err.message);
  }
});

registerRender(renderProjects);
