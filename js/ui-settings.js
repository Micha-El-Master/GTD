let pendingImport = null; // JSON validé en attente de confirmation
let pendingSync = null; // version du serveur téléchargée, en attente de confirmation
const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

function renderSettings() {
  const settings = getSettings();
  const sync = getSyncConfig();
  const backup = getLocalBackup();
  const since = daysSinceBackup();
  const sourceLabel = { import: 'avant un import', restore: 'avant une restauration', erase: 'avant un effacement' };
  document.getElementById('main').innerHTML = `
    <section class="card"><h2 style="margin-top:0">Apparence</h2>
      <label for="theme">Thème</label>
      <select id="theme"><option value="auto">Automatique</option><option value="light">Clair</option><option value="dark">Sombre</option></select>
    </section>

    <section class="card"><h2 style="margin-top:0">Contextes</h2>
      <p class="muted small">Les lieux ou outils qui conditionnent une action (@maison, @ordinateur…).</p>
      <ul class="list">${settings.contexts.map((c) => `<li><div class="body">${esc(c)}</div><button type="button" class="small danger" data-del-context="${esc(c)}" aria-label="Supprimer le contexte ${esc(c)}">✕</button></li>`).join('')}</ul>
      <form data-add-context class="row" novalidate>
        <label class="visually-hidden" for="new-context">Nouveau contexte</label>
        <input id="new-context" name="context" type="text" maxlength="40" placeholder="@nouveau" autocomplete="off" style="flex:1;min-width:140px">
        <button type="submit" class="primary">Ajouter</button>
      </form>
    </section>

    <section class="card" id="sauvegarde"><h2 style="margin-top:0">Sauvegarde</h2>
      <p class="muted small">Vos données restent dans ce navigateur. ${since === null ? 'Aucune sauvegarde faite.' : `Dernière sauvegarde il y a ${since} jour${since > 1 ? 's' : ''}.`}</p>
      <div class="stack">
        <button type="button" class="block primary" data-export>Télécharger une sauvegarde (.json)</button>
        <label for="import-file" class="btn block" style="margin:0">Importer une sauvegarde…</label>
        <input id="import-file" type="file" accept="application/json,.json" class="visually-hidden">
      </div>
      <div id="import-preview" role="status"></div>
    </section>

    <section class="card" id="rappels"><h2 style="margin-top:0">Rappels</h2>
      <p class="muted small">Une appli sans serveur ne peut pas vous notifier quand elle est fermée. Le plus fiable : un rappel dans l’agenda de votre téléphone, qui sonne tout seul.</p>
      <div class="row" style="align-items:flex-end">
        <div style="flex:2;min-width:140px"><label for="review-day">Jour de la revue</label>
          <select id="review-day">${DAY_NAMES.map((d, i) => `<option value="${i}"${settings.reviewDay === i ? ' selected' : ''}>${d}</option>`).join('')}</select></div>
        <div style="flex:1;min-width:110px"><label for="review-time">Heure</label><input id="review-time" type="time" value="${esc(settings.reviewTime)}"></div>
      </div>
      <button type="button" class="block" style="margin-top:10px" data-review-ics>📅 Ajouter la revue hebdomadaire à mon agenda</button>
      <p class="muted small">Pour une action avec échéance : ouvrez-la (✎ Modifier) puis « Agenda ».</p>
    </section>

    <section class="card" id="dictee"><h2 style="margin-top:0">Dictée vocale</h2>
      ${speechApi()
        ? `<label class="inline-check" style="margin-top:0"><input type="checkbox" data-voice-consent ${settings.voiceConsent ? 'checked' : ''}> Autoriser la dictée vocale dans la capture</label>
           <p class="muted small">${VOICE_NOTICE}</p>`
        : '<p class="muted small">La dictée vocale n’est pas disponible dans ce navigateur : le micro n’apparaît pas dans la capture.</p>'}
    </section>

    <section class="card" id="synchro"><h2 style="margin-top:0">Synchronisation (WebDAV)</h2>
      <p class="muted small">Facultatif. Garde une copie sur votre propre serveur WebDAV (Nextcloud, etc.) pour passer d’un appareil à l’autre. Envoi et récupération sont toujours manuels : rien n’est fusionné ni écrasé sans votre accord.</p>
      <form data-sync-form novalidate>
        <label for="sync-url">Adresse du fichier</label><input id="sync-url" name="url" type="url" placeholder="https://exemple.fr/dav/gtd.json" value="${esc(sync.url)}" autocomplete="off">
        <label for="sync-user">Utilisateur</label><input id="sync-user" name="user" type="text" value="${esc(sync.user)}" autocomplete="username">
        <label for="sync-pass">Mot de passe</label><input id="sync-pass" name="pass" type="password" value="${esc(sync.pass)}" autocomplete="current-password">
      </form>
      <p class="muted small">Le mot de passe est conservé dans ce navigateur, sans chiffrement, et n’est jamais exporté. Préférez un mot de passe d’application. Le serveur doit autoriser les requêtes depuis ce site (CORS) ; l’adresse doit être en https.</p>
      <p class="small">${sync.lastSyncAt ? `Dernière synchronisation : ${esc(new Date(sync.lastSyncAt).toLocaleString('fr-FR'))}.` : 'Jamais synchronisé.'}</p>
      <div class="row"><button type="button" class="primary" data-sync-push>Envoyer</button><button type="button" data-sync-pull>Récupérer</button></div>
      <div id="sync-status" role="status"></div>
    </section>

    <section class="card"><h2 style="margin-top:0">Transférer vers un autre appareil</h2>
      <p class="muted small">Générez un code, copiez-le, puis collez-le sur l’autre appareil.</p>
      <div class="stack">
        <button type="button" class="block" data-make-code>Générer un code</button>
        <textarea id="transfer-code" aria-label="Code de transfert" placeholder="Le code apparaît ici, ou collez celui d’un autre appareil" spellcheck="false"></textarea>
        <button type="button" class="block" data-read-code>Lire le code collé</button>
      </div>
    </section>

    <section class="card"><h2 style="margin-top:0">Copie de sécurité locale</h2>
      ${backup ? `<p class="muted small">Faite le ${esc(new Date(backup.savedAt).toLocaleString('fr-FR'))} (${esc(sourceLabel[backup.source] || backup.source)}).</p><button type="button" class="block" data-restore>Restaurer cette copie</button>` : '<p class="muted small">Aucune pour l’instant. Une copie est créée automatiquement avant tout import, restauration ou effacement.</p>'}
    </section>

    <section class="card" id="install-card" hidden><h2 style="margin-top:0">Installer l’application</h2><button type="button" class="block primary" data-install>Installer sur cet appareil</button></section>

    <section class="card"><h2 style="margin-top:0">Zone sensible</h2>
      <button type="button" class="block danger" data-erase>Effacer toutes mes données</button>
    </section>
    <p class="muted small">GTD · version ${esc(APP_VERSION)} · données locales uniquement, aucun compte, aucun serveur.</p>
    <p><button type="button" class="small" data-check-update>Chercher une mise à jour</button> <span class="muted small" id="update-status" role="status"></span></p>`;
  document.getElementById('theme').value = settings.theme;
  document.getElementById('install-card').hidden = isStandalone() || !installPromptEvent;
}

