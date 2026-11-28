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

  const tile = (href, n, label, alert) => `<a class="tile${alert ? ' alert' : ''}" href="${href}"><div class="n">${n}</div><div class="l">${label}</div></a>`;
  document.getElementById('tiles').innerHTML = [
    tile('inbox.html', s.inbox, 'Boîte de réception', false),
    tile('actions.html', s.next, 'Actions suivantes', false),
    tile('projects.html', s.projectsActive, s.projectsStalled ? `Projets (${s.projectsStalled} bloqué${s.projectsStalled > 1 ? 's' : ''})` : 'Projets actifs', s.projectsStalled > 0),
    tile('lists.html?tab=waiting', s.waiting, s.waitingStale ? `En attente (${s.waitingStale} ancien${s.waitingStale > 1 ? 's' : ''})` : 'En attente', s.waitingStale > 0),
  ].join('');

  document.getElementById('more').innerHTML = [
    tile('lists.html?tab=someday', s.someday, 'Un jour / peut-être', false),
    tile('horizons.html', HORIZONS.reduce((n, h) => n + data.horizons.filter((e) => e.level === h.level).length, 0), s.horizonsDue ? `Horizons (${s.horizonsDue} à relire)` : 'Horizons de focus', s.horizonsDue > 0),
    tile('review.html', s.reviewStreak, s.reviewStreak > 1 ? 'semaines de revue d’affilée' : 'semaine de revue', s.reviewDue),
    `<a class="tile" href="settings.html"><div class="n" aria-hidden="true">⚙️</div><div class="l">Réglages et sauvegarde</div></a>`,
  ].join('');
}

document.addEventListener('DOMContentLoaded', renderHome);
document.addEventListener('gtd:changed', renderHome);
