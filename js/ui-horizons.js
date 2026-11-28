// Horizons de focus : du plus proche (projets, actions) au plus haut (raison d'être).
function renderHorizons() {
  const today = todayISO();
  const data = loadData();
  const status = horizonsStatus(data.horizons, data.settings, today);
  const usage = (id) => data.projects.filter((p) => p.areaId === id || p.goalId === id).length;

  const sections = status.map((h) => {
    const entries = data.horizons.filter((e) => e.level === h.level);
    const state = h.empty ? '<span class="badge">À définir</span>' : h.due ? '<span class="badge warn">À relire</span>' : '<span class="status-ok">✓ à jour</span>';
    return `<section class="card" data-level="${h.level}" aria-labelledby="h-${h.level}">
      <div class="row between"><h2 id="h-${h.level}" style="margin:0">Horizon ${h.n} · ${esc(h.label)}</h2>${state}</div>
      <p class="muted small">${esc(h.hint)}</p>
      ${entries.length ? `<ul class="list">${entries.map((e) => `<li data-id="${esc(e.id)}"><div class="body"><div class="title">${esc(e.title)}</div>${e.notes ? `<div class="muted small">${esc(e.notes)}</div>` : ''}${usage(e.id) ? `<div class="muted small">📁 ${usage(e.id)} projet${usage(e.id) > 1 ? 's' : ''}</div>` : ''}</div><button type="button" class="small danger" data-remove aria-label="Supprimer : ${esc(e.title)}">✕</button></li>`).join('')}</ul>` : ''}
      <form data-add novalidate class="row" style="margin-top:6px">
        <label class="visually-hidden" for="add-${h.level}">Ajouter à : ${esc(h.label)}</label>
        <input id="add-${h.level}" name="title" type="text" maxlength="${MAX_TITLE}" placeholder="Ajouter…" autocomplete="off" style="flex:1;min-width:140px">
        <button type="submit" class="primary">Ajouter</button>
      </form>
      ${h.count ? `<div class="row between" style="margin-top:8px"><span class="muted small">${h.last ? `Relu le ${esc(formatDateFr(h.last, false))}` : 'Jamais relu'} · tous les ${h.everyDays >= 365 ? 'ans' : `${h.everyDays} jours`}</span><button type="button" class="small" data-reviewed>Relu aujourd’hui</button></div>` : ''}
    </section>`;
  }).join('');

  const active = data.projects.filter((p) => p.status === 'active').length;
  const next = data.items.filter((i) => i.status === 'next').length;
  document.getElementById('main').innerHTML = `
    ${sections}
    <section class="card"><h2 style="margin:0">Horizon 1 · Projets</h2><p class="muted small">${active} projet${active > 1 ? 's' : ''} actif${active > 1 ? 's' : ''}. <a href="projects.html">Voir les projets</a></p></section>
    <section class="card"><h2 style="margin:0">Terrain · Actions</h2><p class="muted small">${next} action${next > 1 ? 's' : ''} suivante${next > 1 ? 's' : ''}. <a href="actions.html">Voir les actions</a></p></section>
    <p class="muted small">Les horizons se relisent à des rythmes différents : plus on monte, moins souvent. Rattachez vos projets à un domaine ou un objectif depuis la page Projets.</p>`;
}

document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-add]');
  if (!form) return;
  e.preventDefault();
  const title = String(new FormData(form).get('title') || '').trim();
  if (!title) return;
  try {
    addHorizonEntry(form.closest('[data-level]').dataset.level, title);
    notifyChanged();
  } catch (err) {
    showToast(err.message);
  }
});

document.addEventListener('click', (e) => {
  const section = e.target.closest('[data-level]');
  if (!section) return;
  try {
    if (e.target.closest('[data-reviewed]')) {
      markHorizonReviewed(section.dataset.level);
      showToast('Horizon relu ✓');
      notifyChanged();
    } else if (e.target.closest('[data-remove]')) {
      const row = e.target.closest('li[data-id]');
      if (!confirm('Supprimer cette entrée ? Les projets rattachés seront détachés.')) return;
      removeHorizonEntry(row.dataset.id);
      notifyChanged();
    }
  } catch (err) {
    showToast(err.message);
  }
});

document.addEventListener('DOMContentLoaded', renderHorizons);
document.addEventListener('gtd:changed', renderHorizons);