function say(html) {
  document.getElementById('import-preview').innerHTML = html;
}

function previewHtml(preview) {
  return `<div class="card"><strong>Cette sauvegarde contient :</strong><ul><li>${preview.items} élément${preview.items > 1 ? 's' : ''} (dont ${preview.inbox} dans la boîte)</li><li>${preview.projects} projet${preview.projects > 1 ? 's' : ''}</li><li>${preview.horizons} entrée${preview.horizons > 1 ? 's' : ''} d’horizon</li><li>${preview.reviews} revue${preview.reviews > 1 ? 's' : ''}</li></ul>
    <p class="small muted">Vos données actuelles seront remplacées (une copie de sécurité est faite avant).</p>
    <div class="row"><button type="button" class="primary" data-confirm-import>Remplacer mes données</button><button type="button" data-cancel-import>Annuler</button></div></div>`;
}

function stagePreview(json) {
  try {
    const preview = buildImportPreview(json);
    pendingImport = json;
    say(previewHtml(preview));
  } catch (err) {
    pendingImport = null;
    say(`<p class="card warn" role="alert">${esc(err.message)}</p>`);
  }
}

function readSyncForm() {
  const form = document.querySelector('[data-sync-form]');
  const f = Object.fromEntries(new FormData(form).entries());
  const old = getSyncConfig();
  const url = String(f.url || '').trim();
  // Changer d'adresse = autre serveur : on oublie ce qu'on savait de l'ancien.
  const sameServer = url === old.url;
  const next = { ...old, url, user: String(f.user || '').trim(), pass: String(f.pass || ''), etag: sameServer ? old.etag : null, remoteStamp: sameServer ? old.remoteStamp : null, lastSyncAt: sameServer ? old.lastSyncAt : null };
  if (!saveSyncConfig(next)) throw new Error('Enregistrement impossible');
  return next;
}

