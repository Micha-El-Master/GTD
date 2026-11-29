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

// Une semaine bien remplie : de quoi parcourir toutes les étapes.
const seed = (page) => page.evaluate(() => {
  const ago = (n) => addDaysISO(todayISO(), -n);
  captureItem('Idée A');
  captureItem('Idée B');
  addNextAction('Rapport trimestriel', { dueDate: ago(10) });
  addNextAction('Facture à payer', { dueDate: ago(5) });
  addNextAction('Rendez-vous dentiste', { dueDate: ago(3) });
  addNextAction('Courses de la semaine', { dueDate: ago(1) });
  addProject('Cuisine'); // bloqué : aucune action
  const voyage = addProject('Voyage');
  addNextAction('Réserver le vol', { projectId: voyage.id });
  const jardin = addProject('Jardin', { sequential: true });
  addNextAction('Bêcher', { projectId: jardin.id });
  addNextAction('Semer', { projectId: jardin.id });
  const w1 = { ...createItem('Devis plomberie'), status: 'waiting', waitingFor: 'Marie', waitingSince: ago(20) };
  const w2 = { ...createItem('Colis commandé'), status: 'waiting', waitingFor: 'La Poste', waitingSince: ago(2) };
  const s1 = { ...createItem('Apprendre le piano'), status: 'someday', reviewAt: ago(3) };
  const s2 = { ...createItem('Voyage au Japon'), status: 'someday', reviewAt: null };
  saveItems([...getItems(), w1, w2, s1, s2]);
  addHorizonEntry('areas', 'Santé');
});

const stage = (page) => page.locator('#stage');
const next = (page) => page.locator('[data-go-next]').click();
const start = async (page) => {
  await page.goto('/review.html');
  await page.getByRole('link', { name: '▶ Commencer la revue guidée' }).click();
  await expect(stage(page)).toContainText('Revue hebdomadaire');
};
const toStage = async (page, title) => {
  for (let i = 0; i < 9; i++) {
    if (await stage(page).getByRole('heading', { name: title }).count()) return;
    await next(page);
  }
  throw new Error(`étape « ${title} » introuvable`);
};

