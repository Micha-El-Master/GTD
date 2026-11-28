const { test, expect } = require('@playwright/test');
const http = require('http');

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  await page.goto('/index.html');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/index.html');
});
test.afterEach(async ({ page }) => {
  // Le navigateur journalise lui-même les réponses HTTP d'erreur attendues (404 du premier envoi, 401…) : ce n'est pas une erreur de l'appli.
  expect(page.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

const today = (page) => page.evaluate(() => todayISO());

// --- Édition ---------------------------------------------------------------------------------------

test('modifier une action : notes avec lien cliquable, contexte, puis annuler', async ({ page }) => {
  await page.evaluate(() => addNextAction('Appeler le notaire'));
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Modifier : Appeler le notaire' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByLabel('Notes et liens', { exact: true }).fill('Dossier ici https://exemple.fr/dossier?a=1&b=2, merci');
  await page.getByRole('dialog').getByLabel('Contexte', { exact: true }).selectOption('@téléphone');
  await page.getByRole('dialog').getByLabel('Durée', { exact: true }).selectOption('15');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const link = page.locator('.notes a');
  await expect(link).toHaveAttribute('href', 'https://exemple.fr/dossier?a=1&b=2');
  await expect(link).toHaveAttribute('rel', /noopener/);
  await expect(page.getByText('@téléphone · 15 min')).toBeVisible();

  await page.locator('.toast-undo').click();
  await expect(page.locator('.notes')).toHaveCount(0);
  await expect(page.getByText('@téléphone · 15 min')).toHaveCount(0);
});

test('modifier : un titre vide est refusé sans fermer la feuille ni rien changer', async ({ page }) => {
  await page.evaluate(() => addNextAction('Garder ce titre'));
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Modifier : Garder ce titre' }).click();
  await page.getByRole('dialog').getByLabel('Titre', { exact: true }).fill('   ');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('#sheet-msg')).toContainText('titre');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Garder ce titre')).toBeVisible();
});

test('notes : le HTML est échappé et seules les adresses http(s) sont des liens', async ({ page }) => {
  await page.evaluate(() => {
    const a = addNextAction('Piège');
    applyItemEdit(a.id, { notes: '<img src=x onerror="window.pwned=1"> javascript:alert(1) https://ok.fr/x' });
  });
  await page.goto('/actions.html');
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  await expect(page.locator('.notes img')).toHaveCount(0);
  await expect(page.locator('.notes')).toContainText('<img src=x');
  await expect(page.locator('.notes a')).toHaveCount(1);
  await expect(page.locator('.notes a')).toHaveAttribute('href', 'https://ok.fr/x');
});

test('modifier un projet : nom, résultat voulu et domaine rattaché', async ({ page }) => {
  await page.evaluate(() => { addHorizonEntry('areas', 'Santé'); const p = addProject('Bilan'); addNextAction('Prendre rendez-vous', { projectId: p.id }); });
  await page.goto('/projects.html');
  await page.getByRole('button', { name: 'Modifier le projet Bilan' }).click();
  await page.getByRole('dialog').getByLabel('Nom du projet', { exact: true }).fill('Bilan médical');
  await page.getByRole('dialog').getByLabel('Résultat voulu', { exact: true }).fill('Résultats reçus');
  await page.getByRole('dialog').getByLabel('Domaine de responsabilité', { exact: true }).selectOption({ label: 'Santé' });
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('[data-project] strong', { hasText: 'Bilan médical' })).toBeVisible();
  await expect(page.getByText('Résultat voulu : Résultats reçus')).toBeVisible();
  await expect(page.getByText('🧭 Santé')).toBeVisible();
});

test('modifier une attente et un « un jour / peut-être » depuis les listes', async ({ page }) => {
  await page.evaluate(() => {
    const items = getItems();
    const w = { ...createItem('Devis plomberie'), status: 'waiting', waitingFor: 'Marie', waitingSince: todayISO() };
    const s = { ...createItem('Apprendre le piano'), status: 'someday', reviewAt: '2030-01-01' };
    saveItems([...items, w, s]);
  });
  await page.goto('/lists.html?tab=waiting');
  await page.getByRole('button', { name: 'Modifier : Devis plomberie' }).click();
  await page.getByRole('dialog').getByLabel('J’attends', { exact: true }).fill('Paul');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('⏳ Paul')).toBeVisible();
  await page.getByRole('tab', { name: /Un jour/ }).click();
  await page.getByRole('button', { name: 'Modifier : Apprendre le piano' }).click();
  await page.getByRole('dialog').getByLabel('À réexaminer le', { exact: true }).fill('2031-02-03');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('À réexaminer le 3 février')).toBeVisible();
});

