let pendingImport = null; // JSON validé en attente de confirmation

function renderSettings() {
  const settings = getSettings();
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
    <p class="muted small">GTD · données locales uniquement, aucun compte, aucun serveur.</p>`;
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

document.addEventListener('change', (e) => {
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

document.addEventListener('install-available', renderSettings);
document.addEventListener('DOMContentLoaded', renderSettings);
