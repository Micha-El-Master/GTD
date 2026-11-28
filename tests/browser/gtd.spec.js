const { test, expect } = require('@playwright/test');

// Chaque test part d'un stockage vide et échoue sur toute erreur JavaScript de la page.
test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  await page.goto('/index.html');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/index.html');
});
test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
});

const PAGES = ['index', 'inbox', 'actions', 'projects', 'lists', 'horizons', 'review', 'settings', 'templates'];

test('chaque page s’affiche sans déborder de l’écran', async ({ page }) => {
  for (const name of PAGES) {
    await page.goto(`/${name}.html`);
    await expect(page.locator('#bottom-nav .capture')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${name}.html déborde`).toBeLessThanOrEqual(0);
  }
});

test('le bouton Capture de la barre du bas fonctionne depuis chaque page et met la pastille à jour', async ({ page }) => {
  await page.goto('/settings.html');
  await page.locator('.capture').click();
  const input = page.getByLabel('Ce qui vous occupe l’esprit');
  await expect(input).toBeFocused();
  await input.fill('Appeler le plombier');
  await input.press('Enter');
  await expect(page.locator('#sheet-msg')).toContainText('1 capturé');
  await expect(input).toBeFocused();
  await input.fill('Acheter du pain');
  await input.press('Enter');
  await expect(page.locator('#sheet-msg')).toContainText('2 capturés');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.locator('.nav-count')).toHaveText('2');
});

test('capture vide refusée', async ({ page }) => {
  await page.locator('.capture').click();
  await page.getByLabel('Ce qui vous occupe l’esprit').press('Enter');
  await expect(page.locator('#sheet-msg')).toContainText('Écrivez quelque chose');
  expect(await page.evaluate(() => getItems().length)).toBe(0);
});

test('le raccourci ?capture=1 ouvre la capture', async ({ page }) => {
  await page.goto('/index.html?capture=1');
  await expect(page.locator('.sheet')).toBeVisible();
});

test('parcours complet : capture → clarification → action suivante → terminée', async ({ page }) => {
  await page.locator('.capture').click();
  await page.getByLabel('Ce qui vous occupe l’esprit').fill('Appeler le plombier');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');

  await page.goto('/inbox.html');
  await expect(page.locator('#item-title')).toHaveValue('Appeler le plombier');
  await page.getByRole('button', { name: 'Oui, il faut agir' }).click();
  await page.getByRole('button', { name: 'Non, une seule action' }).click();
  await page.getByRole('button', { name: 'Non, plus long' }).click();
  await page.getByRole('button', { name: 'Oui, c’est à moi' }).click();
  await page.getByLabel('Contexte').selectOption('@téléphone');
  await page.getByLabel('Durée').selectOption('5');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Boîte vide')).toBeVisible();

  await page.goto('/actions.html');
  await expect(page.getByText('Appeler le plombier')).toBeVisible();
  await page.getByRole('button', { name: 'Terminer : Appeler le plombier' }).click();
  await expect(page.getByText('Aucune action suivante')).toBeVisible();
});

test('filtres : contexte et temps masquent les actions qui ne conviennent pas', async ({ page }) => {
  await page.evaluate(() => {
    addNextAction('Répondre aux mails', { context: '@ordinateur', timeMin: 30 });
    addNextAction('Appeler la banque', { context: '@téléphone', timeMin: 5 });
  });
  await page.goto('/actions.html');
  await page.getByText('Filtres').click();
  await page.getByRole('button', { name: '@téléphone' }).click();
  await expect(page.getByText('Appeler la banque')).toBeVisible();
  await expect(page.getByText('Répondre aux mails')).toHaveCount(0);
  await page.getByRole('button', { name: '@téléphone' }).click();
  await page.getByRole('button', { name: 'Tous' }).click();
  await page.getByRole('button', { name: '≤ 5 min' }).click();
  await expect(page.getByText('Appeler la banque')).toBeVisible();
  await expect(page.getByText('Répondre aux mails')).toHaveCount(0);
});

test('clarification en projet avec première action, puis projet visible', async ({ page }) => {
  await page.evaluate(() => captureItem('Organiser le déménagement'));
  await page.goto('/inbox.html');
  await page.getByRole('button', { name: 'Oui, il faut agir' }).click();
  await page.getByRole('button', { name: 'Oui, c’est un projet' }).click();
  await page.getByLabel('Première action physique à faire').fill('Demander trois devis');
  await page.getByRole('button', { name: 'Créer le projet' }).click();
  await page.goto('/projects.html');
  await expect(page.locator('[data-project] strong', { hasText: 'Organiser le déménagement' })).toBeVisible();
  await expect(page.getByText('Demander trois devis')).toBeVisible();
});

test('clarification « en attente » exige un nom', async ({ page }) => {
  await page.evaluate(() => captureItem('Recevoir le devis'));
  await page.goto('/inbox.html');
  await page.getByRole('button', { name: 'Oui, il faut agir' }).click();
  await page.getByRole('button', { name: 'Non, une seule action' }).click();
  await page.getByRole('button', { name: 'Non, plus long' }).click();
  await page.getByRole('button', { name: 'Non, j’attends quelqu’un d’autre' }).click();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('alert')).toContainText('qui vous attendez');
  await page.getByLabel('Qui attendez-vous ?').fill('Marie');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.goto('/lists.html?tab=waiting');
  await expect(page.getByText('Recevoir le devis')).toBeVisible();
  await expect(page.getByText('Marie')).toBeVisible();
});

test('horizons : ajout, rattachement à un projet, relecture', async ({ page }) => {
  await page.goto('/horizons.html');
  await page.getByLabel('Ajouter à : Domaines de responsabilité').fill('Santé');
  await page.keyboard.press('Enter');
  await expect(page.locator('.title', { hasText: 'Santé' })).toBeVisible();
  await expect(page.getByText('À relire')).toBeVisible();
  await page.getByRole('button', { name: 'Relu aujourd’hui' }).click();
  await expect(page.getByText('✓ à jour')).toBeVisible();
});

test('revue : liste les étapes et enregistre la date', async ({ page }) => {
  await page.evaluate(() => captureItem('Truc à clarifier'));
  await page.goto('/review.html');
  await expect(page.getByText('1 à traiter →').first()).toBeVisible();
  await page.getByRole('button', { name: /Terminer la revue/ }).click();
  await expect(page.getByText('1 semaine d’affilée')).toBeVisible();
  expect(await page.evaluate(() => getReviews().length)).toBe(1);
});

test('sauvegarde : export puis import avec aperçu', async ({ page }) => {
  await page.evaluate(() => { captureItem('A'); captureItem('B'); });
  await page.goto('/settings.html');
  const json = await page.evaluate(() => JSON.stringify(collectExportData()));
  await page.evaluate(() => localStorage.removeItem('gtd_items'));
  await page.reload();
  await page.locator('#import-file').setInputFiles({ name: 'gtd.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await expect(page.getByText('2 éléments (dont 2 dans la boîte)')).toBeVisible();
  await page.getByRole('button', { name: 'Remplacer mes données' }).click();
  expect(await page.evaluate(() => getItems().length)).toBe(2);
});

test('import invalide : message clair, données intactes', async ({ page }) => {
  await page.evaluate(() => captureItem('A garder'));
  await page.goto('/settings.html');
  await page.locator('#import-file').setInputFiles({ name: 'mauvais.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"Autre"}') });
  await expect(page.getByRole('alert')).toContainText('Fichier invalide');
  expect(await page.evaluate(() => getItems().length)).toBe(1);
});

test('hors-ligne : le service worker met l’application en cache', async ({ page, context }) => {
  await page.goto('/index.html');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.goto('/actions.html');
  await expect(page.locator('h1')).toHaveText('Actions suivantes');
  await context.setOffline(false);
  // Hors-ligne, le navigateur journalise lui-même les requêtes réseau qui échouent (ex. vérification de mise à jour du service worker) :
  // ce ne sont pas des erreurs de l'application. Une erreur JavaScript, elle, fait toujours échouer le test.
  page.errors = page.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e));
});
