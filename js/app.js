// Éléments communs à toutes les pages : thème, barre du bas avec capture rapide, feuilles modales, annulation, service worker.

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Échappe le texte puis rend les adresses http(s) cliquables. Rien d'autre n'est interprété.
function linkify(text) {
  return esc(text).replace(/https?:\/\/(?:[^\s<&"']|&amp;)+/g, (url) => {
    const clean = url.replace(/(?:[.,;:!?)\]]|&amp;)+$/, '');
    const rest = url.slice(clean.length);
    return `<a href="${clean}" target="_blank" rel="noopener noreferrer">${clean}</a>${rest}`;
  });
}

// Texte échappé avec les mots trouvés entourés de <mark> (accents et casse ignorés).
function highlightHtml(text, terms) {
  const source = String(text ?? '');
  const ranges = findMatchRanges(source, terms || []);
  let out = '';
  let at = 0;
  for (const [a, b] of ranges) {
    out += esc(source.slice(at, a)) + '<mark>' + esc(source.slice(a, b)) + '</mark>';
    at = b;
  }
  return out + esc(source.slice(at));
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

// --- Barre du bas --------------------------------------------------------------------------------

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

// --- Notification en bas d'écran, avec « Annuler » facultatif -------------------------------------

function clearToast() {
  const old = document.querySelector('.toast');
  if (old) old.remove();
}

function showToast(message, { undo = null } = {}) {
  clearToast();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = message;
  el.appendChild(text);
  let timer = null;
  if (undo) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-undo';
    btn.textContent = 'Annuler';
    btn.addEventListener('click', () => {
      clearTimeout(timer);
      el.remove();
      undo();
    });
    el.appendChild(btn);
  }
  document.body.appendChild(el);
  timer = setTimeout(() => el.remove(), undo ? 6500 : 2200);
}

// --- Redessin des pages ------------------------------------------------------------------------

// Quelque chose a changé dans les données : les pages se redessinent, la pastille de la boîte se met à jour.
// `background: true` = changement venu d'ailleurs que de la page (capture) : on ne redessine pas un formulaire en cours de saisie.
function notifyChanged({ background = false } = {}) {
  renderBottomNav();
  document.dispatchEvent(new CustomEvent('gtd:changed', { detail: { background } }));
}

function isMainDirty() {
  const main = document.querySelector('main');
  if (!main) return false;
  return [...main.querySelectorAll('input, textarea, select')].some((el) => {
    if (el.type === 'file' || el.type === 'button' || el.type === 'submit') return false;
    if (el.tagName === 'SELECT') return [...el.options].some((o) => o.selected !== o.defaultSelected);
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked !== el.defaultChecked;
    return el.value !== el.defaultValue;
  });
}

function registerRender(render) {
  document.addEventListener('DOMContentLoaded', render);
  document.addEventListener('gtd:changed', (e) => {
    if (e.detail && e.detail.background && isMainDirty()) return;
    render();
  });
}

// --- Annulation ----------------------------------------------------------------------------------

function snapshotData() {
  const snap = {};
  [STORAGE_KEYS.ITEMS, STORAGE_KEYS.PROJECTS].forEach((key) => {
    try { snap[key] = localStorage.getItem(key); } catch (e) { snap[key] = null; }
  });
  return snap;
}

function restoreData(snap) {
  Object.entries(snap).forEach(([key, value]) => {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch (e) { /* stockage indisponible : rien à restaurer */ }
  });
}

// Exécute une modification, prévient la page, et propose « Annuler » quelques secondes.
// `onUndo` (facultatif) prévient l'appelant quand l'utilisateur annule (ex. pour corriger un compteur).
function runWithUndo(message, fn, onUndo) {
  const before = snapshotData();
  const result = fn();
  notifyChanged();
  showToast(typeof message === 'function' ? message(result) : message, {
    undo: () => {
      restoreData(before);
      notifyChanged();
      if (onUndo) onUndo();
      showToast('Annulé');
    },
  });
  return result;
}

// --- Feuille modale générique ------------------------------------------------------------------

