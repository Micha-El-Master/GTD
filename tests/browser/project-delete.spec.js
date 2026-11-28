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

// Un projet avec deux actions en cours (dont une en attente) et une action déjà terminée.
const seed = (page) => page.evaluate(() => {
  const p = addProject('Déménagement');
  addNextAction('Demander des devis', { projectId: p.id, context: '@téléphone' });
  addNextAction('Réserver le camion', { projectId: p.id });
  const done = addNextAction('Trier les cartons', { projectId: p.id });
  completeAction(done.id);
  saveItems(getItems().map((i) => (i.title === 'Réserver le camion' ? { ...i, status: 'waiting', waitingFor: 'Loueur', waitingSince: todayISO() } : i)));
  return p.id;
});

const openDelete = async (page, title = 'Déménagement') => {
  await page.goto('/projects.html');
  await page.getByRole('button', { name: `Supprimer le projet ${title}` }).click();
  return page.getByRole('dialog');
};

test('la suppression propose trois choix, « garder les actions » est le choix par défaut', async ({ page }) => {
  await seed(page);
  const dlg = await openDelete(page);
  await expect(dlg).toContainText('2 actions en cours, 1 terminée');
  await expect(dlg.getByRole('radio')).toHaveCount(3);
  await expect(dlg.getByRole('radio', { name: /Garder les actions/ })).toBeChecked();
  await expect(dlg.getByRole('radio', { name: /Renvoyer 2 actions en cours dans la boîte/ })).toBeEnabled();
  await expect(dlg.getByRole('radio', { name: /Tout supprimer \(3 éléments\)/ })).not.toBeChecked();
});

test('fermer la feuille ne supprime rien', async ({ page }) => {
  await seed(page);
  await openDelete(page);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => [getProjects().length, getItems().length])).toEqual([1, 3]);
});

test('garder les actions : le projet disparaît, les actions deviennent indépendantes, l’historique reste', async ({ page }) => {
  await seed(page);
  const dlg = await openDelete(page);
  await dlg.getByRole('button', { name: 'Supprimer le projet' }).click();
  await expect(page.locator('.toast')).toContainText('Projet supprimé · actions gardées');
  await expect(page.getByText('Aucun projet actif')).toBeVisible();

  await page.goto('/actions.html');
  await expect(page.locator('.title', { hasText: 'Demander des devis' })).toBeVisible();
  await expect(page.locator('ul.list').getByText('📁')).toHaveCount(0); // plus de projet affiché sur les actions
  await page.goto('/lists.html?tab=waiting');
  await expect(page.getByText('Réserver le camion')).toBeVisible();
  await page.goto('/lists.html?tab=done');
  await expect(page.getByText('✓ Trier les cartons')).toBeVisible();
  const valid = await page.evaluate(() => { try { validateImportData(JSON.parse(JSON.stringify(collectExportData()))); return true; } catch (e) { return e.message; } });
  expect(valid).toBe(true);
});

test('renvoyer dans la boîte : les actions en cours sont à clarifier, la pastille le montre', async ({ page }) => {
  await seed(page);
  const dlg = await openDelete(page);
  await dlg.getByText('Renvoyer 2 actions en cours dans la boîte').click();
  await dlg.getByRole('button', { name: 'Supprimer le projet' }).click();
  await expect(page.locator('.toast')).toContainText('2 actions dans la boîte');
  await expect(page.locator('.nav-count')).toHaveText('2');
  await page.goto('/inbox.html');
  await expect(page.locator('#item-title')).toHaveValue('Demander des devis');
  await page.goto('/lists.html?tab=done');
  await expect(page.getByText('✓ Trier les cartons')).toBeVisible(); // l'historique est gardé
});

test('tout supprimer : le projet et toutes ses actions, terminées comprises ; annuler les ramène', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => addNextAction('Sans rapport'));
  const dlg = await openDelete(page);
  await dlg.getByText('Tout supprimer (3 éléments)').click();
  await dlg.getByRole('button', { name: 'Supprimer le projet' }).click();
  await expect(page.locator('.toast')).toContainText('Projet et 3 éléments supprimés');
  expect(await page.evaluate(() => getItems().map((i) => i.title))).toEqual(['Sans rapport']);
  await page.locator('.toast-undo').click();
  await expect(page.locator('[data-project] strong', { hasText: 'Déménagement' })).toBeVisible();
  expect(await page.evaluate(() => [getProjects().length, getItems().length])).toEqual([1, 4]);
});

