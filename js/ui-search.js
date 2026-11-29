// Page de recherche : résultats en direct, groupés, avec les mots trouvés en surbrillance.
const LIST_LINKS = {
  next: ['actions.html', 'Actions'],
  waiting: ['lists.html?tab=waiting', 'En attente'],
  inbox: ['inbox.html', 'Boîte'],
  someday: ['lists.html?tab=someday', 'Un jour / peut-être'],
  reference: ['lists.html?tab=reference', 'Référence'],
  done: ['lists.html?tab=done', 'Terminées'],
  project: ['projects.html', 'Projets'],
  horizon: ['horizons.html', 'Horizons'],
  template: ['templates.html', 'Modèles'],
};
const PROJECT_STATUS = { active: 'actif', someday: 'un jour / peut-être', done: 'terminé' };

function resultMeta(r) {
  if (r.kind === 'item') {
    return [r.context, r.waitingFor && `en attente de ${r.waitingFor}`, r.project && `📁 ${r.project}`].filter(Boolean);
  }
  if (r.kind === 'project') return [PROJECT_STATUS[r.status]];
  if (r.kind === 'horizon') return [r.level];
  return [];
}

function resultRow(r, terms) {
  const meta = resultMeta(r).map((m) => highlightHtml(m, terms)).join(' · ');
  const notes = r.notes ? `<div class="notes small">${highlightHtml(searchSnippet(r.notes, terms), terms)}</div>` : '';
  const opens = r.kind === 'item' || r.kind === 'project';
  const title = opens
    ? `<button type="button" class="result-title" ${r.kind === 'item' ? 'data-open-item' : 'data-open-project'}>${highlightHtml(r.title, terms)}</button>`
    : `<a class="result-title" href="${LIST_LINKS[r.group][0]}">${highlightHtml(r.title, terms)}</a>`;
  return `<li data-id="${esc(r.id)}" data-kind="${r.kind}" ${r.kind === 'project' ? `data-project="${esc(r.id)}"` : ''}><div class="body"><div class="title">${r.status === 'done' ? '✓ ' : ''}${title}</div>${meta ? `<div class="muted small">${meta}</div>` : ''}${notes}</div></li>`;
}

function renderResults() {
  const q = document.getElementById('q').value;
  const includeDone = document.getElementById('inc-done').checked;
  const out = document.getElementById('results');
  const trimmed = q.trim();
  if (trimmed.length < SEARCH_MIN_CHARS) {
    const d = loadData();
    const count = d.items.length + d.projects.length + d.horizons.length + d.templates.length;
    out.innerHTML = `<p class="muted">${trimmed ? `Tapez au moins ${SEARCH_MIN_CHARS} caractères.` : `Tapez un ou plusieurs mots : ${count} élément${count > 1 ? 's' : ''} dans l’appli.`}</p>`;
    return;
  }
  const { terms, results, total } = searchData({ ...loadData(), templates: getTemplates() }, q, { includeDone });
  if (!results.length) {
    out.innerHTML = `<div class="empty"><p>Aucun résultat pour « ${esc(trimmed)} ».</p>${includeDone ? '' : '<p class="small">Les terminées sont exclues.</p>'}</div>`;
    return;
  }
  const sections = SEARCH_GROUPS.map((g) => {
    const rows = results.filter((r) => r.group === g.id);
    if (!rows.length) return '';
    const [href] = LIST_LINKS[g.id];
    return `<section aria-label="${esc(g.label)}"><div class="row between"><h2>${esc(g.label)} (${rows.length})</h2><a class="small" href="${href}">Ouvrir →</a></div><ul class="list">${rows.map((r) => resultRow(r, terms)).join('')}</ul></section>`;
  }).join('');
  out.innerHTML = `<p class="muted small" role="status">${total} résultat${total > 1 ? 's' : ''}${total > results.length ? ` (les ${results.length} premiers sont affichés)` : ''}.</p>${sections}`;
}

let timer = null;
function onInput() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const q = document.getElementById('q').value.trim();
    history.replaceState(null, '', q ? `?q=${encodeURIComponent(q)}` : location.pathname);
    renderResults();
  }, 120);
}

document.addEventListener('DOMContentLoaded', () => {
  const input = document.getElementById('q');
  input.value = new URLSearchParams(location.search).get('q') || '';
  input.addEventListener('input', onInput);
  document.getElementById('inc-done').addEventListener('change', renderResults);
  document.querySelector('[data-search-form]').addEventListener('submit', (e) => { e.preventDefault(); renderResults(); });
  renderResults();
  input.focus();
});

document.addEventListener('click', (e) => {
  const row = e.target.closest('li[data-id]');
  if (!row) return;
  if (e.target.closest('[data-open-item]')) openEditItem(row.dataset.id);
  else if (e.target.closest('[data-open-project]')) openEditProject(row.dataset.id);
});

// Une modification (depuis la feuille d'édition) met les résultats à jour.
document.addEventListener('gtd:changed', renderResults);