// onSubmit(valeurs, { close, setMessage }) : lever une Error affiche son message dans la feuille ; retourner 'keep' la garde ouverte.
function openSheet({ title, html, submitLabel = 'Enregistrer', cancelLabel = 'Annuler', hideCancel = false, extra = '', onSubmit, onClose }) {
  clearToast(); // une notification ne doit pas recouvrir la feuille
  const previous = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.innerHTML = `
    <form class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" novalidate>
      <h2 id="sheet-title">${esc(title)}</h2>
      ${html}
      <p class="small sheet-msg" id="sheet-msg" role="alert"></p>
      <div class="row between sheet-actions">
        ${hideCancel ? '<span></span>' : `<button type="button" data-sheet-cancel>${esc(cancelLabel)}</button>`}
        ${extra}
        <button type="submit" class="primary">${esc(submitLabel)}</button>
      </div>
    </form>`;
  document.body.appendChild(backdrop);
  const form = backdrop.querySelector('form');
  const msg = backdrop.querySelector('#sheet-msg');
  const setMessage = (text) => { msg.textContent = text; };
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    if (onClose) onClose();
    if (previous && previous.focus && document.contains(previous)) previous.focus();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') {
      const focusable = [...form.querySelectorAll('input, select, textarea, button')].filter((el) => !el.disabled);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const cancelBtn = form.querySelector('[data-sheet-cancel]');
  if (cancelBtn) cancelBtn.addEventListener('click', close);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    setMessage('');
    try {
      const result = await onSubmit(Object.fromEntries(new FormData(form).entries()), { close, setMessage, form });
      if (result !== 'keep') close();
    } catch (err) {
      setMessage(err.message);
    }
  });
  const first = form.querySelector('[data-autofocus]') || form.querySelector('input, select, textarea');
  if (first) first.focus();
  return { close, form, setMessage };
}

// --- Dictée vocale -------------------------------------------------------------------------------------
// Utilise la reconnaissance vocale du navigateur. Sur la plupart des navigateurs (Chrome, Edge, Safari), l'audio est envoyé à un
// service en ligne pour être transcrit : on ne la lance donc qu'après un consentement explicite, que l'on peut retirer dans les Réglages.

function speechApi() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function voiceErrorMessage(code) {
  return {
    'not-allowed': 'Micro refusé : autorisez-le pour ce site dans les réglages du navigateur.',
    'service-not-allowed': 'Micro refusé : autorisez-le pour ce site dans les réglages du navigateur.',
    'no-speech': 'Rien entendu. Réessayez.',
    'audio-capture': 'Aucun micro détecté.',
    network: 'La dictée a besoin d’une connexion internet.',
    'language-not-supported': 'Le français n’est pas pris en charge par ce navigateur.',
  }[code] || 'Dictée impossible pour l’instant.';
}

const VOICE_NOTICE = 'La dictée utilise le service de reconnaissance vocale de votre navigateur. Sur la plupart des navigateurs, <strong>votre voix est envoyée à un serveur en ligne</strong> (par exemple celui de Google pour Chrome) pour être transcrite. L’appli n’enregistre ni ne conserve l’audio. Vous pouvez retirer ce choix dans les Réglages.';

