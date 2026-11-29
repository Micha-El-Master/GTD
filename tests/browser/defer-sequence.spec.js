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

const inDays = (page, n) => page.evaluate((d) => addDaysISO(todayISO(), d), n);
const dlg = (page) => page.getByRole('dialog');

// --- Date de début ---------------------------------------------------------------------------------------

test('différer une action : cachée des actions et de « Maintenant », visible dans « À venir »', async ({ page }) => {
  await page.evaluate(() => { addNextAction('Préparer la déclaration'); addNextAction('Autre action'); });
  const tomorrow = await inDays(page, 1);
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Modifier : Préparer la déclaration' }).click();
  await dlg(page).getByLabel('Pas avant le', { exact: false }).fill(tomorrow);
  await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();

  await expect(page.locator('ul.list').first().locator('.title', { hasText: 'Préparer la déclaration' })).toHaveCount(0);
  await expect(page.locator('ul.list').first().locator('.title', { hasText: 'Autre action' })).toBeVisible();
  await page.getByText('À venir (1)').click();
  const deferred = page.locator('#deferred-panel li');
  await expect(deferred).toContainText('Préparer la déclaration');
  await expect(deferred).toContainText('dès le');

  await page.goto('/index.html');
  await expect(page.locator('#now').getByText('Préparer la déclaration')).toHaveCount(0);
  await expect(page.locator('#now').getByText('Autre action')).toBeVisible();
  await expect(page.locator('.tile', { hasText: 'Actions suivantes' }).locator('.n')).toHaveText('1');
});

test('une action différée devient disponible le jour de sa date', async ({ page }) => {
  await page.evaluate(() => addNextAction('Demain', { startDate: addDaysISO(todayISO(), 1) }));
  await page.goto('/actions.html');
  await expect(page.getByText('Aucune action disponible maintenant')).toBeVisible();
  // Le lendemain : sa date de début est celle du jour.
  await page.evaluate(() => saveItems(getItems().map((i) => ({ ...i, startDate: todayISO() }))));
  await page.goto('/actions.html');
  await expect(page.locator('.title', { hasText: 'Demain' })).toBeVisible();
  await expect(page.getByText('À venir')).toHaveCount(0);
});

test('« Disponible maintenant » lève le report, et on peut annuler', async ({ page }) => {
  await page.evaluate(() => addNextAction('En attendant', { startDate: addDaysISO(todayISO(), 10) }));
  await page.goto('/actions.html');
  await page.getByText('À venir (1)').click();
  await page.getByRole('button', { name: 'Disponible maintenant' }).click();
  await expect(page.locator('ul.list').first().locator('.title', { hasText: 'En attendant' })).toBeVisible();
  await expect(page.getByText('À venir')).toHaveCount(0);
  await page.locator('.toast-undo').click();
  await expect(page.getByText('Aucune action disponible maintenant')).toBeVisible();
});

test('une date de début après l’échéance est refusée avec un message clair', async ({ page }) => {
  await page.evaluate(() => addNextAction('À rendre', { dueDate: addDaysISO(todayISO(), 3) }));
  const late = await inDays(page, 6);
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Modifier : À rendre' }).click();
  await dlg(page).getByLabel('Pas avant le', { exact: false }).fill(late);
  await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('#sheet-msg')).toContainText('avant l’échéance');
  await expect(dlg(page)).toBeVisible();
  expect(await page.evaluate(() => getItems()[0].startDate)).toBeNull();
});

test('clarification : « disponible à partir du » diffère l’action', async ({ page }) => {
  await page.evaluate(() => captureItem('Rappeler le garage'));
  const start = await inDays(page, 7);
  await page.goto('/inbox.html');
  await page.getByRole('button', { name: 'Oui, il faut agir' }).click();
  await page.getByRole('button', { name: 'Non, une seule action' }).click();
  await page.getByRole('button', { name: 'Non, plus long' }).click();
  await page.getByRole('button', { name: 'Oui, c’est à moi' }).click();
  await page.getByLabel('Disponible à partir du (facultatif)').fill(start);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.goto('/actions.html');
  await expect(page.getByText('Aucune action disponible maintenant')).toBeVisible();
  await page.getByText('À venir (1)').click();
  await expect(page.locator('#deferred-panel')).toContainText('Rappeler le garage');
});

