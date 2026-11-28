// Listes secondaires : en attente, un jour / peut-être, référence, terminées. Onglet choisi via ?tab=waiting|someday|reference|done.
const TABS = [
  { id: 'waiting', label: 'En attente' },
  { id: 'someday', label: 'Un jour / peut-être' },
  { id: 'reference', label: 'Référence' },
  { id: 'done', label: 'Terminées' },
];
const DONE_SHOWN = 200;
let tab = (() => {
  const t = new URLSearchParams(location.search).get('tab');
  return TABS.some((x) => x.id === t) ? t : 'waiting';
})();

const editBtn = (title) => `<button type="button" class="small" data-edit-item aria-label="Modifier : ${esc(title)}">Modifier</button>`;

function renderDone(items, today) {
  const stats = doneStats(items, today);
  const groups = groupDoneByDate(items);
  const stale = staleDone(items, today).length;
  let shown = 0;
  const body = groups.map((g) => {
    if (shown >= DONE_SHOWN) return '';
    const rows = g.items.slice(0, DONE_SHOWN - shown);
    shown += rows.length;
    return `<h2 style="font-size:1rem">${g.date ? esc(formatDateFr(g.date)) : 'Date inconnue'}</h2><ul class="list">${rows.map((i) => `<li data-id="${esc(i.id)}"><div class="body"><div class="title">✓ ${esc(i.title)}</div>${notesHtml(i)}
      <div class="row" style="margin-top:6px"><button type="button" class="small" data-reopen>Rouvrir</button><button type="button" class="small danger" data-delete>Supprimer</button></div></div></li>`).join('')}</ul>`;
  }).join('');
  return `<div class="grid" style="margin-bottom:8px">
      <div class="tile"><div class="n">${stats.thisWeek}</div><div class="l">cette semaine</div></div>
      <div class="tile"><div class="n">${stats.lastWeek}</div><div class="l">semaine dernière</div></div></div>
    ${groups.length ? body : '<div class="empty">Rien de terminé pour l’instant.</div>'}
    ${groups.length ? `<p class="muted small">${stats.total} terminée${stats.total > 1 ? 's' : ''} au total${stats.total > DONE_SHOWN ? ` (les ${DONE_SHOWN} plus récentes sont affichées)` : ''}.</p>` : ''}
    ${stale ? `<button type="button" class="block" data-purge>Supprimer les ${stale} terminée${stale > 1 ? 's' : ''} de plus de 90 jours</button>` : ''}`;
}