// Capture rapide : on tape ou on dicte, Entrée valide, le champ se vide et reste actif pour enchaîner (vider sa tête).
// Une liste collée (une idée par ligne) crée un élément par ligne ; Maj+Entrée ajoute une ligne.
function openCapture() {
  if (document.querySelector('.sheet-backdrop')) return;
  let captured = 0;
  let recognition = null;
  const voice = !!speechApi();
  const stopListening = () => {
    if (!recognition) return;
    try { recognition.abort ? recognition.abort() : recognition.stop(); } catch (e) { /* déjà arrêtée */ }
    recognition = null;
  };
  const sheet = openSheet({
    title: 'Capturer',
    html: `<label for="capture-input" class="visually-hidden">Ce qui vous occupe l’esprit</label>
      <div class="row capture-row">
        <textarea id="capture-input" name="title" rows="1" maxlength="${MAX_TITLE * MAX_CAPTURE_LINES}" placeholder="Une idée, une tâche, un engagement… (une liste collée crée un élément par ligne)" autocomplete="off" enterkeyhint="send" data-autofocus></textarea>
        ${voice ? '<button type="button" class="mic" data-mic aria-label="Dicter" aria-pressed="false">🎤</button>' : ''}
      </div>
      <p class="muted small" id="capture-hint" aria-live="polite"></p>
      <div class="card warn" id="voice-consent" role="group" aria-label="Dictée vocale" hidden>
        <p class="small" style="margin-top:0">${VOICE_NOTICE}</p>
        <div class="row"><button type="button" class="primary small" data-voice-yes>Activer la dictée</button><button type="button" class="small" data-voice-no>Non merci</button></div>
      </div>`,
    submitLabel: 'Capturer',
    cancelLabel: 'Fermer',
    onClose: stopListening,
    onSubmit: (values, { form, setMessage }) => {
      const input = form.querySelector('#capture-input');
      const lines = splitCaptureLines(values.title);
      if (!lines.length) {
        setMessage('Écrivez quelque chose à capturer.');
        input.focus();
        return 'keep';
      }
      if (lines.length > MAX_CAPTURE_LINES) {
        setMessage(`Trop de lignes (${lines.length}) : ${MAX_CAPTURE_LINES} au maximum à la fois.`);
        input.focus();
        return 'keep';
      }
      const created = captureItems(lines);
      if (!created) {
        setMessage('Enregistrement impossible (stockage plein ou bloqué).');
        input.focus();
        return 'keep';
      }
      captured += created.length;
      clearToast(); // un « Annuler » en cours restaurerait l'état d'avant et ferait disparaître ces captures
      input.value = '';
      grow();
      updateHint();
      setMessage(`${captured} capturé${captured > 1 ? 's' : ''} — vous pouvez continuer.`);
      input.focus();
      notifyChanged({ background: true });
      return 'keep';
    },
  });
  const form = sheet.form;
  const input = form.querySelector('#capture-input');
  const hint = form.querySelector('#capture-hint');

  function grow() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  }
  function updateHint() {
    const n = splitCaptureLines(input.value).length;
    hint.textContent = n > 1 ? `${n} éléments seront créés.` : '';
  }
  input.addEventListener('input', () => { grow(); updateHint(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  if (!voice) return;
  const mic = form.querySelector('[data-mic]');
  const consent = form.querySelector('#voice-consent');
  const startListening = () => {
    const Recognition = speechApi();
    const rec = new Recognition();
    let failed = false;
    rec.lang = 'fr-FR';
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    rec.onstart = () => { mic.setAttribute('aria-pressed', 'true'); mic.classList.add('listening'); sheet.setMessage('Je vous écoute…'); };
    rec.onresult = (e) => {
      const text = Array.from(e.results || []).filter((r) => r.isFinal === undefined || r.isFinal).map((r) => (r[0] ? r[0].transcript : '')).join(' ');
      input.value = appendTranscript(input.value, text);
      grow();
      updateHint();
    };
    rec.onerror = (e) => {
      failed = true;
      if (e.error !== 'aborted') sheet.setMessage(voiceErrorMessage(e.error));
    };
    rec.onend = () => {
      if (recognition === rec) recognition = null;
      mic.setAttribute('aria-pressed', 'false');
      mic.classList.remove('listening');
      if (!failed) sheet.setMessage('');
      input.focus();
    };
    recognition = rec;
    try {
      rec.start();
    } catch (err) {
      recognition = null;
      sheet.setMessage(voiceErrorMessage('')); // déjà en cours ou refusé
    }
  };
  mic.addEventListener('click', () => {
    if (recognition) { recognition.stop(); return; }
    if (!getSettings().voiceConsent) { consent.hidden = false; consent.querySelector('[data-voice-yes]').focus(); return; }
    startListening();
  });
  consent.querySelector('[data-voice-yes]').addEventListener('click', () => {
    saveSettings({ ...getSettings(), voiceConsent: true });
    consent.hidden = true;
    startListening();
  });
  consent.querySelector('[data-voice-no]').addEventListener('click', () => {
    consent.hidden = true;
    input.focus();
  });
}

// Adresses spéciales : index.html?capture=1 (raccourci d'application) et partage depuis une autre application
// (index.html?title=…&text=…&url=…, déclaré dans manifest.json). Un partage arrive directement dans la boîte.
function handleUrlActions() {
  const params = new URLSearchParams(location.search);
  if (params.get('capture') === '1') {
    history.replaceState(null, '', location.pathname);
    openCapture();
    return;
  }
  const title = (params.get('title') || '').trim();
  const text = (params.get('text') || '').trim();
  const url = (params.get('url') || '').trim();
  if (!title && !text && !url) return;
  history.replaceState(null, '', location.pathname);
  const head = (title || text || url).split('\n')[0];
  const notes = [text && text !== head ? text : '', url && url !== head ? url : ''].filter(Boolean).join('\n');
  if (captureItem(head, notes)) {
    showToast('Ajouté à la boîte de réception');
    notifyChanged();
  } else {
    showToast('Partage impossible : stockage plein ou bloqué');
  }
}

// --- Installation, stockage persistant, service worker -------------------------------------------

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

// Numéro de version affiché dans les Réglages. À garder identique au suffixe de CACHE_NAME dans sw.js (un test le vérifie).
const APP_VERSION = '7';

let swRegistration = null;
let lastUpdateCheck = Date.now();
const UPDATE_CHECK_MIN_MS = 5 * 60 * 1000;

// Une application installée n'est presque jamais « rechargée » : on demande au navigateur de chercher une nouvelle version
// quand on revient dans l'appli, au plus toutes les 5 minutes (force = sans attendre).
function checkForUpdate(force = false) {
  if (!swRegistration) return Promise.resolve(false);
  const now = Date.now();
  if (!force && now - lastUpdateCheck < UPDATE_CHECK_MIN_MS) return Promise.resolve(false);
  lastUpdateCheck = now;
  return swRegistration.update().then(() => true, () => false);
}

// Bannière « nouvelle version » : on ne recharge jamais la page de force (on perdrait une saisie en cours).
function showUpdateBanner() {
  if (document.getElementById('update-banner')) return;
  const bar = document.createElement('div');
  bar.id = 'update-banner';
  bar.setAttribute('role', 'status');
  bar.innerHTML = '<span>Une nouvelle version est disponible.</span><span class="row-actions"><button type="button" class="small primary" data-update-reload>Recharger</button><button type="button" class="small" data-update-later>Plus tard</button></span>';
  document.body.appendChild(bar);
  bar.querySelector('[data-update-reload]').addEventListener('click', () => location.reload());
  bar.querySelector('[data-update-later]').addEventListener('click', () => bar.remove());
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker) return;
  // Au tout premier lancement, le service worker prend le contrôle sans qu'il y ait de « nouvelle version » à signaler.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) showUpdateBanner();
  });
  navigator.serviceWorker.register('sw.js').then((reg) => { swRegistration = reg; }, () => {});
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });
  setInterval(() => checkForUpdate(), 60 * 60 * 1000);
}