test('parcours complet : toutes les étapes, un bilan fidèle, la revue est enregistrée', async ({ page }) => {
  await seed(page);
  await start(page);

  // Introduction : le programme du jour.
  const intro = stage(page);
  await expect(intro).toContainText('Au programme aujourd’hui');
  await expect(intro.locator('li', { hasText: 'Boîte de réception' }).locator('.badge')).toHaveText('2');
  await expect(intro.locator('li', { hasText: 'Actions échues' }).locator('.badge')).toHaveText('4');
  await expect(intro.locator('li', { hasText: 'Projets' }).locator('.badge')).toHaveText('3');
  await expect(intro.locator('li', { hasText: 'En attente' }).locator('.badge')).toHaveText('2');
  await expect(intro.locator('li', { hasText: 'Un jour / peut-être' }).locator('.badge')).toHaveText('2');
  await expect(intro.locator('li', { hasText: 'Horizons' }).locator('.badge')).toHaveText('1');
  await expect(page.getByText('Étape 1 sur 9')).toBeVisible();
  await next(page);

  // Rassembler le vrac : une liste collée devient plusieurs idées.
  await expect(stage(page)).toContainText('Rassembler le vrac');
  await page.locator('#g-collect').fill('- Appeler maman\n- Payer le loyer');
  await expect(page.locator('#g-collect-hint')).toHaveText('2 éléments seront créés.');
  await page.getByRole('button', { name: 'Ajouter à la boîte' }).click();
  await expect(page.locator('#g-collect-hint')).toContainText('2 idées ajoutées');
  await expect(page.locator('#g-collect')).toHaveValue('');
  await next(page);

  // Boîte : 4 éléments, avec un lien qui ramène à la revue.
  await expect(stage(page)).toContainText('4 éléments');
  await stage(page).getByRole('link', { name: /Vider la boîte/ }).click();
  await expect(page).toHaveURL(/inbox\.html\?review=1/);
  await page.getByRole('link', { name: '← Retour à la revue' }).click();
  await expect(page).toHaveURL(/review\.html\?guided=1/);
  await expect(stage(page)).toContainText('Boîte de réception'); // on reprend là où on en était
  await next(page);

  // Actions échues : la plus ancienne d'abord.
  await expect(stage(page)).toContainText('1 sur 4');
  await expect(stage(page)).toContainText('Rapport trimestriel');
  await page.getByRole('button', { name: '✓ C’est fait' }).click();
  await expect(stage(page)).toContainText('2 sur 4');
  await expect(stage(page)).toContainText('Facture à payer');
  await page.getByRole('button', { name: 'Reporter d’une semaine' }).click();
  await expect(stage(page)).toContainText('Rendez-vous dentiste');
  await page.getByRole('button', { name: 'Garder tel quel' }).click();
  await expect(stage(page)).toContainText('Courses de la semaine');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Supprimer' }).click();
  await expect(stage(page)).toContainText('Plus d’action échue à revoir');
  expect(await page.evaluate(() => getItems().find((i) => i.title === 'Facture à payer').dueDate === addDaysISO(todayISO(), 7))).toBe(true);
  await expect(page.locator('[data-go-next]')).toHaveText('Étape suivante →');
  await next(page);

  // Projets : le projet bloqué d'abord ; on lui donne une prochaine action.
  await expect(stage(page)).toContainText('1 sur 3');
  await expect(stage(page)).toContainText('Cuisine');
  await expect(stage(page)).toContainText('Bloqué : aucune prochaine action');
  await page.getByLabel('Prochaine action pour Cuisine').fill('Mesurer la pièce');
  await page.getByRole('button', { name: 'Ajouter' }).click();
  await expect(stage(page)).not.toContainText('Bloqué');
  await expect(stage(page)).toContainText('Mesurer la pièce');
  await page.getByRole('button', { name: 'Tout va bien' }).click();
  await expect(stage(page)).toContainText('Jardin');
  await expect(stage(page)).toContainText('dans l’ordre');
  await page.getByRole('button', { name: 'Un jour / peut-être' }).click();
  await expect(stage(page)).toContainText('Voyage');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Terminer le projet' }).click();
  await expect(stage(page)).toContainText('Tous les projets ont été relus');
  await next(page);

  // En attente : la plus ancienne (à relancer) d'abord.
  await expect(stage(page)).toContainText('Devis plomberie');
  await expect(stage(page)).toContainText('à relancer');
  await page.getByRole('button', { name: 'Je l’ai relancé' }).click();
  await expect(stage(page)).toContainText('Colis commandé');
  await page.getByRole('button', { name: 'Reçu / fait' }).click();
  await expect(stage(page)).toContainText('Toutes les attentes ont été relues');
  await next(page);

  // Un jour / peut-être.
  await expect(stage(page)).toContainText('Voyage au Japon');
  await page.getByRole('button', { name: 'Je m’y mets' }).click();
  await expect(stage(page)).toContainText('Apprendre le piano');
  await page.getByRole('button', { name: /Garder \(revoir dans 30 jours\)/ }).click();
  await expect(stage(page)).toContainText('Plus rien à réexaminer');
  await next(page);

  // Horizons.
  await expect(stage(page)).toContainText('Domaines de responsabilité');
  await expect(stage(page)).toContainText('Santé');
  await page.getByRole('button', { name: 'Relu, tout est juste' }).click();
  await expect(stage(page)).toContainText('Tous les horizons ont été relus');
  await next(page);

  // Bilan : fidèle à ce qui s'est passé.
  const bilan = stage(page);
  await expect(bilan).toContainText('Bilan');
  for (const line of ['2 idées capturées', '1 action terminée', '1 échéance reportée', '1 élément supprimé', '2 éléments gardés tels quels', '1 élément remis en action', '1 attente reçue', '1 relance faite', '1 projet relu', '1 prochaine action ajoutée', '1 projet terminé', '1 projet mis de côté', '1 horizon relu']) {
    await expect(bilan.locator('li', { hasText: line }), line).toBeVisible();
  }
  await expect(bilan).toContainText('Il reste : 4 éléments dans la boîte de réception');
  expect(await page.evaluate(() => getReviews().length)).toBe(0);
  await page.getByRole('button', { name: 'Enregistrer la revue' }).click();
  await expect(stage(page)).toContainText('Revue enregistrée');
  await expect(stage(page)).toContainText('première semaine de revue');
  expect(await page.evaluate(() => getReviews())).toEqual([await page.evaluate(() => todayISO())]);

  // Les décisions ont bien été appliquées aux données.
  const state = await page.evaluate(() => ({
    done: getItems().filter((i) => i.status === 'done').map((i) => i.title).sort(),
    projects: getProjects().map((p) => [p.title, p.status]).sort(),
    piano: getItems().find((i) => i.title === 'Apprendre le piano').reviewAt > todayISO(),
    japon: getItems().find((i) => i.title === 'Voyage au Japon').status,
    courses: getItems().some((i) => i.title === 'Courses de la semaine'),
  }));
  expect(state.done).toEqual(expect.arrayContaining(['Rapport trimestriel', 'Colis commandé']));
  expect(state.projects).toEqual([['Cuisine', 'active'], ['Jardin', 'someday'], ['Voyage', 'done']]);
  expect(state.piano).toBe(true);
  expect(state.japon).toBe('next');
  expect(state.courses).toBe(false);
});