function renderLists() {
  const today = todayISO();
  const items = getItems();
  const counts = Object.fromEntries(TABS.map((t) => [t.id, items.filter((i) => i.status === t.id).length]));
  const tabs = `<div class="chips" role="tablist" aria-label="Listes">${TABS.map((t) => `<button type="button" class="chip" role="tab" data-tab="${t.id}" aria-selected="${t.id === tab}" aria-pressed="${t.id === tab}">${t.label} (${counts[t.id]})</button>`).join('')}</div>`;
  const list = items.filter((i) => i.status === tab).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  let body = '';

  if (tab === 'done') {
    document.getElementById('main').innerHTML = tabs + renderDone(items, today);
    return;
  }
  if (tab === 'waiting') {
    const stale = new Set(staleWaiting(items, today).map((i) => i.id));
    body = list.map((i) => {
      const days = i.waitingSince ? daysBetween(i.waitingSince, today) : 0;
      return `<li data-id="${esc(i.id)}" class="${stale.has(i.id) ? 'overdue' : ''}"><div class="body">
        <div class="title">${esc(i.title)}</div>
        <div class="muted small">⏳ ${esc(i.waitingFor || '?')} · depuis ${days} jour${days > 1 ? 's' : ''}${stale.has(i.id) ? ' <span class="badge warn">à relancer</span>' : ''}${i.dueDate ? ` · prévu le ${esc(formatDateFr(i.dueDate, false))}` : ''}</div>
        ${notesHtml(i)}
        <div class="row" style="margin-top:6px"><button type="button" class="small primary" data-done>Reçu / fait</button><button type="button" class="small" data-nudge>Relancé</button><button type="button" class="small" data-tonext>C’est à moi</button>${editBtn(i.title)}<button type="button" class="small danger" data-delete>Supprimer</button></div>
      </div></li>`;
    }).join('');
  } else if (tab === 'someday') {
    const due = new Set(somedayDue(items, today).map((i) => i.id));
    body = list.map((i) => `<li data-id="${esc(i.id)}" class="${due.has(i.id) ? 'overdue' : ''}"><div class="body">
        <div class="title">${esc(i.title)}</div>
        <div class="muted small">${i.reviewAt ? `À réexaminer le ${esc(formatDateFr(i.reviewAt, false))}` : 'Sans date de réexamen'}${due.has(i.id) ? ' <span class="badge warn">à réexaminer</span>' : ''}</div>
        ${notesHtml(i)}
        <div class="row" style="margin-top:6px"><button type="button" class="small primary" data-activate>Je m’y mets</button><button type="button" class="small" data-postpone>Reporter 30 jours</button>${editBtn(i.title)}<button type="button" class="small danger" data-delete>Supprimer</button></div>
      </div></li>`).join('');
  } else {
    body = list.map((i) => `<li data-id="${esc(i.id)}"><div class="body"><div class="title">${esc(i.title)}</div>${notesHtml(i)}
        <div class="row" style="margin-top:6px">${editBtn(i.title)}<button type="button" class="small" data-tobox>Renvoyer dans la boîte</button><button type="button" class="small danger" data-delete>Supprimer</button></div></div></li>`).join('');
  }

  const emptyText = { waiting: 'Rien en attente.', someday: 'Rien dans « un jour / peut-être ».', reference: 'Aucune référence.' }[tab];
  document.getElementById('main').innerHTML = `${tabs}${list.length ? `<ul class="list">${body}</ul>` : `<div class="empty">${emptyText}</div>`}`;
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab]');
  if (t) { tab = t.dataset.tab; history.replaceState(null, '', `?tab=${tab}`); renderLists(); return; }
  try {
    if (e.target.closest('[data-purge]')) {
      if (!confirm('Supprimer définitivement les éléments terminés depuis plus de 90 jours ?')) return;
      runWithUndo('Anciennes terminées supprimées', () => purgeDone(90));
      return;
    }
    const row = e.target.closest('li[data-id]');
    if (!row || e.target.closest('[data-edit-item]')) return;
    const id = row.dataset.id;
    const today = todayISO();
    if (e.target.closest('[data-done]')) runWithUndo('Terminé ✓', () => updateItem(id, { status: 'done', doneAt: today }));
    else if (e.target.closest('[data-nudge]')) runWithUndo('Relance notée', () => updateItem(id, { waitingSince: today }));
    else if (e.target.closest('[data-tonext]')) runWithUndo('Devenue une action suivante', () => updateItem(id, { status: 'next', waitingFor: null, waitingSince: null }));
    else if (e.target.closest('[data-activate]')) runWithUndo('Ajoutée aux actions suivantes', () => updateItem(id, { status: 'next', reviewAt: null }));
    else if (e.target.closest('[data-postpone]')) runWithUndo('Reporté de 30 jours', () => updateItem(id, { reviewAt: addDaysISO(today, SOMEDAY_REVIEW_DAYS) }));
    else if (e.target.closest('[data-tobox]')) runWithUndo('Renvoyé dans la boîte', () => updateItem(id, sendBackToInbox(getItems().find((i) => i.id === id))));
    else if (e.target.closest('[data-reopen]')) runWithUndo('Remise dans les actions suivantes', () => reopenItem(id));
    else if (e.target.closest('[data-delete]')) { if (!confirm('Supprimer cet élément ?')) return; runWithUndo('Supprimé', () => removeItem(id)); }
  } catch (err) {
    showToast(err.message);
  }
});

registerRender(renderLists);
