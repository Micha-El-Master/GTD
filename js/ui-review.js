// Revue hebdomadaire : une liste guidée construite à partir des données.
// L'étape « Rassembler le vrac » est la seule à cocher soi-même ; on la garde le temps de la visite.
function manualChecked() {
  try { return sessionStorage.getItem('gtd_review_collect') === '1'; } catch (e) { return false; }
}

function renderReview() {
  if (isGuidedPage()) return; // l'assistant (ui-guided.js) prend la place de la liste de contrôle
  const today = todayISO();
  const data = loadData();
  const review = buildReview(data, today);
  const s = summarize(data, today);
  const collected = manualChecked();

  const steps = review.steps.map((step, idx) => {
    const ok = step.manual ? collected : step.ok;
    const control = step.manual
      ? `<label class="row" style="font-weight:400;margin:0"><input type="checkbox" data-collect style="width:24px;min-height:24px" ${collected ? 'checked' : ''}> C’est fait</label>`
      : ok
        ? '<span class="status-ok">✓ rien à traiter</span>'
        : `<a class="btn primary small" href="${step.href}">${step.count} à traiter →</a>`;
    return `<li class="${ok ? 'ok' : ''}"><div class="row between"><strong>${idx + 1}. ${esc(step.label)}</strong>${control}</div><p class="muted small" style="margin:4px 0 0">${esc(step.hint)}</p></li>`;
  }).join('');

  const pending = review.steps.filter((x) => (x.manual ? !collected : !x.ok)).length;
  const saved = loadGuided();
  const inProgress = saved && !saved.saved && saved.stage !== 'intro';
  const guidedCta = `<div class="card"><strong>Revue guidée</strong>
      <p class="muted small" style="margin:4px 0 8px">Un assistant vous fait passer chaque étape, une carte à la fois, avec les décisions à portée de main.</p>
      ${inProgress
        ? '<div class="row"><a class="btn primary" href="review.html?guided=1">▶ Reprendre la revue guidée</a><a class="btn" href="review.html?guided=1&fresh=1">Recommencer</a></div>'
        : '<a class="btn primary" href="review.html?guided=1&fresh=1">▶ Commencer la revue guidée</a>'}</div>`;
  document.getElementById('main').innerHTML = `
    ${guidedCta}
    <div class="card"><div class="row between"><span>${s.lastReview ? `Dernière revue : ${esc(formatDateFr(s.lastReview))}` : 'Aucune revue pour l’instant'}</span><span class="badge">${s.reviewStreak} semaine${s.reviewStreak > 1 ? 's' : ''} d’affilée</span></div>
      ${s.reviewDue ? '<p class="small" style="margin:6px 0 0"><strong>Elle est à faire.</strong></p>' : '<p class="small muted" style="margin:6px 0 0">À jour pour cette semaine.</p>'}</div>
    <ol class="steps">${steps}</ol>
    <button type="button" class="primary block" data-finish>${pending ? `Terminer la revue (${pending} étape${pending > 1 ? 's' : ''} restante${pending > 1 ? 's' : ''})` : 'Terminer la revue ✓'}</button>
    <p class="muted small">Terminer la revue enregistre la date du jour, même s’il reste des étapes : mieux vaut une revue imparfaite qu’aucune.</p>`;
}

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-finish]')) {
    try {
      recordReview();
      try { sessionStorage.removeItem('gtd_review_collect'); } catch (err) { /* ignoré */ }
      showToast('Revue enregistrée 🎉');
      notifyChanged();
    } catch (err) {
      showToast(err.message);
    }
  }
});
document.addEventListener('change', (e) => {
  if (e.target.matches('[data-collect]')) {
    try { sessionStorage.setItem('gtd_review_collect', e.target.checked ? '1' : '0'); } catch (err) { /* ignoré */ }
    renderReview();
  }
});

registerRender(renderReview);