test('sans rien à traiter : seulement introduction, collecte et bilan', async ({ page }) => {
  await start(page);
  await expect(page.getByText('Étape 1 sur 3')).toBeVisible();
  await next(page);
  await expect(page.getByText('Étape 2 sur 3')).toBeVisible();
  await next(page);
  await expect(stage(page)).toContainText('Aucune modification pendant cette revue');
  await expect(stage(page)).toContainText('Rien d’urgent ne reste en suspens');
  await expect(page.locator('[data-go-next]')).toHaveCount(0);
});

test('précédent, suivant, et libellé « Passer cette étape » tant qu’il reste des éléments', async ({ page }) => {
  await seed(page);
  await start(page);
  await expect(page.locator('[data-go-prev]')).toHaveCount(0);
  await next(page); // collecte
  await next(page); // boîte
  await next(page); // échues
  await expect(page.locator('[data-go-next]')).toHaveText('Passer cette étape →');
  await page.locator('[data-go-prev]').click();
  await expect(stage(page)).toContainText('Boîte de réception');
  await page.locator('[data-go-prev]').click();
  await expect(stage(page)).toContainText('Rassembler le vrac');
});

test('quitter puis reprendre : la progression est gardée ; recommencer repart de zéro', async ({ page }) => {
  await seed(page);
  await start(page);
  await toStage(page, 'Actions échues');
  await page.getByRole('button', { name: 'Garder tel quel' }).click();
  await page.getByRole('link', { name: 'Quitter la revue guidée' }).click();
  await expect(page).toHaveURL(/review\.html$/);
  await expect(page.getByRole('link', { name: '▶ Reprendre la revue guidée' })).toBeVisible();
  await page.getByRole('link', { name: '▶ Reprendre la revue guidée' }).click();
  await expect(stage(page)).toContainText('Actions échues');
  await expect(stage(page)).toContainText('Facture à payer'); // « Rapport » est resté gardé : on ne le revoit pas
  await expect(stage(page)).toContainText('2 sur 4');
  await page.reload();
  await expect(stage(page)).toContainText('Actions échues'); // même après un rechargement
  await page.getByRole('link', { name: 'Quitter la revue guidée' }).click();
  await page.getByRole('link', { name: 'Recommencer' }).click();
  await expect(stage(page)).toContainText('Revue hebdomadaire');
  await expect(page.getByText('Étape 1 sur 9')).toBeVisible();
});

test('annuler une décision : l’élément revient dans la file et le bilan se corrige', async ({ page }) => {
  await seed(page);
  await start(page);
  await toStage(page, 'Actions échues');
  await page.getByRole('button', { name: 'Reporter d’une semaine' }).click();
  await expect(stage(page)).toContainText('Facture à payer');
  await page.locator('.toast-undo').click();
  await expect(stage(page)).toContainText('Rapport trimestriel'); // revenue en tête
  await expect(stage(page)).toContainText('1 sur 4');
  expect(await page.evaluate(() => getItems().find((i) => i.title === 'Rapport trimestriel').dueDate < todayISO())).toBe(true);
  await toStage(page, 'Bilan');
  await expect(stage(page)).toContainText('Aucune modification pendant cette revue');
});

test('« C’est fait » sur une étape de cycle : la question s’ouvre, puis l’action quitte la file', async ({ page }) => {
  await page.evaluate(() => {
    ensureDefaultTemplates();
    startFlow(getTemplates()[0].id, 'Sciences');
    for (let i = 0; i < 3; i++) completeAction(getItems().find((x) => x.status === 'next' || x.status === 'waiting').id);
    const past = addDaysISO(todayISO(), -2);
    saveItems(getItems().map((i) => (i.status === 'next' ? { ...i, dueDate: past } : i)));
  });
  await start(page);
  await toStage(page, 'Actions échues');
  await expect(stage(page)).toContainText('Faire le résumé et l’envoyer');
  await page.getByRole('button', { name: '✓ C’est fait' }).click();
  await expect(page.getByRole('dialog')).toContainText('Continue-t-on avec la même partie');
  await page.getByRole('dialog').getByRole('button', { name: 'Valider' }).click();
  await expect(stage(page)).toContainText('Plus d’action échue à revoir');
  await toStage(page, 'Bilan');
  await expect(stage(page)).toContainText('1 action terminée');
});

