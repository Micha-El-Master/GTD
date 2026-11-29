// Actions suivantes : on filtre par contexte, temps disponible et énergie, jamais par priorité automatique.
let deferredOpen = false;
let filtersOpen = false; // le panneau reste ouvert tant qu'on y touche, même quand le dernier filtre est effacé

function renderActions() {
  const today = todayISO();
  const data = loadData();
  const filters = getFilters();
  const list = filterNextActions(data.items, data.projects, filters);
  const projectName = (id) => (data.projects.find((p) => p.id === id) || {}).title;
  const totalNext = filterNextActions(data.items, data.projects).length;
  const active = filters.context || filters.maxMinutes || filters.energy;
  const deferred = deferredActions(data.items, data.projects, today);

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

  const deferredRows = deferred.map((i) => {
    const project = projectName(i.projectId);
    return `<li data-id="${esc(i.id)}"><div class="body"><div class="title">${esc(i.title)}</div>
      <div class="muted small">dès le ${esc(formatDateFr(i.startDate))}${project ? ` · 📁 ${esc(project)}` : ''}</div>${notesHtml(i)}
      <div class="row" style="margin-top:6px"><button type="button" class="small" data-undefer>Disponible maintenant</button><button type="button" class="small" data-edit-item aria-label="Modifier : ${esc(i.title)}">Modifier</button></div></div></li>`;
  }).join('');
  const empty = totalNext === 0 && deferred.length
    ? `<div class="empty"><p>Aucune action disponible maintenant.</p><p>${deferred.length} action${deferred.length > 1 ? 's' : ''} à venir ci-dessous.</p></div>`
    : totalNext === 0
    ? `<div class="empty"><p>Aucune action suivante.</p><p>Clarifiez votre <a href="inbox.html">boîte de réception</a> pour en créer.</p></div>`
    : `<div class="empty"><p>Aucune action ne correspond à ces filtres.</p><button type="button" data-reset>Réinitialiser les filtres</button></div>`;

  document.getElementById('main').innerHTML = `
    <details class="card" id="filters-panel" ${filtersOpen || active ? 'open' : ''}><summary>Filtres${active ? ' (actifs)' : ''}</summary>${filterChips(filters, data.settings.contexts)}</details>
    <p class="muted small">${list.length} action${list.length > 1 ? 's' : ''}${list.length !== totalNext ? ` sur ${totalNext}` : ''}</p>
    ${list.length ? `<ul class="list">${rows}</ul>` : empty}
    ${deferred.length ? `<details class="card" id="deferred-panel" ${deferredOpen ? 'open' : ''}><summary>À venir (${deferred.length})</summary><p class="muted small">Ces actions sont cachées jusqu’à leur date de début.</p><ul class="list">${deferredRows}</ul></details>` : ''}`;
}

document.addEventListener('click', (e) => {
  if (handleFilterClick(e.target)) { filtersOpen = true; renderActions(); return; }
  if (e.target.closest('[data-reset]')) { setFilters({ context: '', maxMinutes: 0, energy: '' }); renderActions(); return; }
  const row = e.target.closest('li[data-id]');
  if (!row) return;
  try {
    if (e.target.closest('[data-complete]')) {
      completeFlow(row.dataset.id);
    } else if (e.target.closest('[data-undefer]')) {
      runWithUndo('Disponible maintenant', () => updateItem(row.dataset.id, { startDate: null }));
    } else if (e.target.closest('[data-back]')) {
      const item = getItems().find((i) => i.id === row.dataset.id);
      runWithUndo('Renvoyé dans la boîte', () => updateItem(row.dataset.id, sendBackToInbox(item)));
    }
  } catch (err) {
    showToast(err.message);
  }
});

document.addEventListener('toggle', (e) => {
  if (e.target.id === 'filters-panel') filtersOpen = e.target.open;
  if (e.target.id === 'deferred-panel') deferredOpen = e.target.open;
}, true);
registerRender(renderActions);