test('projet sans action : simple confirmation, sans choix', async ({ page }) => {
  await page.evaluate(() => { const p = addProject('Vide'); updateProject(p.id, { status: 'someday' }); });
  await page.goto('/projects.html');
  await page.getByRole('button', { name: 'Supprimer le projet Vide' }).click(); // un projet « un jour » se supprime aussi
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('ne contient aucune action');
  await expect(dlg.getByRole('radio')).toHaveCount(0);
  await dlg.getByRole('button', { name: 'Supprimer le projet' }).click();
  await expect(page.locator('.toast')).toContainText('Projet supprimé');
  expect(await page.evaluate(() => getProjects().length)).toBe(0);
});

test('un projet qui n’a que des actions terminées : « boîte » est indisponible', async ({ page }) => {
  await page.evaluate(() => { const p = addProject('Presque fini'); const a = addNextAction('Seule', { projectId: p.id }); completeAction(a.id); });
  const dlg = await openDelete(page, 'Presque fini');
  await expect(dlg).toContainText('0 action en cours, 1 terminée');
  await expect(dlg.getByRole('radio', { name: /Renvoyer 0 action en cours/ })).toBeDisabled();
});

test('projets terminés : section dépliable, rouvrir, supprimer', async ({ page }) => {
  await seed(page);
  await page.goto('/projects.html');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Terminer le projet' }).click();
  await expect(page.getByText('Aucun projet actif')).toBeVisible();

  const summary = page.getByText('Projets terminés (1)');
  await expect(summary).toBeVisible();
  await summary.click();
  const card = page.locator('#done-projects [data-project]', { hasText: 'Déménagement' });
  await expect(card).toContainText('Terminé le');
  await card.getByRole('button', { name: 'Rouvrir' }).click();
  await expect(page.locator('.toast')).toContainText('Projet rouvert');
  await expect(page.locator('[data-project] strong', { hasText: 'Déménagement' })).toBeVisible();
  await expect(page.getByText('Projets terminés')).toHaveCount(0);

  // On le re-termine puis on le supprime depuis la section.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Terminer le projet' }).click();
  await expect(page.locator('#done-projects')).toHaveAttribute('open', ''); // restée ouverte : inutile de la rouvrir
  await page.locator('#done-projects').getByRole('button', { name: 'Supprimer le projet Déménagement' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer le projet' }).click();
  await expect(page.getByText('Projets terminés')).toHaveCount(0);
  expect(await page.evaluate(() => getProjects().length)).toBe(0);
});

test('la section des projets terminés reste ouverte pendant qu’on y travaille', async ({ page }) => {
  await page.evaluate(() => { for (const t of ['Un', 'Deux']) { const p = addProject(t); updateProject(p.id, { status: 'done', doneAt: todayISO() }); } });
  await page.goto('/projects.html');
  await page.getByText('Projets terminés (2)').click();
  await page.locator('#done-projects [data-project]', { hasText: 'Un' }).getByRole('button', { name: 'Rouvrir' }).click();
  await expect(page.locator('#done-projects')).toHaveAttribute('open', '');
});

test('supprimer un projet à cycle : le modèle reste, les étapes détachées sont des actions ordinaires', async ({ page }) => {
  await page.goto('/templates.html');
  await page.locator('[data-template]', { hasText: 'Enseignement continu' }).getByRole('button', { name: 'Démarrer' }).click();
  await page.getByRole('dialog').getByLabel('Nom du projet').fill('Sciences — partie 1');
  await page.getByRole('button', { name: 'Démarrer', exact: true }).last().click();
  await expect(page.locator('[data-project]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Reçu : Recevoir l’audio' }).click();

  await page.getByRole('button', { name: 'Supprimer le projet Sciences — partie 1' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Son cycle (partie 1, tour 1) est supprimé avec lui ; le modèle reste disponible');
  await dlg.getByRole('button', { name: 'Supprimer le projet' }).click();
  await expect(page.getByText('Aucun projet actif')).toBeVisible();

  await page.goto('/templates.html');
  await expect(page.locator('[data-template]', { hasText: 'Enseignement continu' })).toBeVisible();
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Terminer : Écouter l’audio' }).click(); // aucune question, aucun cycle
  await expect(page.locator('.toast')).toHaveText(/Terminé ✓Annuler|Terminé ✓/);
  expect(await page.evaluate(() => getItems().find((i) => i.title === 'Écouter l’audio').status)).toBe('done');
});
