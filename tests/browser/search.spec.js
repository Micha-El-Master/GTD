const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  await page.goto('/index.html');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/index.html');
});
test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
});

const seed = (page) => page.evaluate(() => {
  const p = addProject('Déménagement', { outcome: 'Installés dans le nouvel appartement' });
  addNextAction('Réserver le camion', { projectId: p.id, context: '@téléphone' });
  const a = addNextAction('Appeler le notaire');
  applyItemEdit(a.id, { notes: 'Demander le numéro du dossier : https://exemple.fr/dossier' });
  const done = addNextAction('Payer la facture de café');
  completeAction(done.id);
  const w = { ...createItem('Recevoir le devis'), status: 'waiting', waitingFor: 'Marie Lefèvre', waitingSince: todayISO() };
  saveItems([...getItems(), w]);
  addHorizonEntry('goals', 'Acheter un appartement');
  saveTemplates([...getTemplates(), { id: 'tpl1', createdAt: new Date().toISOString(), name: 'Rénovation', steps: [{ title: 'Mesurer la pièce', kind: 'action', waitingFor: null, ask: null }], timer: null }]);
  captureItem('Idée de cadeau pour le notaire');
});

const search = async (page, q) => {
  await page.goto('/search.html');
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill(q);
};
const results = (page) => page.locator('#results li');

