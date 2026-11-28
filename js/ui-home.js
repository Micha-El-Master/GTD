let nowFiltersOpen = false;

function renderNow(data, today) {
  const filters = getFilters();
  const active = filters.context || filters.maxMinutes || filters.energy;
  const all = filterNextActions(data.items, data.projects, filters);
  const top = all.slice(0, 3);
  const total = filterNextActions(data.items, data.projects).length;
  const projectName = (id) => (data.projects.find((p) => p.id === id) || {}).title;
  const rows = top.map((i) => {
    const meta = actionMeta(i, today);
    const project = projectName(i.projectId);
    return `<li class="${i.dueDate && i.dueDate < today ? 'overdue' : ''}" data-id="${esc(i.id)}">
      <button type="button" class="check" data-complete aria-label="Terminer : ${esc(i.title)}">○</button>
      <div class="body"><div class="title">${esc(i.title)}</div>
      <div class="muted small">${meta}${project ? `${meta ? ' · ' : ''}📁 ${esc(project)}` : ''}</div>${notesHtml(i)}</div></li>`;
  }).join('');
  const empty = total === 0
    ? '<p class="muted">Aucune action suivante. Clarifiez votre <a href="inbox.html">boîte de réception</a>.</p>'
    : '<p class="muted">Rien ne correspond à ces filtres : essayez plus large.</p>';
  return `<section class="card" aria-labelledby="now-title">
    <h2 id="now-title" style="margin-top:0">Maintenant</h2>
    <details id="now-filters" ${nowFiltersOpen || active ? 'open' : ''}><summary>Où suis-je, combien de temps, quelle énergie ?${active ? ' (actifs)' : ''}</summary>${filterChips(filters, data.settings.contexts)}</details>
    ${top.length ? `<ul class="list">${rows}</ul>` : empty}
    ${all.length > top.length ? `<p class="small"><a href="actions.html">Voir les ${all.length} actions</a></p>` : ''}
  </section>`;
}

function renderHome() {
  const today = todayISO();
  const data = loadData();
  const s = summarize(data, today);
  document.getElementById('today').textContent = formatDateFr(today);

  const alerts = [];
  if (s.inbox > 0) alerts.push(`<div class="card"><strong>${s.inbox} élément${s.inbox > 1 ? 's' : ''} à clarifier.</strong> <a href="inbox.html">Vider la boîte</a></div>`);
  if (s.reviewDue) alerts.push(`<div class="card warn"><strong>Revue hebdomadaire à faire</strong>${s.lastReview ? ` (dernière : ${esc(formatDateFr(s.lastReview, false))})` : ''}. <a href="review.html">Commencer</a></div>`);
  if (shouldRemindBackup()) alerts.push('<div class="card warn"><strong>Pensez à sauvegarder vos données.</strong> Elles ne sont que dans ce navigateur. <a href="settings.html#sauvegarde">Sauvegarder</a></div>');
  if (s.overdue > 0) alerts.push(`<div class="card warn"><strong>${s.overdue} échéance${s.overdue > 1 ? 's' : ''} dépassée${s.overdue > 1 ? 's' : ''}.</strong> <a href="actions.html">Voir les actions</a></div>`);
  document.getElementById('alerts').innerHTML = alerts.join('');
  document.getElementById('now').innerHTML = renderNow(data, today);

  const tile = (href, n, label, alert) => `<a class="tile${alert ? ' alert' : ''}" href="${href}"><div class="n">${n}</div><div class="l">${label}</div></a>`;
  document.getElementById('tiles').innerHTML = [
    tile('inbox.html', s.inbox, 'Boîte de réception', false),
    tile('actions.html', s.next, 'Actions suivantes', false),
    tile('projects.html', s.projectsActive, s.projectsStalled ? `Projets (${s.projectsStalled} bloqué${s.projectsStalled > 1 ? 's' : ''})` : 'Projets actifs', s.projectsStalled > 0),
    tile('lists.html?tab=waiting', s.waiting, s.waitingStale ? `En attente (${s.waitingStale} ancien${s.waitingStale > 1 ? 's' : ''})` : 'En attente', s.waitingStale > 0),
  ].join('');

  document.getElementById('more').innerHTML = [
    tile('lists.html?tab=someday', s.someday, 'Un jour / peut-être', false),
    tile('lists.html?tab=done', s.doneThisWeek, s.doneThisWeek > 1 ? 'terminées cette semaine' : 'terminée cette semaine', false),
    tile('horizons.html', HORIZONS.reduce((n, h) => n + data.horizons.filter((e) => e.level === h.level).length, 0), s.horizonsDue ? `Horizons (${s.horizonsDue} à relire)` : 'Horizons de focus', s.horizonsDue > 0),
    tile('review.html', s.reviewStreak, s.reviewStreak > 1 ? 'semaines de revue d’affilée' : 'semaine de revue', s.reviewDue),
    `<a class="tile" href="settings.html"><div class="n" aria-hidden="true">⚙️</div><div class="l">Réglages et sauvegarde</div></a>`,
  ].join('');
}

document.addEventListener('click', (e) => {
  if (handleFilterClick(e.target)) { nowFiltersOpen = true; renderHome(); return; }
  const row = e.target.closest('#now li[data-id]');
  if (row && e.target.closest('[data-complete]')) {
    try {
      runWithUndo(completeMessage, () => completeAction(row.dataset.id));
    } catch (err) {
      showToast(err.message);
    }
  }
});
document.addEventListener('toggle', (e) => { if (e.target.id === 'now-filters') nowFiltersOpen = e.target.open; }, true);
registerRender(renderHome);