// --- Annuler ---------------------------------------------------------------------------------------

test('annuler : terminer une action par erreur, puis la retrouver', async ({ page }) => {
  await page.evaluate(() => addNextAction('Oups'));
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Terminer : Oups' }).click();
  await expect(page.getByText('Aucune action suivante')).toBeVisible();
  await page.locator('.toast-undo').click();
  await expect(page.getByText('Oups')).toBeVisible();
  expect(await page.evaluate(() => getItems()[0].status)).toBe('next');
});

test('annuler : une capture faite entre-temps n’est jamais perdue', async ({ page }) => {
  await page.evaluate(() => addNextAction('À terminer'));
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Terminer : À terminer' }).click();
  await expect(page.locator('.toast-undo')).toBeVisible();
  await page.locator('.capture').click();
  await page.getByLabel('Ce qui vous occupe l’esprit').fill('Idée à garder');
  await page.keyboard.press('Enter');
  await expect(page.locator('.toast-undo')).toHaveCount(0); // plus d'annulation possible
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => getItems().map((i) => i.title).sort())).toEqual(['Idée à garder', 'À terminer']);
});

test('annuler : une clarification (corbeille) et un projet terminé', async ({ page }) => {
  await page.evaluate(() => captureItem('À jeter'));
  await page.goto('/inbox.html');
  await page.getByRole('button', { name: 'Non', exact: true }).click();
  await page.getByRole('button', { name: /À la corbeille/ }).click();
  await expect(page.getByText('Boîte vide')).toBeVisible();
  await page.locator('.toast-undo').click();
  await expect(page.locator('#item-title')).toHaveValue('À jeter');

  await page.evaluate(() => { const p = addProject('Court'); addNextAction('Étape', { projectId: p.id }); });
  await page.goto('/projects.html');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Terminer le projet' }).click();
  await expect(page.getByText('Aucun projet actif')).toBeVisible();
  await page.locator('.toast-undo').click();
  await expect(page.locator('[data-project] strong', { hasText: 'Court' })).toBeVisible();
  expect(await page.evaluate(() => getItems().find((i) => i.title === 'Étape').status)).toBe('next');
});

// --- Saisie protégée -------------------------------------------------------------------------------

test('capturer pendant qu’un formulaire est rempli ne l’efface pas, mais met la pastille à jour', async ({ page }) => {
  await page.evaluate(() => captureItem('Recevoir le devis'));
  await page.goto('/inbox.html');
  await page.getByRole('button', { name: 'Oui, il faut agir' }).click();
  await page.getByRole('button', { name: 'Non, une seule action' }).click();
  await page.getByRole('button', { name: 'Non, plus long' }).click();
  await page.getByRole('button', { name: 'Non, j’attends quelqu’un d’autre' }).click();
  await page.getByLabel('Qui attendez-vous ?').fill('Marie');

  await page.locator('.capture').click();
  await page.getByLabel('Ce qui vous occupe l’esprit').fill('Idée soudaine');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');

  await expect(page.getByLabel('Qui attendez-vous ?')).toHaveValue('Marie');
  await expect(page.locator('.nav-count')).toHaveText('2');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  // Après l'enregistrement, la page se met à jour : l'idée capturée est maintenant à clarifier.
  await expect(page.locator('#item-title')).toHaveValue('Idée soudaine');
});

test('capturer sur une page sans saisie en cours la met à jour tout de suite', async ({ page }) => {
  await page.goto('/inbox.html');
  await expect(page.getByText('Boîte vide')).toBeVisible();
  await page.locator('.capture').click();
  await page.getByLabel('Ce qui vous occupe l’esprit').fill('Nouveau');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.locator('#item-title')).toHaveValue('Nouveau');
});

