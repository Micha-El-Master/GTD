// Actions suivantes : on filtre par contexte, temps disponible et énergie, jamais par priorité automatique.
let filtersOpen = false; // le panneau reste ouvert tant qu'on y touche, même quand le dernier filtre est effacé

function renderActions() {
  const today = todayISO();
  const data = loadData();
  const filters = getFilters();
  const list = filterNextActions(data.items, data.projects, filters);
  const projectName = (id) => (data.projects.find((p) => p.id === id) || {}).title;
  const totalNext = filterNextActions(data.items, data.projects).length;
  const active = filters.context || filters.maxMinutes || filters.energy;

  const rows = list.map((i) => {
    const meta = actionMeta(i, today);
    const project = projectName(i.projectId);
    return `
    <li class="${i.dueDate && i.dueDate < today ? 'overdue' : ''}" data-id="${esc(i.id)}">
      <button type="button" class="check" data-complete aria-label="Terminer : ${esc(i.title)}">○</button>
      <div class="body">
        <div class="title">${esc(i.title)}</div>
        <div class="muted small">${meta}${project ? `${meta ? ' · ' : ''}📁 ${esc(project)}` : ''}</div>
        ${notesHtml(i)}
      </div>
      <div class="row-actions">
        <button type="button" class="small" data-edit-item aria-label="Modifier : ${esc(i.title)}" title="Modifier">✎</button>
        <button type="button" class="small" data-back aria-label="Renvoyer dans la boîte : ${esc(i.title)}" title="Renvoyer dans la boîte">↩︎</button>
      </div>
    </li>`;
  }).join('');

  const empty = totalNext === 0
    ? `<div class="empty"><p>Aucune action suivante.</p><p>Clarifiez votre <a href="inbox.html">boîte de réception</a> pour en créer.</p></div>`
    : `<div class="empty"><p>Aucune action ne correspond à ces filtres.</p><button type="button" data-reset>Réinitialiser les filtres</button></div>`;

  document.getElementById('main').innerHTML = `
    <details class="card" id="filters-panel" ${filtersOpen || active ? 'open' : ''}><summary>Filtres${active ? ' (actifs)' : ''}</summary>${filterChips(filters, data.settings.contexts)}</details>
    <p class="muted small">${list.length} action${list.length > 1 ? 's' : ''}${list.length !== totalNext ? ` sur ${totalNext}` : ''}</p>
    ${list.length ? `<ul class="list">${rows}</ul>` : empty}`;
}

document.addEventListener('click', (e) => {
  if (handleFilterClick(e.target)) { filtersOpen = true; renderActions(); return; }
  if (e.target.closest('[data-reset]')) { setFilters({ context: '', maxMinutes: 0, energy: '' }); renderActions(); return; }
  const row = e.target.closest('li[data-id]');
  if (!row) return;
  try {
    if (e.target.closest('[data-complete]')) {
      runWithUndo(completeMessage, () => completeAction(row.dataset.id));
    } else if (e.target.closest('[data-back]')) {
      const item = getItems().find((i) => i.id === row.dataset.id);
      runWithUndo('Renvoyé dans la boîte', () => updateItem(row.dataset.id, sendBackToInbox(item)));
    }
  } catch (err) {
    showToast(err.message);
  }
});

document.addEventListener('toggle', (e) => { if (e.target.id === 'filters-panel') filtersOpen = e.target.open; }, true);
registerRender(renderActions);
