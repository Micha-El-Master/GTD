// Édition d'un élément ou d'un projet dans une feuille modale. Chargé par les pages qui affichent des éléments modifiables.
const EDIT_TIMES = [5, 10, 15, 30, 45, 60, 90, 120];

function optionTags(values, current, labelOf = (v) => v, blank = '—') {
  const list = current !== null && current !== undefined && current !== '' && !values.includes(current) ? [...values, current] : values;
  return `<option value="">${esc(blank)}</option>` + list.map((v) => `<option value="${esc(v)}"${String(v) === String(current ?? '') ? ' selected' : ''}>${esc(labelOf(v))}</option>`).join('');
}

function openEditItem(id) {
  const item = getItems().find((i) => i.id === id);
  if (!item) return;
  const settings = getSettings();
  const projects = getProjects().filter((p) => p.status !== 'done');
  const canDate = item.status === 'next' || item.status === 'waiting';
  const rep = item.repeat || { unit: '', every: 1 };

  const parts = [
    `<label for="e-title">Titre</label><input id="e-title" name="title" type="text" maxlength="${MAX_TITLE}" value="${esc(item.title)}" data-autofocus>`,
    `<label for="e-notes">Notes et liens</label><textarea id="e-notes" name="notes" maxlength="5000">${esc(item.notes || '')}</textarea>`,
  ];
  if (item.status === 'waiting') {
    parts.push(`<label for="e-waitingFor">J’attends</label><input id="e-waitingFor" name="waitingFor" type="text" maxlength="80" value="${esc(item.waitingFor || '')}">`);
  }
  if (item.status === 'next') {
    parts.push(`<label for="e-context">Contexte</label><select id="e-context" name="context">${optionTags(settings.contexts, item.context)}</select>
      <div class="row" style="align-items:flex-start">
        <div style="flex:1;min-width:120px"><label for="e-timeMin">Durée</label><select id="e-timeMin" name="timeMin">${optionTags(EDIT_TIMES, item.timeMin, (m) => `${m} min`)}</select></div>
        <div style="flex:1;min-width:120px"><label for="e-energy">Énergie requise</label><select id="e-energy" name="energy">${optionTags(ENERGY_LEVELS, item.energy, (e) => ENERGY_LABELS[e])}</select></div>
      </div>`);
  }
  if (canDate) {
    parts.push(`<label for="e-dueDate">Échéance</label><input id="e-dueDate" name="dueDate" type="date" value="${esc(item.dueDate || '')}">`);
  }
  if (item.status === 'next') {
    parts.push(`<label for="e-startDate">Pas avant le <span class="muted small">(cachée jusque-là)</span></label><input id="e-startDate" name="startDate" type="date" value="${esc(item.startDate || '')}">`);
    parts.push(`<div class="row" style="align-items:flex-end">
        <div style="flex:2;min-width:140px"><label for="e-repeatUnit">Répéter</label><select id="e-repeatUnit" name="repeatUnit">
          <option value="">Jamais</option>
          ${REPEAT_UNITS.map((u) => `<option value="${u}"${rep.unit === u ? ' selected' : ''}>${{ day: 'Tous les jours', week: 'Toutes les semaines', month: 'Tous les mois', year: 'Tous les ans' }[u]}</option>`).join('')}
        </select></div>
        <div style="flex:1;min-width:90px"><label for="e-repeatEvery">Tous les</label><input id="e-repeatEvery" name="repeatEvery" type="number" min="1" max="365" value="${esc(rep.every)}"></div>
      </div>
      <p class="muted small">À la fin de l’action, la suivante est créée automatiquement à la prochaine date.</p>`);
  }
  if (item.status === 'someday') {
    parts.push(`<label for="e-reviewAt">À réexaminer le</label><input id="e-reviewAt" name="reviewAt" type="date" value="${esc(item.reviewAt || '')}">`);
  }
  if (canDate && projects.length) {
    parts.push(`<label for="e-projectId">Projet</label><select id="e-projectId" name="projectId">${optionTags(projects.map((p) => p.id), item.projectId, (pid) => projects.find((p) => p.id === pid).title, 'Aucun')}</select>`);
  }

  const agenda = item.dueDate && canDate ? '<button type="button" data-sheet-agenda>📅 Agenda</button>' : '';
  const sheet = openSheet({
    title: 'Modifier',
    html: parts.join(''),
    extra: agenda,
    onSubmit: (v) => {
      const patch = { title: v.title, notes: v.notes };
      if (item.status === 'waiting') patch.waitingFor = v.waitingFor;
      if (item.status === 'next') {
        patch.context = v.context || null;
        patch.timeMin = v.timeMin || null;
        patch.energy = v.energy || null;
        patch.repeat = v.repeatUnit ? { unit: v.repeatUnit, every: Number(v.repeatEvery || 1) } : null;
        patch.startDate = v.startDate || null;
      }
      if (canDate) patch.dueDate = v.dueDate || null;
      if (item.status === 'someday') patch.reviewAt = v.reviewAt || null;
      if (canDate && 'projectId' in v) patch.projectId = v.projectId || null;
      if (patch.repeat && !patch.dueDate) { /* sans échéance, la première occurrence part d'aujourd'hui */ }
      runWithUndo('Modifié ✓', () => applyItemEdit(id, patch));
    },
  });
  const btn = sheet.form.querySelector('[data-sheet-agenda]');
  if (btn) {
    btn.addEventListener('click', () => {
      try {
        downloadICS(buildItemICS(getItems().find((i) => i.id === id) || item, appUrl()), `gtd-${id}.ics`);
      } catch (err) {
        sheet.setMessage(err.message);
      }
    });
  }
}