// --- Maintenant ------------------------------------------------------------------------------------

test('accueil « Maintenant » : trois actions, filtres partagés, terminer depuis l’accueil', async ({ page }) => {
  await page.evaluate(() => {
    addNextAction('Un', { context: '@maison', timeMin: 5 });
    addNextAction('Deux', { context: '@maison', timeMin: 30 });
    addNextAction('Trois', { context: '@bureau' });
    addNextAction('Quatre', { context: '@bureau' });
  });
  await page.goto('/index.html');
  const now = page.locator('#now');
  await expect(now.locator('li')).toHaveCount(3);
  await expect(now.getByText('Voir les 4 actions')).toBeVisible();

  await now.getByText('Où suis-je').click();
  await now.getByRole('button', { name: '@maison' }).click();
  await expect(now.locator('li')).toHaveCount(2);
  await now.getByRole('button', { name: '≤ 5 min' }).click();
  await expect(now.locator('li')).toHaveCount(1);
  await expect(now.getByText('Un', { exact: true })).toBeVisible();

  // Les mêmes filtres s'appliquent à la page Actions.
  await page.goto('/actions.html');
  await expect(page.locator('ul.list li')).toHaveCount(1);

  await page.goto('/index.html');
  await now.getByRole('button', { name: 'Terminer : Un' }).click();
  await expect(now.getByText('Rien ne correspond')).toBeVisible();
});

// --- Historique ------------------------------------------------------------------------------------

test('historique : terminées groupées par jour, compteur de la semaine, rouvrir', async ({ page }) => {
  await page.evaluate(() => { addNextAction('Fait un'); addNextAction('Fait deux'); const a = getItems(); completeAction(a[0].id); completeAction(a[1].id); });
  await page.goto('/index.html');
  await expect(page.getByText('terminées cette semaine')).toBeVisible();
  await page.goto('/lists.html?tab=done');
  await expect(page.locator('.tile .n').first()).toHaveText('2');
  await expect(page.getByText('✓ Fait un')).toBeVisible();
  await page.getByRole('button', { name: 'Rouvrir' }).first().click();
  await expect(page.getByText('✓ Fait un').or(page.getByText('✓ Fait deux'))).toHaveCount(1);
  await page.goto('/actions.html');
  await expect(page.locator('ul.list li')).toHaveCount(1);
});

test('historique : purge des terminées de plus de 90 jours, avec annulation', async ({ page }) => {
  await page.evaluate(() => {
    saveItems([{ ...createItem('Vieille'), status: 'done', doneAt: '2020-01-01' }, { ...createItem('Récente'), status: 'done', doneAt: todayISO() }]);
  });
  await page.goto('/lists.html?tab=done');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /Supprimer les 1 terminée/ }).click();
  await expect(page.getByText('✓ Vieille')).toHaveCount(0);
  await expect(page.getByText('✓ Récente')).toBeVisible();
  await page.locator('.toast-undo').click();
  await expect(page.getByText('✓ Vieille')).toBeVisible();
});

// --- Récurrence ------------------------------------------------------------------------------------

test('action répétée : la terminer crée la suivante, réglée depuis la feuille de modification', async ({ page }) => {
  const t = await today(page);
  await page.evaluate((d) => addNextAction('Arroser les plantes', { dueDate: d }), t);
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Modifier : Arroser les plantes' }).click();
  await page.getByRole('dialog').getByLabel('Répéter', { exact: true }).selectOption('week');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('🔁 chaque semaine')).toBeVisible();

  await page.getByRole('button', { name: 'Terminer : Arroser les plantes' }).click();
  await expect(page.locator('.toast')).toContainText('prochaine le');
  await expect(page.getByText('Arroser les plantes')).toBeVisible(); // la suivante
  const next = await page.evaluate(() => getItems().filter((i) => i.status === 'next').map((i) => i.dueDate));
  const expected = await page.evaluate((d) => addDaysISO(d, 7), t);
  expect(next).toEqual([expected]);
  expect(await page.evaluate(() => getItems().filter((i) => i.status === 'done').length)).toBe(1);
  // Annuler remet l'action d'origine et supprime la suivante.
  await page.locator('.toast-undo').click();
  expect(await page.evaluate(() => getItems().length)).toBe(1);
});