test('une action différée d’un projet : le projet n’est pas « bloqué » et affiche la date', async ({ page }) => {
  await page.evaluate(() => { const p = addProject('Jardin'); addNextAction('Semer', { projectId: p.id, startDate: addDaysISO(todayISO(), 20) }); });
  await page.goto('/projects.html');
  await expect(page.getByText('Bloqué')).toHaveCount(0);
  await expect(page.locator('[data-project]', { hasText: 'Jardin' })).toContainText('dès le');
});

test('récurrence et report : la suivante garde le même écart de date de début', async ({ page }) => {
  const [due, start] = await page.evaluate(() => [addDaysISO(todayISO(), 1), todayISO()]);
  await page.evaluate(({ due, start }) => {
    const a = addNextAction('Relevé hebdo', { dueDate: due, startDate: start });
    applyItemEdit(a.id, { repeat: { unit: 'week', every: 1 } });
  }, { due, start });
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Terminer : Relevé hebdo' }).click();
  const next = await page.evaluate(() => getItems().find((i) => i.status === 'next'));
  expect(next.startDate > start).toBe(true);
  expect(await page.evaluate(({ s, d }) => daysBetween(s, d), { s: next.startDate, d: next.dueDate })).toBe(1);
  await expect(page.getByText('Aucune action disponible maintenant')).toBeVisible();
});

// --- Projets séquentiels ---------------------------------------------------------------------------------

const sequentialProject = (page, titles = ['Étape A', 'Étape B', 'Étape C']) => page.evaluate((t) => {
  const p = addProject('Rénovation', { sequential: true });
  t.forEach((title) => addNextAction(title, { projectId: p.id }));
  return p.id;
}, titles);

const available = (page) => page.locator('ul.list').first().locator('.title');

test('créer un projet « dans l’ordre » depuis l’interface : une seule action disponible', async ({ page }) => {
  await page.goto('/projects.html');
  await page.getByText('➕ Nouveau projet').click();
  await page.getByLabel('Nom du projet').fill('Cuisine');
  await page.getByLabel('Première action').fill('Mesurer');
  await page.getByLabel('Dans l’ordre', { exact: false }).check();
  await page.getByRole('button', { name: 'Créer le projet' }).click();
  const card = page.locator('[data-project]', { hasText: 'Cuisine' });
  await card.getByPlaceholder('Prochaine action').fill('Commander');
  await card.getByRole('button', { name: 'Ajouter' }).click();
  await card.getByPlaceholder('Prochaine action').fill('Installer');
  await card.getByRole('button', { name: 'Ajouter' }).click();

  await expect(card).toContainText('Dans l’ordre · 1 disponible · 2 à suivre');
  await expect(card.locator('li')).toHaveCount(3);
  await expect(card.locator('li.upcoming')).toHaveCount(2);
  await expect(card.locator('li').first()).toContainText('Mesurer');

  await page.goto('/actions.html');
  await expect(available(page)).toHaveCount(1);
  await expect(available(page)).toHaveText('Mesurer');
});

test('terminer la première débloque la suivante, et le dit', async ({ page }) => {
  await sequentialProject(page);
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Terminer : Étape A' }).click();
  await expect(page.locator('.toast')).toContainText('à suivre : Étape B');
  await expect(available(page)).toHaveText('Étape B');
  await page.locator('.toast-undo').click();
  await expect(available(page)).toHaveText('Étape A');
});

test('« Maintenant » sur l’accueil n’offre que l’action disponible', async ({ page }) => {
  await sequentialProject(page);
  await page.goto('/index.html');
  await expect(page.locator('#now li')).toHaveCount(1);
  await expect(page.locator('#now')).toContainText('Étape A');
});

test('réordonner : monter et descendre changent l’action disponible ; les bouts sont désactivés', async ({ page }) => {
  await sequentialProject(page);
  await page.goto('/projects.html');
  const card = page.locator('[data-project]', { hasText: 'Rénovation' });
  await expect(card.getByRole('button', { name: 'Monter : Étape A' })).toBeDisabled();
  await expect(card.getByRole('button', { name: 'Descendre : Étape C' })).toBeDisabled();
  await card.getByRole('button', { name: 'Monter : Étape C' }).click();
  await card.getByRole('button', { name: 'Monter : Étape C' }).click();
  await expect(card.locator('li').first()).toContainText('Étape C');
  await expect(card.locator('li').first().locator('.check')).toHaveText('1');
  await page.goto('/actions.html');
  await expect(available(page)).toHaveText('Étape C');
  await page.reload(); // l'ordre est enregistré
  await expect(available(page)).toHaveText('Étape C');
});

