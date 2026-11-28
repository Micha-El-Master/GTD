const { test, expect } = require('@playwright/test');
const fs = require('fs');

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

const mine = (page, name = 'Enseignement continu') => page.locator('[data-template]', { hasText: name });
const lib = (page) => page.locator('[data-lib]', { hasText: 'Enseignement continu' });

// --- Bibliothèque ------------------------------------------------------------------------------------

test('la bibliothèque présente le modèle fourni, déjà dans vos modèles au premier usage', async ({ page }) => {
  await page.goto('/templates.html');
  await page.getByText('Bibliothèque (1)').click();
  await expect(lib(page)).toContainText('Déjà dans vos modèles');
  await expect(lib(page)).toContainText('Recevoir un audio, l’écouter');
  await expect(lib(page).locator('li')).toHaveCount(7);
  await expect(lib(page).getByRole('button', { name: 'Ajouter une autre copie' })).toBeVisible();
  await expect(lib(page).getByText('Nouveau', { exact: true })).toHaveCount(0);
});

test('supprimer son modèle puis le reprendre depuis la bibliothèque', async ({ page }) => {
  await page.goto('/templates.html');
  page.once('dialog', (d) => d.accept());
  await mine(page).getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByText('Aucun modèle pour l’instant')).toBeVisible();
  await page.goto('/templates.html'); // il ne revient pas tout seul
  await expect(page.getByText('Aucun modèle pour l’instant')).toBeVisible();

  await page.getByText('Bibliothèque (1)').click();
  await expect(lib(page)).not.toContainText('Déjà dans vos modèles');
  await lib(page).getByRole('button', { name: 'Ajouter à mes modèles' }).click();
  await expect(page.locator('.toast')).toContainText('Ajouté à vos modèles');
  await expect(mine(page)).toBeVisible();
  await expect(page.locator('#library')).toHaveAttribute('open', ''); // restée ouverte
  await expect(lib(page)).toContainText('Déjà dans vos modèles');
});

test('la copie ajoutée est indépendante : la renommer ne change pas la bibliothèque', async ({ page }) => {
  await page.goto('/templates.html');
  await mine(page).getByRole('button', { name: 'Modifier' }).click();
  await page.getByLabel('Nom du modèle').fill('Mon enseignement');
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await expect(mine(page, 'Mon enseignement')).toBeVisible();
  await page.getByText('Bibliothèque (1)').click();
  await expect(lib(page)).toContainText('Enseignement continu'); // la bibliothèque garde son nom
  await expect(lib(page)).toContainText('Déjà dans vos modèles'); // et reconnaît la copie renommée
});

test('un nouveau modèle de la bibliothèque est signalé une fois, sur Projets puis sur la page Modèles', async ({ page }) => {
  // Utilisateur qui n'a jamais vu la bibliothèque et n'a plus le modèle.
  await page.evaluate(() => { saveSettings({ ...getSettings(), templatesSeeded: true, librarySeen: [] }); saveTemplates([]); });
  await page.goto('/projects.html');
  await expect(page.getByRole('link', { name: /Modèles de projet.*1 nouveau/ })).toBeVisible();
  await page.getByRole('link', { name: /Modèles de projet/ }).click();
  await expect(page.locator('#library')).toHaveAttribute('open', ''); // ouverte d'elle-même
  await expect(lib(page).getByText('Nouveau', { exact: true })).toBeVisible();
  await expect(page.getByText('· 1 nouveau')).toBeVisible();
  // Vu une fois : plus signalé ensuite.
  await page.goto('/templates.html');
  await expect(page.getByText('Nouveau', { exact: true })).toHaveCount(0);
  await expect(page.locator('#library')).not.toHaveAttribute('open', '');
  await page.goto('/projects.html');
  await expect(page.getByRole('link', { name: /Modèles de projet/ })).not.toContainText('nouveau');
});

test('quelqu’un qui avait déjà le modèle d’avant la bibliothèque ne voit rien de « nouveau »', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.removeItem('gtd_settings');
    localStorage.setItem('gtd_settings', JSON.stringify({ templatesSeeded: true }));
    saveTemplates([{ id: 't1', createdAt: '2026-11-01T00:00:00.000Z', name: 'Enseignement continu', steps: [{ title: 'A', kind: 'action', waitingFor: null, ask: null }], timer: null }]);
  });
  await page.goto('/projects.html');
  await expect(page.getByRole('link', { name: /Modèles de projet/ })).not.toContainText('nouveau');
  await page.goto('/templates.html');
  await page.getByText('Bibliothèque (1)').click();
  await expect(lib(page)).toContainText('Déjà dans vos modèles');
});