test('répétition : refusée sur une attente, avec message', async ({ page }) => {
  const msg = await page.evaluate(() => {
    saveItems([{ ...createItem('Attendre'), status: 'waiting', waitingFor: 'Marie', waitingSince: todayISO() }]);
    try { applyItemEdit(getItems()[0].id, { repeat: { unit: 'day', every: 1 } }); return ''; } catch (e) { return e.message; }
  });
  expect(msg).toContain('actions suivantes');
});

// --- Partage vers l'appli --------------------------------------------------------------------------

test('le manifeste déclare la cible de partage', async ({ page }) => {
  const m = await page.evaluate(async () => (await fetch('manifest.json')).json());
  expect(m.share_target).toEqual({ action: 'index.html', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } });
  expect(m.shortcuts[0].url).toBe('index.html?capture=1');
});

test('un partage arrive dans la boîte avec ses notes, et l’adresse est nettoyée', async ({ page }) => {
  await page.goto('/index.html?title=Article%20int%C3%A9ressant&text=%C3%80%20lire%20ce%20soir&url=https%3A%2F%2Fexemple.fr%2Fa%3Fx%3D1');
  await expect(page.locator('.toast')).toContainText('Ajouté à la boîte');
  expect(new URL(page.url()).search).toBe('');
  const item = await page.evaluate(() => getItems()[0]);
  expect(item.title).toBe('Article intéressant');
  expect(item.status).toBe('inbox');
  expect(item.notes).toBe('À lire ce soir\nhttps://exemple.fr/a?x=1');
  await expect(page.locator('.nav-count')).toHaveText('1');
});

test('partage d’une simple adresse : elle devient le titre', async ({ page }) => {
  await page.goto('/index.html?url=https%3A%2F%2Fexemple.fr%2Fseul');
  const item = await page.evaluate(() => getItems()[0]);
  expect(item.title).toBe('https://exemple.fr/seul');
  expect(item.notes).toBe('');
});

// --- Agenda ----------------------------------------------------------------------------------------

test('revue hebdomadaire : jour et heure réglables, fichier d’agenda téléchargé', async ({ page }) => {
  await page.goto('/settings.html');
  await page.getByLabel('Jour de la revue').selectOption('1');
  await page.getByLabel('Heure').fill('09:30');
  expect(await page.evaluate(() => [getSettings().reviewDay, getSettings().reviewTime])).toEqual([1, '09:30']);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Ajouter la revue hebdomadaire/ }).click()]);
  expect(download.suggestedFilename()).toBe('gtd-revue-hebdomadaire.ics');
  const text = require('fs').readFileSync(await download.path(), 'utf8');
  expect(text).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO');
  expect(text).toMatch(/DTSTART:\d{8}T093000/);
  expect(text).toContain('BEGIN:VALARM');
});

test('échéance d’une action : bouton Agenda dans la feuille de modification', async ({ page }) => {
  await page.evaluate(() => addNextAction('Déclarer les impôts', { dueDate: '2030-05-20' }));
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Modifier : Déclarer les impôts' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Agenda/ }).click()]);
  const text = require('fs').readFileSync(await download.path(), 'utf8');
  expect(text).toContain('SUMMARY:Déclarer les impôts');
  expect(text).toContain('DTSTART;VALUE=DATE:20300520');
  await expect(page.getByRole('dialog')).toBeVisible(); // la feuille reste ouverte
});

// --- Synchronisation WebDAV ------------------------------------------------------------------------

