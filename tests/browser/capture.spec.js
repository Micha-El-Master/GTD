const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
});
test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
});

async function fresh(page, url = '/index.html') {
  await page.goto('/index.html');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(url);
}

const open = async (page) => { await page.locator('.capture').click(); return page.getByLabel('Ce qui vous occupe l’esprit'); };
const titles = (page) => page.evaluate(() => getItems().map((i) => i.title));

// --- Rafale ----------------------------------------------------------------------------------------------

test('une liste collée crée un élément par ligne, puces retirées, dans l’ordre', async ({ page }) => {
  await fresh(page);
  const box = await open(page);
  await box.fill('- Acheter du pain\n\n2. Appeler Paul\n[ ] Payer la facture\n• Réserver le camion\n');
  await expect(page.locator('#capture-hint')).toHaveText('4 éléments seront créés.');
  await box.press('Enter');
  await expect(page.locator('#sheet-msg')).toContainText('4 capturés');
  await expect(box).toHaveValue('');
  await expect(page.locator('#capture-hint')).toHaveText('');
  expect(await titles(page)).toEqual(['Acheter du pain', 'Appeler Paul', 'Payer la facture', 'Réserver le camion']);
  await page.keyboard.press('Escape');
  await expect(page.locator('.nav-count')).toHaveText('4');
});

test('la boîte se clarifie dans l’ordre de saisie après une capture en rafale', async ({ page }) => {
  await fresh(page);
  const box = await open(page);
  await box.fill('Premier\nDeuxième\nTroisième');
  await box.press('Enter');
  await page.keyboard.press('Escape');
  await page.goto('/inbox.html');
  await expect(page.locator('#item-title')).toHaveValue('Premier');
  await page.getByRole('button', { name: 'Non', exact: true }).click();
  await page.getByRole('button', { name: /À la corbeille/ }).click();
  await expect(page.locator('#item-title')).toHaveValue('Deuxième');
  await page.getByRole('button', { name: 'Non', exact: true }).click();
  await page.getByRole('button', { name: /À la corbeille/ }).click();
  await expect(page.locator('#item-title')).toHaveValue('Troisième');
});

test('Entrée valide une seule idée comme avant ; Maj+Entrée ajoute une ligne sans valider', async ({ page }) => {
  await fresh(page);
  const box = await open(page);
  await box.fill('Première ligne');
  await box.press('Shift+Enter');
  await box.pressSequentially('Deuxième ligne');
  await expect(box).toHaveValue('Première ligne\nDeuxième ligne');
  expect(await titles(page)).toEqual([]); // rien n'a été validé
  await expect(page.locator('#capture-hint')).toHaveText('2 éléments seront créés.');
  await box.fill('Une seule idée');
  await expect(page.locator('#capture-hint')).toHaveText('');
  await box.press('Enter');
  await expect(page.locator('#sheet-msg')).toContainText('1 capturé');
  expect(await titles(page)).toEqual(['Une seule idée']);
});

test('trop de lignes : message clair, rien n’est créé et la saisie est gardée', async ({ page }) => {
  await fresh(page);
  const box = await open(page);
  const many = Array.from({ length: 101 }, (_, i) => `Idée ${i + 1}`).join('\n');
  await box.fill(many);
  await box.press('Enter');
  await expect(page.locator('#sheet-msg')).toContainText('Trop de lignes (101)');
  expect(await titles(page)).toEqual([]);
  await expect(box).toHaveValue(many);
  await box.fill(Array.from({ length: 100 }, (_, i) => `Idée ${i + 1}`).join('\n'));
  await box.press('Enter');
  await expect(page.locator('#sheet-msg')).toContainText('100 capturés');
});

test('que des puces et des lignes vides : « Écrivez quelque chose »', async ({ page }) => {
  await fresh(page);
  const box = await open(page);
  await box.fill('- \n\n•  \n');
  await box.press('Enter');
  await expect(page.locator('#sheet-msg')).toContainText('Écrivez quelque chose');
  expect(await titles(page)).toEqual([]);
});

test('les captures successives s’additionnent dans le message', async ({ page }) => {
  await fresh(page);
  const box = await open(page);
  await box.fill('A\nB');
  await box.press('Enter');
  await box.fill('C');
  await box.press('Enter');
  await expect(page.locator('#sheet-msg')).toContainText('3 capturés');
});

test('une capture retire l’annulation en cours, y compris pour une liste', async ({ page }) => {
  await fresh(page);
  await page.evaluate(() => addNextAction('À terminer'));
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Terminer : À terminer' }).click();
  await expect(page.locator('.toast-undo')).toBeVisible();
  const box = await open(page);
  await box.fill('Idée 1\nIdée 2');
  await box.press('Enter');
  await expect(page.locator('.toast-undo')).toHaveCount(0);
  expect(await titles(page)).toEqual(['À terminer', 'Idée 1', 'Idée 2']);
});

test('la zone grandit avec le texte, sans dépasser sa hauteur maximale', async ({ page }) => {
  await fresh(page);
  const box = await open(page);
  const h1 = (await box.boundingBox()).height;
  await box.fill(Array.from({ length: 30 }, (_, i) => `ligne ${i}`).join('\n'));
  const h2 = (await box.boundingBox()).height;
  expect(h2).toBeGreaterThan(h1);
  expect(h2).toBeLessThanOrEqual(165);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

// --- La dictée vocale a été retirée -----------------------------------------------------------------------

// Un navigateur qui sait dicter ne doit plus voir de micro ni de réglage.
const BROWSER_WITH_SPEECH = () => {
  class FakeRecognition { start() { window.__speechStarted = true; } stop() {} abort() {} }
  window.SpeechRecognition = FakeRecognition;
  window.webkitSpeechRecognition = FakeRecognition;
};

test('même dans un navigateur qui sait dicter : pas de micro dans la capture', async ({ page }) => {
  await page.addInitScript(BROWSER_WITH_SPEECH);
  await fresh(page);
  await open(page);
  await expect(page.getByRole('button', { name: 'Dicter' })).toHaveCount(0);
  await expect(page.locator('.mic, [data-mic], #voice-consent')).toHaveCount(0);
  expect(await page.evaluate(() => window.__speechStarted)).toBeUndefined();
});

test('les Réglages n’ont plus de section « Dictée vocale »', async ({ page }) => {
  await page.addInitScript(BROWSER_WITH_SPEECH);
  await fresh(page, '/settings.html');
  await expect(page.getByRole('heading', { name: 'Sauvegarde' })).toBeVisible();
  await expect(page.locator('#dictee')).toHaveCount(0);
  await expect(page.getByText('Dictée vocale')).toHaveCount(0);
  await expect(page.getByLabel('Autoriser la dictée vocale dans la capture')).toHaveCount(0);
});

test('un navigateur qui avait accepté la dictée : le réglage est oublié sans erreur', async ({ page }) => {
  await fresh(page);
  await page.evaluate(() => localStorage.setItem('gtd_settings', JSON.stringify({ voiceConsent: true, theme: 'light' })));
  await page.goto('/settings.html');
  await expect(page.getByRole('heading', { name: 'Sauvegarde' })).toBeVisible();
  const settings = await page.evaluate(() => getSettings());
  expect('voiceConsent' in settings).toBe(false);
  expect(settings.theme).toBe('light');
  await page.getByLabel('Thème').selectOption('dark'); // une sauvegarde de réglages purge définitivement l'ancienne clé
  expect(await page.evaluate(() => 'voiceConsent' in JSON.parse(localStorage.getItem('gtd_settings')))).toBe(false);
});
