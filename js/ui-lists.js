// Listes secondaires : en attente, un jour / peut-être, référence. Onglet choisi via ?tab=waiting|someday|reference.
const TABS = [
  { id: 'waiting', label: 'En attente' },
  { id: 'someday', label: 'Un jour / peut-être' },
  { id: 'reference', label: 'Référence' },
];
let tab = (() => {
  const t = new URLSearchParams(location.search).get('tab');
  return TABS.some((x) => x.id === t) ? t : 'waiting';
})();

function renderLists() {
  const today = todayISO();
  const items = getItems();
  const counts = Object.fromEntries(TABS.map((t) => [t.id, items.filter((i) => i.status === t.id).length]));
  const tabs = `<div class="chips" role="tablist" aria-label="Listes">${TABS.map((t) => `<button type="button" class="chip" role="tab" data-tab="${t.id}" aria-selected="${t.id === tab}" aria-pressed="${t.id === tab}">${t.label} (${counts[t.id]})</button>`).join('')}</div>`;
  const list = items.filter((i) => i.status === tab).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  let body = '';

  if (tab === 'waiting') {
    const stale = new Set(staleWaiting(items, today).map((i) => i.id));
    body = list.map((i) => {
      const days = i.waitingSince ? daysBetween(i.waitingSince, today) : 0;
      return `<li data-id="${esc(i.id)}" class="${stale.has(i.id) ? 'overdue' : ''}"><div class="body">
        <div class="title">${esc(i.title)}</div>
        <div class="muted small">⏳ ${esc(i.waitingFor || '?')} · depuis ${days} jour${days > 1 ? 's' : ''}${stale.has(i.id) ? ' <span class="badge warn">à relancer</span>' : ''}${i.dueDate ? ` · prévu le ${esc(formatDateFr(i.dueDate, false))}` : ''}</div>
        <div class="row" style="margin-top:6px"><button type="button" class="small primary" data-done>Reçu / fait</button><button type="button" class="small" data-nudge>Relancé</button><button type="button" class="small" data-tonext>C’est à moi</button><button type="button" class="small danger" data-delete>Supprimer</button></div>
      </div></li>`;
    }).join('');
  } else if (tab === 'someday') {
    const due = new Set(somedayDue(items, today).map((i) => i.id));
    body = list.map((i) => `<li data-id="${esc(i.id)}" class="${due.has(i.id) ? 'overdue' : ''}"><div class="body">
        <div class="title">${esc(i.title)}</div>
        <div class="muted small">${i.reviewAt ? `À réexaminer le ${esc(formatDateFr(i.reviewAt, false))}` : 'Sans date de réexamen'}${due.has(i.id) ? ' <span class="badge warn">à réexaminer</span>' : ''}</div>
        <div class="row" style="margin-top:6px"><button type="button" class="small primary" data-activate>Je m’y mets</button><button type="button" class="small" data-postpone>Reporter 30 jours</button><button type="button" class="small danger" data-delete>Supprimer</button></div>
      </div></li>`).join('');
  } else {
    body = list.map((i) => `<li data-id="${esc(i.id)}"><div class="body"><div class="title">${esc(i.title)}</div>
        <div class="row" style="margin-top:6px"><button type="button" class="small" data-tobox>Renvoyer dans la boîte</button><button type="button" class="small danger" data-delete>Supprimer</button></div></div></li>`).join('');
  }

  const emptyText = { waiting: 'Rien en attente.', someday: 'Rien dans « un jour / peut-être ».', reference: 'Aucune référence.' }[tab];
  document.getElementById('main').innerHTML = `${tabs}${list.length ? `<ul class="list">${body}</ul>` : `<div class="empty">${emptyText}</div>`}`;
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab]');
  if (t) { tab = t.dataset.tab; history.replaceState(null, '', `?tab=${tab}`); renderLists(); return; }
  const row = e.target.closest('li[data-id]');
  if (!row) return;
  const id = row.dataset.id;
  const today = todayISO();
  try {
    if (e.target.closest('[data-done]')) { updateItem(id, { status: 'done', doneAt: today }); showToast('Terminé ✓'); }
    else if (e.target.closest('[data-nudge]')) { updateItem(id, { waitingSince: today }); showToast('Relance notée'); }
    else if (e.target.closest('[data-tonext]')) { updateItem(id, { status: 'next', waitingFor: null, waitingSince: null }); showToast('Devenue une action suivante'); }
    else if (e.target.closest('[data-activate]')) { updateItem(id, { status: 'next', reviewAt: null }); showToast('Ajoutée aux actions suivantes'); }
    else if (e.target.closest('[data-postpone]')) { updateItem(id, { reviewAt: addDaysISO(today, SOMEDAY_REVIEW_DAYS) }); showToast('Reporté de 30 jours'); }
    else if (e.target.closest('[data-tobox]')) { updateItem(id, sendBackToInbox(getItems().find((i) => i.id === id))); showToast('Renvoyé dans la boîte'); }
    else if (e.target.closest('[data-delete]')) { if (!confirm('Supprimer cet élément ?')) return; removeItem(id); showToast('Supprimé'); }
    else return;
    notifyChanged();
  } catch (err) {
    showToast(err.message);
  }
});

document.addEventListener('DOMContentLoaded', renderLists);
document.addEventListener('gtd:changed', renderLists);