function syncSay(html) {
  document.getElementById('sync-status').innerHTML = html;
}

function showSyncError(err) {
  if (err.code === 'conflict') {
    syncSay(`<div class="card warn" role="alert"><p>${esc(err.message)}</p><div class="row"><button type="button" data-sync-pull>Récupérer la version du serveur</button><button type="button" class="danger" data-sync-force>Forcer l’envoi</button></div></div>`);
  } else {
    syncSay(`<p class="card warn" role="alert">${esc(err.message)}</p>`);
  }
}

document.addEventListener('change', (e) => {
  if (e.target.matches('[data-voice-consent]')) {
    saveSettings({ ...getSettings(), voiceConsent: e.target.checked });
    showToast(e.target.checked ? 'Dictée autorisée' : 'Dictée désactivée : elle redemandera votre accord');
  }
  if (e.target.id === 'review-day' || e.target.id === 'review-time') {
    const settings = getSettings();
    const day = Number(document.getElementById('review-day').value);
    const time = document.getElementById('review-time').value;
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) saveSettings({ ...settings, reviewDay: day, reviewTime: time });
  }
  if (e.target.closest('[data-sync-form]')) {
    try { readSyncForm(); } catch (err) { showSyncError(err); }
  }
  if (e.target.id === 'theme') {
    saveSettings({ ...getSettings(), theme: e.target.value });
    applyTheme();
  }
  if (e.target.id === 'import-file' && e.target.files[0]) {
    const file = e.target.files[0];
    if (file.size > MAX_IMPORT_BYTES) { say('<p class="card warn" role="alert">Sauvegarde trop volumineuse</p>'); return; }
    file.text().then(stagePreview, () => say('<p class="card warn" role="alert">Lecture du fichier impossible</p>'));
  }
});

document.addEventListener('submit', (e) => {
  if (!e.target.matches('[data-add-context]')) return;
  e.preventDefault();
  let name = String(new FormData(e.target).get('context') || '').trim().replace(/\s+/g, '');
  if (!name) return;
  if (!name.startsWith('@')) name = '@' + name;
  const settings = getSettings();
  if (settings.contexts.includes(name)) { showToast('Ce contexte existe déjà'); return; }
  if (!saveSettings({ ...settings, contexts: [...settings.contexts, name].slice(0, 50) })) { showToast('Enregistrement impossible'); return; }
  renderSettings();
});