test('désactiver « dans l’ordre » rend toutes les actions disponibles, le réactiver les masque de nouveau', async ({ page }) => {
  await sequentialProject(page);
  await page.goto('/projects.html');
  await page.getByRole('button', { name: 'Modifier le projet Rénovation' }).click();
  await dlg(page).getByLabel('Dans l’ordre', { exact: false }).uncheck();
  await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
  await page.goto('/actions.html');
  await expect(available(page)).toHaveCount(3);
  await page.goto('/projects.html');
  await page.getByRole('button', { name: 'Modifier le projet Rénovation' }).click();
  await expect(dlg(page).getByLabel('Dans l’ordre', { exact: false })).not.toBeChecked();
  await dlg(page).getByLabel('Dans l’ordre', { exact: false }).check();
  await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
  await page.goto('/actions.html');
  await expect(available(page)).toHaveCount(1);
});

test('une attente en tête bloque la suite, la recevoir la débloque', async ({ page }) => {
  await sequentialProject(page);
  await page.evaluate(() => saveItems(getItems().map((i) => (i.title === 'Étape A' ? { ...i, status: 'waiting', waitingFor: 'Le devis', waitingSince: todayISO() } : i))));
  await page.goto('/actions.html');
  await expect(page.getByText('Aucune action suivante')).toBeVisible();
  await page.goto('/projects.html');
  await expect(page.locator('[data-project]', { hasText: 'Rénovation' })).toContainText('la suite est bloquée');
  await expect(page.getByText('Bloqué : aucune')).toHaveCount(0);
  await page.goto('/lists.html?tab=waiting');
  await page.getByRole('button', { name: 'Reçu / fait' }).click();
  await expect(page.locator('.toast')).toContainText('à suivre : Étape B');
  await page.goto('/actions.html');
  await expect(available(page)).toHaveText('Étape B');
});

test('une première action différée bloque aussi la suite, avec la date affichée', async ({ page }) => {
  await sequentialProject(page);
  await page.evaluate(() => saveItems(getItems().map((i) => (i.title === 'Étape A' ? { ...i, startDate: addDaysISO(todayISO(), 5) } : i))));
  await page.goto('/actions.html');
  await expect(page.getByText('Aucune action disponible maintenant')).toBeVisible();
  await page.goto('/projects.html');
  await expect(page.locator('[data-project]', { hasText: 'Rénovation' })).toContainText('différée jusqu’au');
});

test('terminer une action hors de l’ordre est permis depuis la carte du projet', async ({ page }) => {
  await sequentialProject(page);
  await page.goto('/projects.html');
  const card = page.locator('[data-project]', { hasText: 'Rénovation' });
  await card.getByRole('button', { name: 'Terminer : Étape B' }).click();
  await expect(card.locator('li')).toHaveCount(2);
  await page.goto('/actions.html');
  await expect(available(page)).toHaveText('Étape A');
});

test('supprimer un projet séquentiel en gardant les actions : elles sont toutes disponibles', async ({ page }) => {
  await sequentialProject(page);
  await page.goto('/projects.html');
  await page.getByRole('button', { name: 'Supprimer le projet Rénovation' }).click();
  await dlg(page).getByRole('button', { name: 'Supprimer le projet' }).click();
  await page.goto('/actions.html');
  await expect(available(page)).toHaveCount(3);
});

test('les projets en parallèle ne changent pas', async ({ page }) => {
  await page.evaluate(() => { const p = addProject('Parallèle'); ['X', 'Y'].forEach((t) => addNextAction(t, { projectId: p.id })); });
  await page.goto('/actions.html');
  await expect(available(page)).toHaveCount(2);
  await page.goto('/projects.html');
  await expect(page.locator('[data-project]', { hasText: 'Parallèle' }).getByRole('button', { name: /Monter/ })).toHaveCount(0);
  await expect(page.locator('li.upcoming')).toHaveCount(0);
});