function appUrl() {
  return location.origin + location.pathname.replace(/[^/]*$/, '');
}

// --- Aides d'affichage -------------------------------------------------------------------------

function energyLabel(level) {
  return ENERGY_LABELS[level] || '';
}

// Libellé court d'une action : contexte, durée, énergie, répétition, échéance.
function actionMeta(item, today = todayISO()) {
  const parts = [];
  if (item.context) parts.push(esc(item.context));
  if (item.timeMin) parts.push(`${item.timeMin} min`);
  if (item.energy) parts.push(esc(energyLabel(item.energy)));
  if (item.status === 'next' && item.startDate && item.startDate > today) parts.push(`dès le ${esc(formatDateFr(item.startDate, false))}`);
  if (item.repeat) parts.push(`🔁 ${esc(repeatLabel(item.repeat))}`);
  if (item.dueDate) parts.push(item.dueDate < today ? `<span class="badge warn">échu le ${esc(formatDateFr(item.dueDate, false))}</span>` : `pour le ${esc(formatDateFr(item.dueDate, false))}`);
  const left = daysLeftLabel(item, today);
  if (left) parts.push(`⏱ ${esc(left)}`);
  return parts.join(' · ');
}

function notesHtml(item) {
  return item.notes ? `<div class="notes small">${linkify(item.notes)}</div>` : '';
}

// Message après avoir terminé une action : étape suivante d'un cycle (avec son délai) ou prochaine occurrence d'une action répétée.
function completeMessage(res) {
  if (res && res.flow) {
    if (res.finished) return 'Projet terminé 🎉';
    const n = res.next;
    const when = n.dueDate ? ` (avant le ${formatDateFr(n.dueDate, false)})` : '';
    return `Terminé ✓ — ${n.status === 'waiting' ? 'j’attends' : 'étape suivante'} : ${n.title}${when}`;
  }
  if (res && res.next) return `Terminé ✓ — prochaine le ${formatDateFr(res.next.dueDate, false)}`;
  if (res && res.unlocked) {
    const n = res.unlocked;
    const later = n.startDate && n.startDate > todayISO() ? ` (dès le ${formatDateFr(n.startDate, false)})` : '';
    return `Terminé ✓ — à suivre : ${n.title}${later}`;
  }
  return 'Terminé ✓';
}

// Termine une action ou une attente, partout dans l'appli. Une étape de cycle qui pose une question ouvre d'abord la question.
// hooks (facultatif) : { onDone } une fois terminée, { onUndo } si l'utilisateur annule.
function completeFlow(id, hooks = {}) {
  try {
    runWithUndo(completeMessage, () => completeAction(id), hooks.onUndo);
    if (hooks.onDone) hooks.onDone();
  } catch (err) {
    if (err.code === 'answer') openAnswerSheet(id, hooks);
    else showToast(err.message);
  }
}