function openEditProject(id) {
  const project = getProjects().find((p) => p.id === id);
  if (!project) return;
  const horizons = getHorizons();
  const areas = horizons.filter((h) => h.level === 'areas');
  const goals = horizons.filter((h) => h.level === 'goals');
  const pick = (label, name, list, current) => (list.length
    ? `<label for="e-${name}">${label}</label><select id="e-${name}" name="${name}">${optionTags(list.map((h) => h.id), current, (hid) => list.find((h) => h.id === hid).title, 'Aucun')}</select>`
    : '');
  openSheet({
    title: 'Modifier le projet',
    html: `<label for="e-title">Nom du projet</label><input id="e-title" name="title" type="text" maxlength="${MAX_TITLE}" value="${esc(project.title)}" data-autofocus>
      <label for="e-outcome">Résultat voulu</label><textarea id="e-outcome" name="outcome" maxlength="1000">${esc(project.outcome || '')}</textarea>
      ${pick('Domaine de responsabilité', 'areaId', areas, project.areaId)}${pick('Objectif lié', 'goalId', goals, project.goalId)}
      <label class="inline-check"><input type="checkbox" name="sequential" ${project.sequential ? 'checked' : ''}> Dans l’ordre : une seule action disponible à la fois</label>
      <p class="muted small">Sinon, toutes les actions du projet sont disponibles en parallèle.</p>`,
    onSubmit: (v) => {
      const patch = { title: v.title, outcome: v.outcome, sequential: v.sequential === 'on' };
      if ('areaId' in v) patch.areaId = v.areaId || null;
      if ('goalId' in v) patch.goalId = v.goalId || null;
      runWithUndo('Projet modifié ✓', () => applyProjectEdit(id, patch));
    },
  });
}

document.addEventListener('click', (e) => {
  const editItemBtn = e.target.closest('[data-edit-item]');
  if (editItemBtn) {
    const row = editItemBtn.closest('[data-id]');
    if (row) openEditItem(row.dataset.id);
    return;
  }
  const editProjectBtn = e.target.closest('[data-edit-project]');
  if (editProjectBtn) {
    const card = editProjectBtn.closest('[data-project]');
    if (card) openEditProject(card.dataset.project);
  }
});