// --- Dupliquer ---------------------------------------------------------------------------------------

test('dupliquer : l’éditeur s’ouvre sur une copie ; l’enregistrer crée un second modèle, l’original est intact', async ({ page }) => {
  await page.goto('/templates.html');
  await mine(page).getByRole('button', { name: 'Dupliquer' }).click();
  await expect(page.getByLabel('Nom du modèle')).toHaveValue('Copie de Enseignement continu');
  await expect(page.locator('[data-step-card]')).toHaveCount(7);
  await page.getByLabel('Nom du modèle').fill('Mon cours de maths');
  await page.locator('#t-1').fill('Écouter deux fois l’audio');
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();

  await expect(page.locator('[data-template]')).toHaveCount(2);
  await expect(mine(page, 'Mon cours de maths')).toContainText('Écouter deux fois l’audio');
  await expect(mine(page, 'Enseignement continu')).toContainText('Écouter l’audio');
  await expect(mine(page, 'Enseignement continu')).not.toContainText('deux fois');
  // La copie garde les questions, les renvois et le délai.
  const copy = await page.evaluate(() => getTemplates().find((t) => t.name === 'Mon cours de maths'));
  expect(copy.timer).toEqual({ from: 0, to: 3, days: 3 });
  expect(copy.steps[3].ask.options.map((o) => o.goto)).toEqual([0, 4]);
  expect(copy.libraryKey).toBeUndefined();
});

test('dupliquer puis annuler : rien n’est créé', async ({ page }) => {
  await page.goto('/templates.html');
  await mine(page).getByRole('button', { name: 'Dupliquer' }).click();
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.locator('[data-template]')).toHaveCount(1);
});

// --- Partager et importer ----------------------------------------------------------------------------

