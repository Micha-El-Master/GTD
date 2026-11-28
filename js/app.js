// Éléments communs à toutes les pages : thème, barre du bas avec capture rapide, service worker.

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function resolveTheme(setting) {
  if (setting === 'dark' || setting === 'light') return setting;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', resolveTheme(getSettings().theme));
}

if (window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getSettings().theme === 'auto') applyTheme();
  });
}

const NAV_ITEMS = [
  { href: 'index.html', icon: '🏠', label: 'Accueil' },
  { href: 'inbox.html', icon: '📥', label: 'Boîte', badge: 'inbox' },
  { capture: true },
  { href: 'actions.html', icon: '✅', label: 'Actions' },
  { href: 'projects.html', icon: '📁', label: 'Projets' },
];

function inboxCount() {
  return getItems().filter((i) => i.status === 'inbox').length;
}

function renderBottomNav() {
  const nav = document.getElementById('bottom-nav');
  if (!nav) return;
  const count = inboxCount();
  nav.setAttribute('aria-label', 'Navigation principale');
  nav.innerHTML = `<div class="nav-inner">${NAV_ITEMS.map((i) => {
    if (i.capture) {
      return `<button type="button" class="nav-btn capture" data-capture-open aria-label="Capturer une idée"><span class="fab" aria-hidden="true">+</span><span class="lbl">Capture</span></button>`;
    }
    const badge = i.badge === 'inbox' && count > 0 ? `<span class="nav-count" aria-label="${count} à clarifier">${count > 99 ? '99+' : count}</span>` : '';
    return `<a href="${i.href}" data-nav-link><span class="nav-icon" aria-hidden="true">${i.icon}</span>${i.label}${badge}</a>`;
  }).join('')}</div>`;
  const page = location.pathname.split('/').pop() || 'index.html';
  nav.querySelectorAll('[data-nav-link]').forEach((link) => {
    const active = link.getAttribute('href') === page;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
  });
  const btn = nav.querySelector('[data-capture-open]');
  if (btn) btn.addEventListener('click', openCapture);
}

function showToast(message) {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

// Quelque chose a changé dans les données : les pages se redessinent, la pastille de la boîte se met à jour.
function notifyChanged() {
  renderBottomNav();
  document.dispatchEvent(new Event('gtd:changed'));
}

let captureReturnFocus = null;

// Capture rapide : on tape, Entrée valide, le champ se vide et reste actif pour enchaîner (vider sa tête).
function openCapture() {
  if (document.querySelector('.sheet-backdrop')) return;
  captureReturnFocus = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.innerHTML = `
    <form class="sheet" role="dialog" aria-modal="true" aria-labelledby="capture-title" novalidate>
      <h2 id="capture-title">Capturer</h2>
      <label for="capture-input" class="visually-hidden">Ce qui vous occupe l’esprit</label>
      <input id="capture-input" name="title" type="text" maxlength="${MAX_TITLE}" placeholder="Une idée, une tâche, un engagement…" autocomplete="off" enterkeyhint="send">
      <p class="muted small" id="capture-count" aria-live="polite"></p>
      <div class="row between">
        <button type="button" data-capture-close>Fermer</button>
        <button type="submit" class="primary">Capturer</button>
      </div>
    </form>`;
  document.body.appendChild(backdrop);
  const form = backdrop.querySelector('form');
  const input = backdrop.querySelector('#capture-input');
  const counter = backdrop.querySelector('#capture-count');
  let captured = 0;
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    if (captureReturnFocus && captureReturnFocus.focus) captureReturnFocus.focus();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') {
      const focusable = [...form.querySelectorAll('input, button')];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  backdrop.querySelector('[data-capture-close]').addEventListener('click', close);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const item = captureItem(input.value);
    if (!item) {
      counter.textContent = input.value.trim() ? 'Enregistrement impossible (stockage plein ou bloqué).' : 'Écrivez quelque chose à capturer.';
      input.focus();
      return;
    }
    captured++;
    input.value = '';
    counter.textContent = `${captured} capturé${captured > 1 ? 's' : ''} — vous pouvez continuer.`;
    input.focus();
    notifyChanged();
  });
  input.focus();
}

// Appelé par la page d'accueil et le raccourci d'application : index.html?capture=1 ouvre la capture.
function openCaptureFromUrl() {
  const params = new URLSearchParams(location.search);
  if (params.get('capture') === '1') {
    history.replaceState(null, '', location.pathname);
    openCapture();
  }
}

function isStandalone() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
}

// Demande au navigateur de ne pas effacer les données de l'appli en cas de manque de place ou d'inactivité.
async function ensurePersistentStorage() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return false;
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch (e) {
    return false;
  }
}

let installPromptEvent = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPromptEvent = e;
  document.dispatchEvent(new Event('install-available'));
});

async function promptInstall() {
  if (!installPromptEvent) return false;
  installPromptEvent.prompt();
  const { outcome } = await installPromptEvent.userChoice;
  installPromptEvent = null;
  return outcome === 'accepted';
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

function energyLabel(level) {
  return ENERGY_LABELS[level] || '';
}

// Libellé court d'une action : contexte, durée, énergie, échéance.
function actionMeta(item, today = todayISO()) {
  const parts = [];
  if (item.context) parts.push(esc(item.context));
  if (item.timeMin) parts.push(`${item.timeMin} min`);
  if (item.energy) parts.push(esc(energyLabel(item.energy)));
  if (item.dueDate) parts.push(item.dueDate < today ? `<span class="badge warn">échu le ${esc(formatDateFr(item.dueDate, false))}</span>` : `pour le ${esc(formatDateFr(item.dueDate, false))}`);
  return parts.join(' · ');
}

applyTheme();

document.addEventListener('DOMContentLoaded', () => {
  applyTheme();
  renderBottomNav();
  registerServiceWorker();
  openCaptureFromUrl();
  ensurePersistentStorage();
});