// Faux serveur WebDAV minimal avec CORS (ce qu'un vrai serveur doit autoriser) et authentification Basic.
function startDavServer() {
  const state = { body: null, version: 0 };
  const expected = 'Basic ' + Buffer.from('moi:secret').toString('base64');
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match',
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Expose-Headers': 'ETag',
  };
  const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
    if (req.headers.authorization !== expected) return res.writeHead(401, cors).end();
    if (req.method === 'GET') {
      if (state.body === null) return res.writeHead(404, cors).end();
      return res.writeHead(200, { ...cors, 'Content-Type': 'application/json', ETag: `"v${state.version}"` }).end(state.body);
    }
    if (req.method === 'PUT') {
      if (req.headers['if-match'] && req.headers['if-match'] !== `"v${state.version}"`) return res.writeHead(412, cors).end();
      let data = '';
      req.on('data', (c) => (data += c));
      req.on('end', () => { state.body = data; state.version++; res.writeHead(state.version === 1 ? 201 : 204, { ...cors, ETag: `"v${state.version}"` }).end(); });
      return undefined;
    }
    return res.writeHead(405, cors).end();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, state, url: `http://127.0.0.1:${server.address().port}/gtd.json` })));
}

async function fillSync(page, url, pass = 'secret') {
  await page.goto('/settings.html');
  await page.getByLabel('Adresse du fichier').fill(url);
  await page.getByLabel('Utilisateur').fill('moi');
  await page.getByLabel('Mot de passe').fill(pass);
  await page.getByLabel('Mot de passe').blur();
}

test('synchronisation : envoyer, vider, récupérer avec aperçu', async ({ page }) => {
  const dav = await startDavServer();
  try {
    await page.evaluate(() => { captureItem('Un'); captureItem('Deux'); });
    await fillSync(page, dav.url);
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.locator('#sync-status')).toContainText('Envoyé');
    expect(dav.state.version).toBe(1);
    const sent = JSON.parse(dav.state.body);
    expect(sent.items.map((i) => i.title)).toEqual(['Un', 'Deux']);
    expect(dav.state.body).not.toContain('secret');
    await expect(page.getByText('Dernière synchronisation')).toBeVisible();

    await page.evaluate(() => saveItems([]));
    await page.getByRole('button', { name: 'Récupérer' }).click();
    await expect(page.locator('#sync-status')).toContainText('2 éléments');
    expect(await page.evaluate(() => getItems().length)).toBe(0); // rien avant confirmation
    await page.locator('#sync-status').getByRole('button', { name: 'Remplacer mes données' }).click();
    expect(await page.evaluate(() => getItems().map((i) => i.title))).toEqual(['Un', 'Deux']);
  } finally {
    dav.server.close();
  }
});

test('synchronisation : conflit détecté, puis envoi forcé', async ({ page }) => {
  const dav = await startDavServer();
  try {
    await page.evaluate(() => captureItem('Depuis ici'));
    await fillSync(page, dav.url);
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.locator('#sync-status')).toContainText('Envoyé');
    // Un autre appareil écrit sur le serveur.
    const other = JSON.parse(dav.state.body);
    other.exportedAt = '2099-01-01T00:00:00.000Z';
    other.items[0].title = 'Depuis ailleurs';
    dav.state.body = JSON.stringify(other);
    dav.state.version++;

    await page.evaluate(() => captureItem('Encore ici'));
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.locator('#sync-status [role=alert]')).toContainText('n’a pas récupérée');
    expect(JSON.parse(dav.state.body).items[0].title).toBe('Depuis ailleurs'); // intact
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Forcer l’envoi' }).click();
    await expect(page.locator('#sync-status')).toContainText('Envoyé');
    expect(JSON.parse(dav.state.body).items.map((i) => i.title)).toEqual(['Depuis ici', 'Encore ici']);
  } finally {
    dav.server.close();
  }
});

test('synchronisation : mauvais mot de passe et adresse non sécurisée, messages clairs', async ({ page }) => {
  const dav = await startDavServer();
  try {
    await fillSync(page, dav.url, 'faux');
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.locator('#sync-status [role=alert]')).toContainText('Identifiants refusés');
    await page.getByLabel('Adresse du fichier').fill('http://exemple.fr/gtd.json');
    await page.getByLabel('Adresse du fichier').blur();
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.locator('#sync-status [role=alert]')).toContainText('https://');
  } finally {
    dav.server.close();
  }
});
