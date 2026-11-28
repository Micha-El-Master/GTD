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

const startTeaching = async (page, name = 'Sciences — partie 1') => {
  await page.goto('/templates.html');
  await page.locator('[data-template]', { hasText: 'Enseignement continu' }).getByRole('button', { name: 'Démarrer' }).click();
  await page.getByRole('dialog').getByLabel('Nom du projet').fill(name);
  await page.getByRole('button', { name: 'Démarrer', exact: true }).last().click();
  await expect(page).toHaveURL(/projects\.html/);
  await expect(page.locator('[data-project]').first()).toBeVisible(); // la page et ses scripts sont chargés
};

const doAction = async (page, title) => {
  await page.goto('/actions.html');
  await page.getByRole('button', { name: `Terminer : ${title}` }).click();
};

test('le modèle « Enseignement continu » est fourni et décrit votre cycle', async ({ page }) => {
  await page.goto('/templates.html');
  const card = page.locator('[data-template]', { hasText: 'Enseignement continu' });
  await expect(card).toBeVisible();
  await expect(card.getByText('7 étapes')).toBeVisible();
  await expect(card.getByText('délai de 3 jours de l’étape 1 à l’étape 4')).toBeVisible();
  await expect(card.locator('li')).toHaveCount(7);
  await expect(card.locator('li').first()).toContainText('⏳ Recevoir l’audio');
  await expect(card.locator('li').nth(3)).toContainText('❓');
});

test('démarrer un cycle : la première étape est une attente, le projet affiche son état', async ({ page }) => {
  await startTeaching(page);
  await expect(page.locator('[data-project] strong', { hasText: 'Sciences — partie 1' })).toBeVisible();
  await expect(page.getByText('Partie 1 · tour 1')).toBeVisible();
  await expect(page.getByText('étape 1/7 : Recevoir l’audio')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reçu : Recevoir l’audio' })).toBeVisible();
  await page.goto('/lists.html?tab=waiting');
  await expect(page.getByText('Recevoir l’audio')).toBeVisible();
  await expect(page.getByText('l’audio de l’enseignement')).toBeVisible();
});

test('recevoir l’audio démarre le délai de 3 jours sur écouter, noter et résumer', async ({ page }) => {
  await startTeaching(page);
  const today = await page.evaluate(() => todayISO());
  const deadline = await page.evaluate((d) => addDaysISO(d, 3), today);
  await page.getByRole('button', { name: 'Reçu : Recevoir l’audio' }).click();
  await expect(page.locator('.toast')).toContainText('étape suivante : Écouter l’audio');
  await expect(page.locator('.toast')).toContainText('avant le');
  await expect(page.getByText('À rendre avant le')).toBeVisible();
  await expect(page.getByText('3 jours restants')).toBeVisible();
  expect(await page.evaluate(() => getProjects()[0].flow.deadline)).toBe(deadline);

  await page.goto('/actions.html');
  const row = page.locator('li', { hasText: 'Écouter l’audio' });
  await expect(row.getByText('⏱ J-3')).toBeVisible();
  expect(await page.evaluate(() => getItems().find((i) => i.status === 'next').dueDate)).toBe(deadline);
  await page.goto('/index.html'); // l'étape est aussi dans « Maintenant »
  await expect(page.locator('#now').getByText('Écouter l’audio')).toBeVisible();
});

test('terminer le résumé pose la question ; « même partie » relance un tour et compte le délai respecté', async ({ page }) => {
  await startTeaching(page);
  await page.getByRole('button', { name: 'Reçu : Recevoir l’audio' }).click();
  await doAction(page, 'Écouter l’audio');
  await expect(page.locator('.title', { hasText: 'Prendre des notes' })).toBeVisible();
  await page.getByRole('button', { name: 'Terminer : Prendre des notes' }).click();
  await page.getByRole('button', { name: 'Terminer : Faire le résumé et l’envoyer' }).click();

  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Continue-t-on avec la même partie de l’enseignement ?');
  await expect(dlg.getByRole('radio')).toHaveCount(2);
  expect(await page.evaluate(() => getItems().find((i) => i.title.startsWith('Faire le résumé')).status)).toBe('next'); // pas encore terminé
  await dlg.getByRole('button', { name: 'Valider' }).click(); // 1ʳᵉ réponse : même partie

  await expect(page.locator('.toast')).toContainText('j’attends : Recevoir l’audio');
  await page.goto('/projects.html');
  await expect(page.getByText('Partie 1 · tour 2')).toBeVisible();
  await expect(page.getByText('Délai de 3 jours respecté : 1 tour sur 1')).toBeVisible();
  await expect(page.getByText('À rendre avant')).toHaveCount(0); // le délai est arrêté
});

test('annuler la question : fermer la feuille ne termine rien', async ({ page }) => {
  await startTeaching(page);
  await page.evaluate(() => { for (let i = 0; i < 3; i++) completeAction(getItems().find((x) => x.status === 'next' || x.status === 'waiting').id); });
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Terminer : Faire le résumé et l’envoyer' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Faire le résumé et l’envoyer')).toBeVisible();
  expect(await page.evaluate(() => getProjects()[0].flow.step)).toBe(3);
});

