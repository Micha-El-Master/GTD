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

// Faux moteur de reconnaissance vocale : il « entend » window.__speech.say, ou échoue avec window.__speech.error.
// hold = true : il écoute sans jamais finir (pour tester l'arrêt).
const FAKE_SPEECH = () => {
  window.__speech = { say: 'acheter du pain', error: null, hold: false, started: 0, stopped: 0, aborted: 0, lang: null };
  class FakeRecognition {
    start() {
      window.__speech.started++;
      window.__speech.lang = this.lang;
      setTimeout(() => {
        if (this.onstart) this.onstart();
        if (window.__speech.hold) return;
        if (window.__speech.error) {
          if (this.onerror) this.onerror({ error: window.__speech.error });
        } else if (this.onresult) {
          this.onresult({ results: [Object.assign([{ transcript: window.__speech.say }], { isFinal: true })] });
        }
        if (this.onend) this.onend();
      }, 20);
    }
    stop() { window.__speech.stopped++; if (this.onend) this.onend(); }
    abort() { window.__speech.aborted++; if (this.onend) this.onend(); }
  }
  window.SpeechRecognition = FakeRecognition;
  window.webkitSpeechRecognition = FakeRecognition;
};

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

// --- Dictée vocale ---------------------------------------------------------------------------------------

test('sans moteur vocal dans le navigateur : pas de micro', async ({ page }) => {
  await page.addInitScript(() => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; });
  await fresh(page);
  await open(page);
  await expect(page.getByRole('button', { name: 'Dicter' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto('/settings.html');
  await expect(page.locator('#dictee')).toContainText('pas disponible dans ce navigateur');
  await expect(page.locator('#dictee input')).toHaveCount(0);
});

test('première dictée : le consentement explique que la voix peut partir en ligne, rien ne démarre avant', async ({ page }) => {
  await page.addInitScript(FAKE_SPEECH);
  await fresh(page);
  await open(page);
  await page.getByRole('button', { name: 'Dicter' }).click();
  const consent = page.locator('#voice-consent');
  await expect(consent).toBeVisible();
  await expect(consent).toContainText('votre voix est envoyée à un serveur en ligne');
  await expect(consent).toContainText('Réglages');
  expect(await page.evaluate(() => window.__speech.started)).toBe(0);
  await consent.getByRole('button', { name: 'Non merci' }).click();
  await expect(consent).toBeHidden();
  expect(await page.evaluate(() => [window.__speech.started, getSettings().voiceConsent])).toEqual([0, false]);
  // Elle redemande à chaque fois tant qu'on n'a pas accepté.
  await page.getByRole('button', { name: 'Dicter' }).click();
  await expect(consent).toBeVisible();
});

test('accepter : la phrase dictée arrive dans la zone avec une majuscule, en français', async ({ page }) => {
  await page.addInitScript(FAKE_SPEECH);
  await fresh(page);
  const box = await open(page);
  await page.getByRole('button', { name: 'Dicter' }).click();
  await page.locator('#voice-consent').getByRole('button', { name: 'Activer la dictée' }).click();
  await expect(box).toHaveValue('Acheter du pain');
  expect(await page.evaluate(() => [window.__speech.started, window.__speech.lang, getSettings().voiceConsent])).toEqual([1, 'fr-FR', true]);
  await expect(page.locator('#voice-consent')).toBeHidden();

  // Deuxième dictée : plus de consentement, la phrase s'ajoute sur une nouvelle ligne.
  await page.evaluate(() => { window.__speech.say = 'appeler paul'; });
  await page.getByRole('button', { name: 'Dicter' }).click();
  await expect(box).toHaveValue('Acheter du pain\nAppeler paul');
  await expect(page.locator('#voice-consent')).toBeHidden();
  await expect(page.locator('#capture-hint')).toHaveText('2 éléments seront créés.');
  await box.press('Enter');
  expect(await titles(page)).toEqual(['Acheter du pain', 'Appeler paul']);
});

test('pendant l’écoute le micro l’indique ; le toucher de nouveau arrête', async ({ page }) => {
  await page.addInitScript(FAKE_SPEECH);
  await fresh(page);
  await page.evaluate(() => saveSettings({ ...getSettings(), voiceConsent: true }));
  await open(page);
  await page.evaluate(() => { window.__speech.hold = true; });
  const mic = page.getByRole('button', { name: 'Dicter' });
  await mic.click();
  await expect(mic).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#sheet-msg')).toContainText('Je vous écoute');
  await mic.click();
  await expect(mic).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => window.__speech.stopped)).toBe(1);
});

test('fermer la capture arrête l’écoute', async ({ page }) => {
  await page.addInitScript(FAKE_SPEECH);
  await fresh(page);
  await page.evaluate(() => saveSettings({ ...getSettings(), voiceConsent: true }));
  await open(page);
  await page.evaluate(() => { window.__speech.hold = true; });
  await page.getByRole('button', { name: 'Dicter' }).click();
  await expect(page.getByRole('button', { name: 'Dicter' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet')).toHaveCount(0);
  expect(await page.evaluate(() => window.__speech.aborted)).toBe(1);
});

test('erreurs de dictée : messages clairs, rien n’est ajouté', async ({ page }) => {
  await page.addInitScript(FAKE_SPEECH);
  await fresh(page);
  await page.evaluate(() => saveSettings({ ...getSettings(), voiceConsent: true }));
  const box = await open(page);
  const cases = { 'not-allowed': 'Micro refusé', 'no-speech': 'Rien entendu', 'audio-capture': 'Aucun micro', network: 'connexion internet', 'language-not-supported': 'français', autre: 'Dictée impossible' };
  for (const [code, text] of Object.entries(cases)) {
    await page.evaluate((c) => { window.__speech.error = c; }, code);
    await page.getByRole('button', { name: 'Dicter' }).click();
    await expect(page.locator('#sheet-msg')).toContainText(text);
  }
  await expect(box).toHaveValue('');
});

test('réglages : le consentement se voit et se retire ; la dictée le redemande ensuite', async ({ page }) => {
  await page.addInitScript(FAKE_SPEECH);
  await fresh(page, '/settings.html');
  const check = page.getByLabel('Autoriser la dictée vocale dans la capture');
  await expect(check).not.toBeChecked();
  await expect(page.locator('#dictee')).toContainText('votre voix est envoyée à un serveur en ligne');
  await check.check();
  expect(await page.evaluate(() => getSettings().voiceConsent)).toBe(true);
  await page.reload();
  await expect(check).toBeChecked();
  await check.uncheck();
  expect(await page.evaluate(() => getSettings().voiceConsent)).toBe(false);
  await open(page);
  await page.getByRole('button', { name: 'Dicter' }).click();
  await expect(page.locator('#voice-consent')).toBeVisible(); // il redemande
});

test('la dictée ne stocke que du texte : aucun audio n’est conservé par l’appli', async ({ page }) => {
  await page.addInitScript(FAKE_SPEECH);
  await fresh(page);
  await page.evaluate(() => saveSettings({ ...getSettings(), voiceConsent: true }));
  const box = await open(page);
  await page.getByRole('button', { name: 'Dicter' }).click();
  await expect(box).toHaveValue('Acheter du pain');
  await box.press('Enter');
  const stored = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  expect(stored).not.toMatch(/blob:|data:audio/i);
  expect(await titles(page)).toEqual(['Acheter du pain']);
});