test('modifier depuis la revue : la carte se met à jour', async ({ page }) => {
  await seed(page);
  await start(page);
  await toStage(page, 'Actions échues');
  await page.getByRole('button', { name: 'Modifier…' }).click();
  await page.getByRole('dialog').getByLabel('Titre', { exact: true }).fill('Rapport trimestriel (version finale)');
  await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(stage(page)).toContainText('Rapport trimestriel (version finale)');
});

test('supprimer : refuser la confirmation ne supprime rien', async ({ page }) => {
  await seed(page);
  await start(page);
  await toStage(page, 'Actions échues');
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('button', { name: 'Supprimer' }).click();
  await expect(stage(page)).toContainText('Rapport trimestriel');
  expect(await page.evaluate(() => getItems().some((i) => i.title === 'Rapport trimestriel'))).toBe(true);
});

test('en attente : « C’est à moi » et « Abandonner »', async ({ page }) => {
  await seed(page);
  await start(page);
  await toStage(page, 'En attente');
  await page.getByRole('button', { name: 'C’est à moi de faire' }).click();
  expect(await page.evaluate(() => getItems().find((i) => i.title === 'Devis plomberie').status)).toBe('next');
  await expect(stage(page)).toContainText('Colis commandé');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Abandonner' }).click();
  await expect(stage(page)).toContainText('Toutes les attentes ont été relues');
  expect(await page.evaluate(() => getItems().some((i) => i.title === 'Colis commandé'))).toBe(false);
});

test('« Relancé » sort l’attente de la file, et annuler la remet', async ({ page }) => {
  await seed(page);
  await start(page);
  await toStage(page, 'En attente');
  await page.getByRole('button', { name: 'Je l’ai relancé' }).click();
  await expect(stage(page)).toContainText('Colis commandé');
  await page.locator('.toast-undo').click();
  await expect(stage(page)).toContainText('Devis plomberie');
  await expect(stage(page)).toContainText('1 sur 2');
});

test('la collecte : Entrée ajoute, Maj+Entrée saute une ligne, vide = message', async ({ page }) => {
  await start(page);
  await next(page);
  await page.getByRole('button', { name: 'Ajouter à la boîte' }).click();
  await expect(page.locator('#g-collect-hint')).toContainText('Écrivez au moins une idée');
  const box = page.locator('#g-collect');
  await box.fill('Première');
  await box.press('Shift+Enter');
  await box.pressSequentially('Seconde');
  expect(await page.evaluate(() => getItems().length)).toBe(0);
  await box.press('Enter');
  await expect(page.locator('#g-collect-hint')).toContainText('2 idées ajoutées');
  expect(await page.evaluate(() => getItems().map((i) => i.title))).toEqual(['Première', 'Seconde']);
});

test('les captures faites pendant la revue ne vident pas la zone de collecte en cours', async ({ page }) => {
  await start(page);
  await next(page);
  await page.locator('#g-collect').fill('Texte en cours');
  await page.locator('.capture').click();
  await page.getByLabel('Ce qui vous occupe l’esprit').fill('Autre idée');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.locator('#g-collect')).toHaveValue('Texte en cours');
});

test('l’alerte de l’accueil mène à la revue guidée ; la boîte seule n’affiche pas le lien de retour', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.getByRole('link', { name: 'Commencer' })).toHaveAttribute('href', 'review.html?guided=1');
  await page.evaluate(() => captureItem('Idée'));
  await page.goto('/inbox.html');
  await expect(page.getByRole('link', { name: '← Retour à la revue' })).toHaveCount(0);
});

test('la liste de contrôle d’avant reste disponible', async ({ page }) => {
  await page.evaluate(() => captureItem('Truc à clarifier'));
  await page.goto('/review.html');
  await expect(page.getByText('Vider la boîte de réception')).toBeVisible();
  await expect(page.getByRole('button', { name: /Terminer la revue/ })).toBeVisible();
  await expect(page.getByRole('link', { name: '▶ Commencer la revue guidée' })).toBeVisible();
});

test('après une revue enregistrée, « Faire une nouvelle revue » repart de zéro', async ({ page }) => {
  await start(page);
  await toStage(page, 'Bilan');
  await page.getByRole('button', { name: 'Enregistrer la revue' }).click();
  await page.getByRole('button', { name: 'Faire une nouvelle revue' }).click();
  await expect(stage(page)).toContainText('Revue hebdomadaire');
  await page.goto('/review.html');
  await expect(page.getByRole('link', { name: '▶ Commencer la revue guidée' })).toBeVisible();
});

test('la revue guidée ne déborde pas de l’écran et fonctionne hors-ligne', async ({ page, context }) => {
  await seed(page);
  await start(page);
  await toStage(page, 'Actions échues');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.goto('/review.html?guided=1');
  await expect(stage(page)).toContainText('Actions échues');
  await context.setOffline(false);
  page.errors = page.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e));
});
