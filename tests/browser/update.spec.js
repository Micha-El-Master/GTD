const { test, expect } = require('@playwright/test');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

// Serveur de test : sert l'appli, et permet de « publier une nouvelle version » en changeant le contenu de sw.js.
// (Le simulateur réseau de Playwright n'intercepte pas la récupération de sw.js par le navigateur.)
async function startApp() {
  const state = { swSuffix: '', swHits: 0 };
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep)) return res.writeHead(403).end();
    return fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end();
      if (rel === 'sw.js') {
        state.swHits++;
        data = Buffer.concat([data, Buffer.from(state.swSuffix)]);
      }
      return res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(data);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { state, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
});
test.afterEach(async ({ page }) => {
  expect(page.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

// Ouvre l'appli et attend que le service worker la contrôle (recharge si besoin).
async function controlled(page, app, first = 'index.html') {
  await page.goto(`${app.url}/${first}`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

const publish = (app, n = 2) => { app.state.swSuffix = `\n// version ${n}`; };

test('au premier lancement, aucune bannière « nouvelle version »', async ({ page }) => {
  const app = await startApp();
  try {
    await page.goto(`${app.url}/index.html`);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForTimeout(600); // le service worker prend le contrôle : ce n'est pas une mise à jour
    await expect(page.locator('#update-banner')).toHaveCount(0);
  } finally {
    app.close();
  }
});

test('une nouvelle version déclenche la bannière ; « Recharger » recharge la page', async ({ page }) => {
  const app = await startApp();
  try {
    await controlled(page, app);
    await page.evaluate(() => { window.__avant = 'oui'; });
    publish(app);
    expect(await page.evaluate(() => checkForUpdate(true))).toBe(true);
    const banner = page.locator('#update-banner');
    await expect(banner).toBeVisible({ timeout: 15000 });
    await expect(banner).toContainText('Une nouvelle version est disponible');
    await banner.getByRole('button', { name: 'Recharger' }).click();
    await page.waitForFunction(() => window.__avant === undefined); // la page a été rechargée
    await expect(page.locator('#update-banner')).toHaveCount(0);
  } finally {
    app.close();
  }
});

test('« Plus tard » ferme la bannière sans recharger', async ({ page }) => {
  const app = await startApp();
  try {
    await controlled(page, app);
    await page.evaluate(() => { window.__avant = 'oui'; });
    publish(app);
    await page.evaluate(() => checkForUpdate(true));
    await expect(page.locator('#update-banner')).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Plus tard' }).click();
    await expect(page.locator('#update-banner')).toHaveCount(0);
    expect(await page.evaluate(() => window.__avant)).toBe('oui');
  } finally {
    app.close();
  }
});

test('une saisie en cours survit à l’arrivée de la bannière', async ({ page }) => {
  const app = await startApp();
  try {
    await controlled(page, app, 'projects.html');
    await page.getByText('➕ Nouveau projet').click();
    await page.getByLabel('Nom du projet').fill('Projet en cours de saisie');
    publish(app);
    await page.evaluate(() => checkForUpdate(true));
    await expect(page.locator('#update-banner')).toBeVisible({ timeout: 15000 });
    await expect(page.getByLabel('Nom du projet')).toHaveValue('Projet en cours de saisie');
  } finally {
    app.close();
  }
});

test('la recherche de mise à jour est limitée dans le temps, sauf demande explicite', async ({ page }) => {
  const app = await startApp();
  try {
    await controlled(page, app);
    await page.evaluate(() => { lastUpdateCheck = Date.now(); });
    const before = app.state.swHits;
    expect(await page.evaluate(() => checkForUpdate())).toBe(false); // trop tôt
    expect(app.state.swHits).toBe(before);
    await page.evaluate(() => { lastUpdateCheck = Date.now() - 6 * 60 * 1000; });
    expect(await page.evaluate(() => checkForUpdate())).toBe(true); // assez ancien
    expect(app.state.swHits).toBeGreaterThan(before);
  } finally {
    app.close();
  }
});

test('revenir dans l’appli relance la recherche si la dernière date de plus de 5 minutes', async ({ page }) => {
  const app = await startApp();
  try {
    await controlled(page, app);
    const before = app.state.swHits;
    await page.evaluate(() => { lastUpdateCheck = Date.now() - 10 * 60 * 1000; });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => app.state.swHits, { timeout: 10000 }).toBeGreaterThan(before);
  } finally {
    app.close();
  }
});

test('les Réglages affichent la version et trouvent une mise à jour publiée', async ({ page }) => {
  const app = await startApp();
  try {
    await controlled(page, app, 'settings.html');
    await expect(page.getByText(/version \d+ ·/)).toBeVisible();
    await page.getByRole('button', { name: 'Chercher une mise à jour' }).click();
    await expect(page.locator('#update-status')).toHaveText('Vous avez la dernière version.', { timeout: 15000 });
    publish(app);
    await page.getByRole('button', { name: 'Chercher une mise à jour' }).click();
    await expect(page.locator('#update-banner')).toBeVisible({ timeout: 15000 });
  } finally {
    app.close();
  }
});

test('navigateur sans service worker : rien ne casse, la recherche est simplement impossible', async ({ page }) => {
  await page.addInitScript(() => { delete Navigator.prototype.serviceWorker; });
  await page.goto('/settings.html');
  await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible();
  expect(await page.evaluate(() => 'serviceWorker' in navigator)).toBe(false);
  expect(await page.evaluate(() => checkForUpdate(true))).toBe(false);
});

test('service worker présent mais vide (navigateur restreint) : pas d’erreur', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true }); });
  await page.goto('/settings.html');
  await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible();
});