test('partager : un code court et un fichier qui ne contiennent que le modèle', async ({ page }) => {
  await page.goto('/templates.html');
  await mine(page).getByRole('button', { name: 'Partager' }).click();
  const dlg = page.getByRole('dialog');
  const box = dlg.getByLabel('Code du modèle');
  await expect(box).toHaveValue(/^GTDM1:/);
  expect((await box.inputValue()).length).toBeLessThan(2000);
  await dlg.getByRole('button', { name: 'Copier le code' }).click();
  await expect(page.locator('#sheet-msg')).toContainText(/Code copié|Copiez le code/);

  const [download] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Télécharger le fichier' }).click()]);
  expect(download.suggestedFilename()).toBe('enseignement-continu.gtd-modele.json');
  const data = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  expect(data).toMatchObject({ app: 'GTD', kind: 'template', schemaVersion: 1 });
  expect(data.template.name).toBe('Enseignement continu');
  expect(JSON.stringify(data)).not.toMatch(/"id"|createdAt|libraryKey/);
  await dlg.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('importer par code : aperçu, confirmation, puis le modèle est utilisable', async ({ page }) => {
  await page.goto('/templates.html');
  await mine(page).getByRole('button', { name: 'Partager' }).click();
  await expect(page.getByRole('dialog').getByLabel('Code du modèle')).toHaveValue(/^GTDM1:/); // le code est généré de façon asynchrone
  const code = await page.getByRole('dialog').getByLabel('Code du modèle').inputValue();
  await page.keyboard.press('Escape');
  // Un autre utilisateur n'a aucun modèle.
  await page.evaluate(() => saveTemplates([]));
  await page.reload();
  await page.getByRole('button', { name: '📥 Importer un modèle' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Collez le code d’un modèle').fill(`  ${code.replace(/(.{50})/g, '$1\n')}  `);
  await dlg.getByRole('button', { name: 'Lire le modèle' }).click();
  await expect(dlg.locator('#imp-preview')).toContainText('Enseignement continu');
  await expect(dlg.locator('#imp-preview')).toContainText('7 étapes');
  await expect(dlg.locator('#imp-preview')).toContainText('délai de 3 jours');
  expect(await page.evaluate(() => getTemplates().length)).toBe(0); // rien avant confirmation
  await dlg.getByRole('button', { name: 'Ajouter à mes modèles' }).click();
  await expect(page.locator('.toast')).toContainText('Modèle importé');
  await expect(mine(page)).toBeVisible();

  await mine(page).getByRole('button', { name: 'Démarrer' }).click();
  await page.getByRole('dialog').getByLabel('Nom du projet').fill('Importé');
  await page.getByRole('button', { name: 'Démarrer', exact: true }).last().click();
  await expect(page.getByText('étape 1/7 : Recevoir l’audio')).toBeVisible();
});

test('importer par fichier', async ({ page }) => {
  const file = { app: 'GTD', kind: 'template', schemaVersion: 1, template: { name: 'Lecture', steps: [{ title: 'Lire', kind: 'action' }, { title: 'Résumer', kind: 'action' }], timer: null } };
  await page.goto('/templates.html');
  await page.getByRole('button', { name: '📥 Importer un modèle' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('… ou choisissez un fichier').setInputFiles({ name: 'lecture.gtd-modele.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(dlg.getByLabel('Collez le code d’un modèle')).toHaveValue(/"kind":"template"/);
  await dlg.getByRole('button', { name: 'Lire le modèle' }).click();
  await expect(dlg.locator('#imp-preview')).toContainText('Lecture');
  await expect(dlg.locator('#imp-preview')).toContainText('2 étapes');
  await dlg.getByRole('button', { name: 'Ajouter à mes modèles' }).click();
  await expect(mine(page, 'Lecture')).toBeVisible();
  expect(await page.evaluate(() => getTemplates().length)).toBe(2);
});

test('importer un texte qui n’est pas un modèle : message clair, rien d’ajouté', async ({ page }) => {
  await page.goto('/templates.html');
  await page.getByRole('button', { name: '📥 Importer un modèle' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: 'Lire le modèle' }).click();
  await expect(page.locator('#sheet-msg')).toContainText('Collez un code ou choisissez un fichier');
  await dlg.getByLabel('Collez le code d’un modèle').fill('bonjour tout le monde');
  await dlg.getByRole('button', { name: 'Lire le modèle' }).click();
  await expect(page.locator('#sheet-msg')).toContainText('pas un modèle GTD');
  await dlg.getByLabel('Collez le code d’un modèle').fill('GTDM1:AAAA');
  await dlg.getByRole('button', { name: 'Lire le modèle' }).click();
  await expect(page.locator('#sheet-msg')).toContainText('Code invalide');
  await dlg.getByLabel('Collez le code d’un modèle').fill(JSON.stringify({ app: 'GTD', kind: 'template', schemaVersion: 1, template: { name: 'Cassé', steps: [] } }));
  await dlg.getByRole('button', { name: 'Lire le modèle' }).click();
  await expect(page.locator('#sheet-msg')).toContainText('au moins une étape');
  expect(await page.evaluate(() => getTemplates().length)).toBe(1);
});

test('modifier le texte après l’aperçu annule l’aperçu', async ({ page }) => {
  const ok = JSON.stringify({ app: 'GTD', kind: 'template', schemaVersion: 1, template: { name: 'Court', steps: [{ title: 'A', kind: 'action' }], timer: null } });
  await page.goto('/templates.html');
  await page.getByRole('button', { name: '📥 Importer un modèle' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Collez le code d’un modèle').fill(ok);
  await dlg.getByRole('button', { name: 'Lire le modèle' }).click();
  await expect(dlg.getByRole('button', { name: 'Ajouter à mes modèles' })).toBeVisible();
  await dlg.getByLabel('Collez le code d’un modèle').fill(ok + ' ');
  await expect(dlg.getByRole('button', { name: 'Lire le modèle' })).toBeVisible();
  await expect(dlg.locator('#imp-preview')).toBeEmpty();
});

test('un fichier piégé ne peut ni imposer un identifiant ni se faire passer pour la bibliothèque', async ({ page }) => {
  const hostile = { app: 'GTD', kind: 'template', schemaVersion: 1, template: { id: 'pirate', libraryKey: 'enseignement-continu', createdAt: '1999-01-01', name: 'Piégé', steps: [{ title: 'Étape', kind: 'action', onclick: 'alert(1)' }], timer: null } };
  await page.evaluate(() => { saveSettings({ ...getSettings(), templatesSeeded: true, librarySeen: ['enseignement-continu'] }); saveTemplates([]); });
  await page.goto('/templates.html');
  await page.getByRole('button', { name: '📥 Importer un modèle' }).click();
  await page.getByRole('dialog').getByLabel('Collez le code d’un modèle').fill(JSON.stringify(hostile));
  await page.getByRole('dialog').getByRole('button', { name: 'Lire le modèle' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Ajouter à mes modèles' }).click();
  const t = await page.evaluate(() => getTemplates().find((x) => x.name === 'Piégé'));
  expect(t).toBeTruthy();
  expect(t.id).not.toBe('pirate');
  expect(t.libraryKey).toBeUndefined();
  expect(t.createdAt).not.toBe('1999-01-01');
  expect(t.steps[0].onclick).toBeUndefined();
});

test('les cartes de modèles et la bibliothèque ne débordent pas de l’écran', async ({ page }) => {
  await page.goto('/templates.html');
  await page.getByText('Bibliothèque (1)').click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