test('annuler après la réponse : l’étape revient telle qu’elle était, délai compris', async ({ page }) => {
  await startTeaching(page);
  await page.evaluate(() => { for (let i = 0; i < 3; i++) completeAction(getItems().find((x) => x.status === 'next' || x.status === 'waiting').id); });
  const before = await page.evaluate(() => getProjects()[0].flow.deadline);
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Terminer : Faire le résumé et l’envoyer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Valider' }).click();
  await page.locator('.toast-undo').click();
  expect(await page.evaluate(() => [getProjects()[0].flow.step, getProjects()[0].flow.deadline, getProjects()[0].flow.cycles.length])).toEqual([3, before, 0]);
  await expect(page.getByText('Faire le résumé et l’envoyer')).toBeVisible();
});

test('partie terminée → test → résultats avec note → nouvelle partie', async ({ page }) => {
  await startTeaching(page);
  await page.evaluate(() => { for (let i = 0; i < 3; i++) completeAction(getItems().find((x) => x.status === 'next' || x.status === 'waiting').id); });
  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Terminer : Faire le résumé et l’envoyer' }).click();
  await page.getByRole('dialog').getByText('Non, la partie est terminée : je prépare le test').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Valider' }).click();

  await expect(page.locator('.title', { hasText: 'Me préparer au test' })).toBeVisible();
  await expect(page.locator('li', { hasText: 'Me préparer au test' }).getByText('⏱')).toHaveCount(0); // plus de délai
  await page.getByRole('button', { name: 'Terminer : Me préparer au test' }).click();
  await page.getByRole('button', { name: 'Terminer : Passer le test' }).click();

  await page.goto('/lists.html?tab=waiting');
  await expect(page.getByText('les résultats du test')).toBeVisible();
  await page.getByRole('button', { name: 'Reçu / fait' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Les résultats sont-ils bons ?');
  await dlg.getByLabel('Note obtenue (facultatif)').fill('16/20');
  await dlg.getByText('Oui : partie suivante').click();
  await dlg.getByRole('button', { name: 'Valider' }).click();

  await page.goto('/projects.html');
  await expect(page.getByText('Partie 2 · tour 1')).toBeVisible();
  await expect(page.getByText('Résultats : partie 1 : 16/20')).toBeVisible();
  await expect(page.getByText('étape 1/7 : Recevoir l’audio')).toBeVisible();
});

test('mauvais résultats : on se prépare à nouveau, la note est gardée', async ({ page }) => {
  await startTeaching(page);
  await page.evaluate(() => {
    const done = () => completeAction(getItems().find((x) => x.status === 'next' || x.status === 'waiting').id, { option: 1 });
    for (let i = 0; i < 3; i++) completeAction(getItems().find((x) => x.status === 'next' || x.status === 'waiting').id);
    done(); // partie terminée
    completeAction(getItems().find((x) => x.status === 'next').id);
    completeAction(getItems().find((x) => x.status === 'next').id);
  });
  await page.goto('/lists.html?tab=waiting');
  await page.getByRole('button', { name: 'Reçu / fait' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Note obtenue (facultatif)').fill('9/20');
  await dlg.getByText('Non : me préparer à nouveau').click();
  await dlg.getByRole('button', { name: 'Valider' }).click();
  await page.goto('/projects.html');
  await expect(page.getByText('Partie 1 · tour 1')).toBeVisible();
  await expect(page.getByText('étape 5/7 : Me préparer au test')).toBeVisible();
  await expect(page.getByText('partie 1 : 9/20')).toBeVisible();
});

test('délai dépassé : l’étape est signalée comme échue partout', async ({ page }) => {
  await startTeaching(page);
  await page.evaluate(() => {
    completeAction(getItems()[0].id);
    const past = addDaysISO(todayISO(), -2);
    const projects = getProjects();
    projects[0].flow.deadline = past;
    saveProjects(projects);
    saveItems(getItems().map((i) => (i.status === 'next' ? { ...i, dueDate: past } : i)));
  });
  await page.goto('/actions.html');
  await expect(page.locator('li.overdue', { hasText: 'Écouter l’audio' })).toBeVisible();
  await expect(page.getByText('échu le')).toBeVisible();
  await page.goto('/projects.html');
  await expect(page.getByText('en retard de 2 jours')).toBeVisible();
  await page.goto('/index.html');
  await expect(page.getByText('1 échéance dépassée')).toBeVisible();
});

test('étape supprimée par erreur : « Reprendre le cycle » la recrée', async ({ page }) => {
  await startTeaching(page);
  await page.evaluate(() => { completeAction(getItems()[0].id); removeItem(getItems().find((i) => i.status === 'next').id); });
  await page.goto('/projects.html');
  await expect(page.getByText('Bloqué')).toBeVisible();
  await page.getByRole('button', { name: 'Reprendre le cycle à l’étape en cours' }).click();
  await expect(page.locator('.title', { hasText: 'Écouter l’audio' })).toBeVisible();
  await expect(page.getByText('Bloqué')).toHaveCount(0);
});

test('l’attente d’un cycle se termine aussi depuis la carte du projet', async ({ page }) => {
  await startTeaching(page);
  await page.getByRole('button', { name: 'Reçu : Recevoir l’audio' }).click();
  await expect(page.getByText('étape 2/7 : Écouter l’audio')).toBeVisible();
});

// --- Éditeur de modèles ----------------------------------------------------------------------------

test('créer un modèle simple avec une question qui mène à la fin du projet', async ({ page }) => {
  await page.goto('/templates.html');
  await page.getByRole('button', { name: '➕ Nouveau modèle' }).click();
  await page.getByLabel('Nom du modèle').fill('Lecture');
  await page.getByLabel('Ce qu’il faut faire').fill('Lire le chapitre');
  await page.getByRole('button', { name: '➕ Ajouter une étape' }).click();
  await page.locator('#t-1').fill('Rédiger la fiche');
  await page.locator('input[data-f="hasAsk"]').nth(1).check();
  await page.locator('#q-1').fill('Relire le chapitre ?');
  await page.locator('#o-1-0').fill('Oui, encore une fois');
  await page.locator('#g-1-0').selectOption({ label: 'Étape 1 — Lire le chapitre' });
  await page.locator('#c-1-0').selectOption('round');
  await page.locator('#o-1-1').fill('Non, terminé');
  await page.locator('#g-1-1').selectOption('end');
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();

  const card = page.locator('[data-template]', { hasText: 'Lecture' });
  await expect(card).toBeVisible();
  await expect(card.getByText('2 étapes')).toBeVisible();
  await card.getByRole('button', { name: 'Démarrer' }).click();
  await page.getByRole('dialog').getByLabel('Nom du projet').fill('Chapitre 3');
  await page.getByRole('button', { name: 'Démarrer', exact: true }).last().click();
  await expect(page.getByText('étape 1/2 : Lire le chapitre')).toBeVisible();

  await page.goto('/actions.html');
  await page.getByRole('button', { name: 'Terminer : Lire le chapitre' }).click();
  await page.getByRole('button', { name: 'Terminer : Rédiger la fiche' }).click();
  await page.getByRole('dialog').getByText('Non, terminé').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Valider' }).click();
  await expect(page.locator('.toast')).toContainText('Projet terminé');
  await page.goto('/projects.html');
  await expect(page.getByText('Aucun projet actif')).toBeVisible();
});

test('éditeur : une question incomplète est refusée avec un message précis, rien n’est enregistré', async ({ page }) => {
  await page.goto('/templates.html');
  await page.getByRole('button', { name: '➕ Nouveau modèle' }).click();
  await page.getByLabel('Nom du modèle').fill('Incomplet');
  await page.getByLabel('Ce qu’il faut faire').fill('Une étape');
  await page.locator('input[data-f="hasAsk"]').check();
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await expect(page.locator('[data-editor] [role=alert]')).toContainText('la question est vide');
  await page.locator('#q-0').fill('Et maintenant ?');
  await page.locator('#o-0-0').fill('Oui');
  await page.locator('#o-0-1').fill('Non');
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await expect(page.locator('[data-editor] [role=alert]')).toContainText('mène à une étape qui n’existe pas');
  expect(await page.evaluate(() => getTemplates().filter((t) => t.name === 'Incomplet').length)).toBe(0);
});

test('éditeur : supprimer une étape fait suivre les renvois et le délai', async ({ page }) => {
  await page.goto('/templates.html');
  await page.locator('[data-template]', { hasText: 'Enseignement continu' }).getByRole('button', { name: 'Modifier' }).click();
  // Étape 3 = « Prendre des notes » : on la supprime.
  await page.getByRole('button', { name: 'Supprimer l’étape 3' }).click();
  await expect(page.locator('[data-step-card]')).toHaveCount(6);
  // La question de l'ancienne étape 4 (devenue 3) mène toujours à « Me préparer au test » (devenue 4) et à la 1ʳᵉ étape.
  await expect(page.locator('#g-2-1 option:checked')).toHaveText('Étape 4 — Me préparer au test');
  await expect(page.locator('#g-2-0 option:checked')).toHaveText('Étape 1 — Recevoir l’audio');
  // Le délai va maintenant de l'étape 1 à l'étape 3 (le résumé).
  await expect(page.locator('#timer-to option:checked')).toContainText('Étape 3');
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  const t = await page.evaluate(() => getTemplates()[0]);
  expect(t.steps.length).toBe(6);
  expect(t.timer).toEqual({ from: 0, to: 2, days: 3 });
  expect(t.steps[2].ask.options.map((o) => o.goto)).toEqual([0, 3]);
});

test('éditeur : déplacer une étape fait suivre les renvois ; supprimer l’étape visée oblige à rechoisir', async ({ page }) => {
  await page.goto('/templates.html');
  await page.locator('[data-template]', { hasText: 'Enseignement continu' }).getByRole('button', { name: 'Modifier' }).click();
  await page.getByRole('button', { name: 'Descendre l’étape 5' }).click(); // « Me préparer au test » passe en 6
  await expect(page.locator('#g-3-1 option:checked')).toHaveText('Étape 6 — Me préparer au test');
  // On supprime l'étape visée par une réponse : elle devient « à choisir ».
  await page.getByRole('button', { name: 'Supprimer l’étape 6' }).click();
  await expect(page.locator('#g-3-1 option:checked')).toHaveText('— choisir —');
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await expect(page.locator('[data-editor] [role=alert]')).toContainText('mène à une étape qui n’existe pas');
});

test('éditeur : taper un titre puis cliquer directement sur Enregistrer fonctionne', async ({ page }) => {
  await page.goto('/templates.html');
  await page.getByRole('button', { name: '➕ Nouveau modèle' }).click();
  await page.getByLabel('Nom du modèle').fill('Rapide');
  await page.getByLabel('Ce qu’il faut faire').fill('Seule étape');
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click(); // sans quitter le champ avant
  await expect(page.locator('[data-template]', { hasText: 'Rapide' })).toBeVisible();
});

test('supprimer un modèle ne touche pas aux projets déjà démarrés', async ({ page }) => {
  await startTeaching(page);
  await page.goto('/templates.html');
  page.once('dialog', (d) => d.accept());
  await page.locator('[data-template]', { hasText: 'Enseignement continu' }).getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByText('Aucun modèle')).toBeVisible();
  await page.goto('/templates.html'); // il ne revient pas tout seul
  await expect(page.getByText('Aucun modèle')).toBeVisible();
  await page.goto('/projects.html');
  await page.getByRole('button', { name: 'Reçu : Recevoir l’audio' }).click();
  await expect(page.getByText('étape 2/7 : Écouter l’audio')).toBeVisible();
});

test('capturer pendant l’édition d’un modèle ne la réinitialise pas', async ({ page }) => {
  await page.goto('/templates.html');
  await page.getByRole('button', { name: '➕ Nouveau modèle' }).click();
  await page.getByLabel('Nom du modèle').fill('En cours');
  await page.locator('.capture').click();
  await page.getByLabel('Ce qui vous occupe l’esprit').fill('Idée');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Nom du modèle')).toHaveValue('En cours');
});