function openAnswerSheet(id, hooks = {}) {
  const item = getItems().find((i) => i.id === id);
  const project = item && getProjects().find((p) => p.id === item.projectId);
  const ask = project && project.flow && project.flow.steps[item.flowStep] && project.flow.steps[item.flowStep].ask;
  if (!ask) return;
  const options = ask.options.map((o, i) => `<label class="radio"><input type="radio" name="option" value="${i}"${i === 0 ? ' checked' : ''}><span>${esc(o.label)}</span></label>`).join('');
  const result = ask.result ? `<label for="a-result">${esc(ask.result.label)} (facultatif)</label><input id="a-result" name="result" type="text" maxlength="80" autocomplete="off">` : '';
  openSheet({
    title: ask.question,
    html: `<p class="muted small">Étape terminée : ${esc(item.title)}</p><div class="stack" role="radiogroup" aria-label="${esc(ask.question)}">${options}</div>${result}`,
    submitLabel: 'Valider',
    onSubmit: (v) => {
      runWithUndo(completeMessage, () => completeAction(id, { option: v.option, result: v.result }), hooks.onUndo);
      if (hooks.onDone) hooks.onDone();
    },
  });
}

// --- Filtres « contexte / temps / énergie », partagés entre l'accueil et la page Actions ----------

const TIME_FILTERS = [5, 15, 30, 60];

function getFilters() {
  try {
    const f = JSON.parse(sessionStorage.getItem('gtd_filters') || '{}');
    return { context: typeof f.context === 'string' ? f.context : '', maxMinutes: Number(f.maxMinutes) || 0, energy: ENERGY_LEVELS.includes(f.energy) ? f.energy : '' };
  } catch (e) {
    return { context: '', maxMinutes: 0, energy: '' };
  }
}

function setFilters(filters) {
  try { sessionStorage.setItem('gtd_filters', JSON.stringify(filters)); } catch (e) { /* stockage de session indisponible */ }
}

function chipGroup(label, name, options, current) {
  return `<div role="group" aria-label="${esc(label)}"><div class="small muted">${esc(label)}</div><div class="chips">${options
    .map((o) => `<button type="button" class="chip" data-filter="${name}" data-value="${esc(o.value)}" aria-pressed="${String(current) === String(o.value)}">${esc(o.label)}</button>`)
    .join('')}</div></div>`;
}

function filterChips(filters, contexts) {
  return `
    ${chipGroup('Contexte', 'context', [{ value: '', label: 'Tous' }, ...contexts.map((c) => ({ value: c, label: c }))], filters.context)}
    ${chipGroup('Temps disponible', 'maxMinutes', [{ value: 0, label: 'Illimité' }, ...TIME_FILTERS.map((m) => ({ value: m, label: `≤ ${m} min` }))], filters.maxMinutes)}
    ${chipGroup('Mon énergie', 'energy', [{ value: '', label: 'Toute' }, ...ENERGY_LEVELS.map((e) => ({ value: e, label: ENERGY_LABELS[e].replace('Énergie ', '') }))], filters.energy)}`;
}

// Un clic sur une pastille de filtre : met à jour les filtres partagés. Retourne vrai si le clic était une pastille.
function handleFilterClick(target) {
  const chip = target.closest('[data-filter]');
  if (!chip) return false;
  const { filter, value } = chip.dataset;
  const filters = getFilters();
  filters[filter] = filter === 'maxMinutes' ? Number(value) : value;
  setFilters(filters);
  return true;
}

// Lien de recherche dans l'en-tête de chaque page (sauf la page de recherche), et raccourci « / » sur ordinateur.
function renderSearchLink() {
  const header = document.querySelector('header.top');
  if (!header || header.querySelector('.search-link') || /search\.html$/.test(location.pathname)) return;
  const link = document.createElement('a');
  link.className = 'search-link';
  link.href = 'search.html';
  link.setAttribute('aria-label', 'Rechercher');
  link.textContent = '🔍';
  header.appendChild(link);
}

function isTypingTarget(el) {
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || document.querySelector('.sheet-backdrop')) return;
  e.preventDefault();
  if (/search\.html$/.test(location.pathname)) {
    const input = document.getElementById('q');
    if (input) input.focus();
  } else {
    location.href = 'search.html';
  }
});

applyTheme();

document.addEventListener('DOMContentLoaded', () => {
  applyTheme();
  renderBottomNav();
  renderSearchLink();
  registerServiceWorker();
  handleUrlActions();
  ensurePersistentStorage();
});