document.addEventListener('click', async (e) => {
  const t = e.target;
  try {
    const del = t.closest('[data-del-context]');
    if (del) {
      const settings = getSettings();
      saveSettings({ ...settings, contexts: settings.contexts.filter((c) => c !== del.dataset.delContext) });
      renderSettings();
    } else if (t.closest('[data-export]')) {
      exportData();
      renderSettings();
    } else if (t.closest('[data-confirm-import]') && pendingImport) {
      importData(pendingImport);
      pendingImport = null;
      showToast('Données importées');
      notifyChanged();
      renderSettings();
    } else if (t.closest('[data-cancel-import]')) {
      pendingImport = null;
      say('');
    } else if (t.closest('[data-review-ics]')) {
      downloadICS(buildReviewICS(getSettings(), appUrl()), 'gtd-revue-hebdomadaire.ics');
      showToast('Fichier d’agenda téléchargé : ouvrez-le pour l’ajouter');
    } else if (t.closest('[data-sync-push]') || t.closest('[data-sync-force]')) {
      const force = !!t.closest('[data-sync-force]');
      if (force && !confirm('Remplacer la version du serveur par celle de cet appareil ?')) return;
      readSyncForm();
      syncSay('<p class="muted">Envoi en cours…</p>');
      try {
        await syncPush({ force });
        syncSay('<p class="card status-ok" role="status">Envoyé ✓</p>');
        renderSettingsKeepStatus();
      } catch (err) {
        showSyncError(err);
      }
    } else if (t.closest('[data-sync-pull]')) {
      readSyncForm();
      syncSay('<p class="muted">Récupération en cours…</p>');
      try {
        pendingSync = await syncPull();
        syncSay(previewHtml(pendingSync.preview).replace('data-confirm-import', 'data-confirm-sync').replace('data-cancel-import', 'data-cancel-sync'));
      } catch (err) {
        pendingSync = null;
        showSyncError(err);
      }
    } else if (t.closest('[data-confirm-sync]') && pendingSync) {
      applySyncPull(pendingSync);
      pendingSync = null;
      showToast('Données récupérées du serveur');
      notifyChanged();
      renderSettings();
    } else if (t.closest('[data-cancel-sync]')) {
      pendingSync = null;
      syncSay('');
    } else if (t.closest('[data-check-update]')) {
      const status = document.getElementById('update-status');
      status.textContent = 'Recherche…';
      const ok = await checkForUpdate(true);
      // Une version trouvée est en cours d'installation : la bannière « Recharger » apparaît d'elle-même à la fin.
      const found = swRegistration && (swRegistration.installing || swRegistration.waiting);
      status.textContent = !ok ? 'Recherche impossible pour l’instant (hors-ligne ?).' : found ? 'Nouvelle version trouvée, téléchargement…' : 'Vous avez la dernière version.';
    } else if (t.closest('[data-make-code]')) {
      const code = await buildTransferCode();
      const box = document.getElementById('transfer-code');
      box.value = code;
      box.select();
      try { await navigator.clipboard.writeText(code); showToast('Code copié'); } catch (err) { showToast('Code prêt : copiez-le à la main'); }
    } else if (t.closest('[data-read-code]')) {
      const json = await readTransferCode(document.getElementById('transfer-code').value);
      stagePreview(json);
    } else if (t.closest('[data-restore]')) {
      if (!confirm('Restaurer la copie de sécurité ? Les données actuelles seront remplacées.')) return;
      restoreLocalBackup();
      showToast('Copie restaurée');
      notifyChanged();
      renderSettings();
    } else if (t.closest('[data-install]')) {
      await promptInstall();
      renderSettings();
    } else if (t.closest('[data-erase]')) {
      if (!confirm('Effacer toutes vos données sur cet appareil ? Une copie de sécurité locale sera conservée.')) return;
      eraseAllData();
      showToast('Données effacées');
      notifyChanged();
      renderSettings();
    }
  } catch (err) {
    if (t.closest('[data-read-code]')) say(`<p class="card warn" role="alert">${esc(err.message)}</p>`);
    else showToast(err.message);
  }
});

// Après un envoi réussi, on rafraîchit la date de dernière synchronisation sans effacer le message.
function renderSettingsKeepStatus() {
  const status = document.getElementById('sync-status').innerHTML;
  renderSettings();
  syncSay(status);
}

document.addEventListener('install-available', renderSettings);
document.addEventListener('DOMContentLoaded', renderSettings);
