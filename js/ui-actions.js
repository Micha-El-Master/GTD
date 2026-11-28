// Actions suivantes : on filtre par contexte, temps disponible et énergie, jamais par priorité automatique.
const TIME_FILTERS = [5, 15, 30, 60];
let filters = loadFilters();
let filtersOpen = false; // le panneau reste ouvert tant qu'on y touche, même quand le dernier filtre est effacé

function loadFilters() {
  try {
    const f = JSON.parse(sessionStorage.getItem('gtd_filters') || '{}');
    return { context: typeof f.context === 'string' ? f.context : '', maxMinutes: Number(f.maxMinutes) || 0, energy: ENERGY_LEVELS.includes(f.energy) ? f.energy : '' };
  } catch (e) {
    return { context: '', maxMinutes: 0, energy: '' };
  }
}

function saveFilters() {
  try { sessionStorage.setItem('gtd_filters', JSON.stringify(filters)); } catch (e) { /* stockage de session indisponible */ }
}

function chipGroup(label, name, options, current) {
  return `<div role="group" aria-label="${label}"><div class="small muted">${label}</div><div class="chips">${options
    .map((o) => `<button type="button" class="chip" data-filter="${name}" data-value="${esc(o.value)}" aria-pressed="${String(current) === String(o.value)}">${esc(o.label)}</button>`)
    .join('')}</div></div>`;
}

function renderActions() {
  const today = todayISO();
  const data = loadData();
  const contexts = data.settings.contexts;
  const list = filterNextActions(data.items, data.projects, { context: filters.context, maxMinutes: filters.maxMinutes, energy: filters.energy });
  const projectName = (id) => (data.projects.find((p) => p.id === id) || {}).title;
  const totalNext = filterNextActions(data.items, data.projects).length;

  const filterUi = `
    ${chipGroup('Contexte', 'context', [{ value: '', label: 'Tous' }, ...contexts.map((c) => ({ value: c, label: c }))], filters.context)}
    ${chipGroup('Temps disponible', 'maxMinutes', [{ value: 0, label: 'Illimité' }, ...TIME_FILTERS.map((m) => ({ value: m, label: `≤ ${m} min` }))], filters.maxMinutes)}
    ${chipGroup('Mon énergie', 'energy', [{ value: '', label: 'Toute' }, ...ENERGY_LEVELS.map((e) => ({ value: e, label: ENERGY_LABELS[e].replace('Énergie ', '') }))], filters.energy)}`;

  const rows = list.map((i) => `
    <li class="${i.dueDate && i.dueDate < today ? 'overdue' : ''}" data-id="${esc(i.id)}">
      <button type="button" class="check" data-complete aria-label="Terminer : ${esc(i.title)}">○</button>
      <div class="body">
        <div class="title">${esc(i.title)}</div>
        <div class="muted small">${actionMeta(i, today)}${projectName(i.projectId) ? `${actionMeta(i, today) ? ' · ' : ''}📁 ${esc(projectName(i.projectId))}` : ''}</div>
      </div>
      <button type="button" class="small" data-back aria-label="Renvoyer dans la boîte : ${esc(i.title)}" title="Renvoyer dans la boîte">↩︎</button>
    </li>`).join('');

  const empty = totalNext === 0
    ? `<div class="empty"><p>Aucune action suivante.</p><p>Clarifiez votre <a href="inbox.html">boîte de réception</a> pour en créer.</p></div>`
    : `<div class="empty"><p>Aucune action ne correspond à ces filtres.</p><button type="button" data-reset>Réinitialiser les filtres</button></div>`;

  document.getElementById('main').innerHTML = `
    <details class="card" id="filters-panel" ${filtersOpen || filters.context || filters.maxMinutes || filters.energy ? 'open' : ''}><summary>Filtres${filters.context || filters.maxMinutes || filters.energy ? ' (actifs)' : ''}</summary>${filterUi}</details>
    <p class="muted small">${list.length} action${list.length > 1 ? 's' : ''}${list.length !== totalNext ? ` sur ${totalNext}` : ''}</p>
    ${list.length ? `<ul class="list">${rows}</ul>` : empty}`;
}

document.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-filter]');
  if (chip) {
    const { filter, value } = chip.dataset;
    filtersOpen = true;
    filters[filter] = filter === 'maxMinutes' ? Number(value) : value;
    saveFilters();
    renderActions();
    return;
  }
  if (e.target.closest('[data-reset]')) { filters = { context: '', maxMinutes: 0, energy: '' }; saveFilters(); renderActions(); return; }
  const row = e.target.closest('li[data-id]');
  if (!row) return;
  try {
    if (e.target.closest('[data-complete]')) {
      updateItem(row.dataset.id, { status: 'done', doneAt: todayISO() });
      showToast('Terminé ✓');
      notifyChanged();
    } else if (e.target.closest('[data-back]')) {
      const item = getItems().find((i) => i.id === row.dataset.id);
      updateItem(row.dataset.id, sendBackToInbox(item));
      showToast('Renvoyé dans la boîte');
      notifyChanged();
    }
  } catch (err) {
    showToast(err.message);
  }
});

document.addEventListener('toggle', (e) => { if (e.target.id === 'filters-panel') filtersOpen = e.target.open; }, true);
document.addEventListener('DOMContentLoaded', renderActions);
document.addEventListener('gtd:changed', renderActions);