test('un lien de recherche est présent dans l’en-tête de chaque page', async ({ page }) => {
  for (const name of ['index', 'inbox', 'actions', 'projects', 'lists', 'horizons', 'review', 'settings', 'templates']) {
    await page.goto(`/${name}.html`);
    await expect(page.getByRole('link', { name: 'Rechercher' }), `${name}.html`).toBeVisible();
  }
  await page.goto('/index.html');
  await page.getByRole('link', { name: 'Rechercher' }).click();
  await expect(page).toHaveURL(/search\.html/);
  await expect(page.getByRole('searchbox', { name: 'Rechercher' })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Rechercher' })).toHaveCount(0); // pas de lien vers elle-même
});

test('le raccourci « / » ouvre la recherche (sauf pendant une saisie)', async ({ page }) => {
  await page.goto('/projects.html');
  await page.getByText('➕ Nouveau projet').click();
  await page.getByLabel('Nom du projet').focus();
  await page.keyboard.type('a/b');
  await expect(page).toHaveURL(/projects\.html/); // taper « / » dans un champ ne navigue pas
  await expect(page.getByLabel('Nom du projet')).toHaveValue('a/b');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('/');
  await expect(page).toHaveURL(/search\.html/);
});

test('sans saisie : une invitation ; une lettre : on demande au moins deux caractères', async ({ page }) => {
  await seed(page);
  await page.goto('/search.html');
  await expect(page.locator('#results')).toContainText('Tapez un ou plusieurs mots');
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill('c');
  await expect(page.locator('#results')).toContainText('au moins 2 caractères');
  await expect(results(page)).toHaveCount(0);
});

test('résultats groupés, avec le mot trouvé en surbrillance, accents et majuscules ignorés', async ({ page }) => {
  await seed(page);
  await search(page, 'NOTAIRE');
  await expect(page.locator('section[aria-label="Actions"]')).toContainText('Appeler le notaire');
  await expect(page.locator('section[aria-label="Boîte de réception"]')).toContainText('Idée de cadeau pour le notaire');
  await expect(page.locator('#results mark').first()).toHaveText(/notaire/i);
  await expect(page.locator('#results [role=status]')).toContainText('2 résultats');
  // Sans accent ni majuscule.
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill('cafe');
  await expect(page.locator('section[aria-label="Terminées"]')).toContainText('Payer la facture de café');
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill('lefevre');
  await expect(page.locator('section[aria-label="En attente"]')).toContainText('Recevoir le devis');
  await expect(page.locator('section[aria-label="En attente"]')).toContainText('Marie Lefèvre');
});

test('plusieurs mots : tous doivent être présents, dans le titre, les notes ou le projet', async ({ page }) => {
  await seed(page);
  await search(page, 'camion demenagement');
  await expect(results(page)).toHaveCount(1);
  await expect(results(page).first()).toContainText('Réserver le camion');
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill('dossier notaire');
  await expect(results(page)).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill('camion notaire');
  await expect(page.locator('#results')).toContainText('Aucun résultat');
});

test('projets, horizons et modèles sont trouvés ; les liens mènent aux bonnes pages', async ({ page }) => {
  await seed(page);
  await search(page, 'appartement');
  await expect(page.locator('section[aria-label="Projets"]')).toContainText('Déménagement'); // via le résultat voulu
  await expect(page.locator('section[aria-label="Horizons"]')).toContainText('Acheter un appartement');
  await expect(page.locator('section[aria-label="Horizons"]')).toContainText('Objectifs à 1-2 ans');
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill('mesurer');
  await expect(page.locator('section[aria-label="Modèles"]')).toContainText('Rénovation');
  await page.locator('section[aria-label="Modèles"]').getByRole('link', { name: 'Ouvrir →' }).click();
  await expect(page).toHaveURL(/templates\.html/);
});

test('« Inclure les terminées » filtre l’historique', async ({ page }) => {
  await seed(page);
  await search(page, 'facture');
  await expect(results(page)).toHaveCount(1);
  await page.getByLabel('Inclure les terminées').uncheck();
  await expect(page.locator('#results')).toContainText('Aucun résultat');
  await expect(page.locator('#results')).toContainText('terminées sont exclues');
});

test('ouvrir une action depuis un résultat : on la modifie, les résultats se mettent à jour', async ({ page }) => {
  await seed(page);
  await search(page, 'notaire');
  await results(page).filter({ hasText: 'Appeler le notaire' }).getByRole('button', { name: /Appeler le notaire/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByLabel('Titre', { exact: true }).fill('Rappeler le notaire demain');
  await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('section[aria-label="Actions"]')).toContainText('Rappeler le notaire demain');
  await expect(page.locator('#q')).toHaveValue('notaire'); // la recherche est conservée
});

test('ouvrir un projet depuis un résultat', async ({ page }) => {
  await seed(page);
  await search(page, 'demenagement');
  await page.locator('section[aria-label="Projets"]').getByRole('button', { name: /Déménagement/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Modifier le projet');
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
});

test('l’adresse garde la recherche (q) et la page l’applique à l’ouverture', async ({ page }) => {
  await seed(page);
  await page.goto('/search.html?q=camion');
  await expect(page.locator('#q')).toHaveValue('camion');
  await expect(results(page)).toHaveCount(1);
  await page.locator('#q').fill('notaire');
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('notaire');
});

test('le texte cherché est échappé : aucun HTML n’est interprété', async ({ page }) => {
  await page.evaluate(() => { addNextAction('<img src=x onerror="window.pwned=1"> piège'); });
  await search(page, '<img src=x');
  await expect(results(page)).toHaveCount(1);
  await expect(page.locator('#results img')).toHaveCount(0);
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  await expect(page.locator('#results')).toContainText('<img src=x');
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill('<b>zzz</b>');
  await expect(page.locator('#results b')).toHaveCount(0);
  await expect(page.locator('#results')).toContainText('Aucun résultat pour « <b>zzz</b> »');
});

test('la page ne déborde pas de l’écran avec beaucoup de résultats', async ({ page }) => {
  await page.evaluate(() => { for (let i = 0; i < 40; i++) addNextAction(`Tâche très longue numéro ${i} ${'mot '.repeat(15)}`); });
  await search(page, 'tache');
  await expect(results(page).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('hors-ligne : la page de recherche est disponible', async ({ page, context }) => {
  await page.goto('/index.html');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.goto('/search.html');
  await expect(page.getByRole('heading', { name: 'Recherche' })).toBeVisible();
  await context.setOffline(false);
  page.errors = page.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e));
});
