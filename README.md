# GTD

Application web (HTML / CSS / JavaScript, sans serveur, sans framework) pour la méthode **Getting Things Done** de David Allen. Installable comme application mobile (PWA), utilisable hors-ligne. Les données restent dans le navigateur (LocalStorage) : aucun compte, aucun serveur.

Même pile et mêmes stratégies que [homefit-coach](https://github.com/Micha-El-Master/homefit-coach).

## Fonctionnalités

- **Capture** : bouton « + » au centre de la barre du bas, présent sur toutes les pages. Entrée valide et garde le champ actif pour enchaîner. Raccourci d'application : `index.html?capture=1`.
- **Clarification** : boîte de réception traitée un élément à la fois, selon l'arbre de décision GTD (actionnable ? plus d'une action ? moins de 2 minutes ? à moi ou à un autre ?). Débouchés : corbeille, référence, un jour / peut-être, fait, action suivante, en attente, projet.
- **Organisation** : actions suivantes filtrables par contexte, temps disponible et énergie (jamais de priorité automatique ; une action sans durée ou sans énergie n'est jamais masquée), projets (une prochaine action obligatoire), en attente (relance après 14 jours), un jour / peut-être (réexamen tous les 30 jours), référence.
- **Horizons de focus** : domaines de responsabilité, objectifs à 1-2 ans, vision à 3-5 ans, raison d'être. Rythme de relecture propre à chaque niveau, projets rattachables à un domaine et à un objectif.
- **Revue hebdomadaire** : étapes construites à partir des données (boîte à vider, échéances dépassées, projets bloqués, attentes anciennes, un jour / peut-être à réexaminer, horizons à relire) et série de semaines de revue.
- **Protection des données** : export / import JSON versionné et validé avec aperçu, copie de sécurité locale avant tout remplacement avec retour arrière en cas d'échec, code de transfert entre appareils (gzip + base64), rappel de sauvegarde.
- Hors-ligne (PWA), thème automatique clair / sombre.

## Architecture

| Fichier | Rôle |
|---|---|
| `js/gtd.js` | Logique GTD pure : clarification, filtres, santé des projets, revue, horizons. Aucun accès au navigateur. |
| `js/storage.js` | LocalStorage (clés `gtd_*`), dates, export / import / transfert, copie de sécurité. |
| `js/app.js` | Thème, barre du bas, feuille de capture, service worker. |
| `js/ui-*.js` | Une page = un fichier d'interface. |
| `sw.js` | Cache hors-ligne (réseau d'abord, cache en repli). Incrémenter `CACHE_NAME` à chaque changement d'assets. |

Modèle : un **élément** (`status` : `inbox`, `next`, `waiting`, `someday`, `reference`, `done`), des **projets**, des **entrées d'horizon**, une liste de **dates de revue**, des **réglages**. Le format de sauvegarde porte `schemaVersion`.

## Lancer en local

```bash
node serve.js   # puis ouvrir http://localhost:4174
```

## Mise en ligne (GitHub Pages)

Le workflow `.github/workflows/pages.yml` publie l'application à chaque push sur `main`, après les tests unitaires. Activation, une seule fois : dépôt → **Settings → Pages → Build and deployment → Source : GitHub Actions**. Tous les chemins de l'application sont relatifs : elle fonctionne dans le sous-dossier `/GTD/`.

## Tests

```bash
npm test              # tests unitaires (logique, stockage, import, service worker)
npm run test:browser  # parcours navigateur sur 320, 375, 390 et 430 px
npm run test:baseline # les deux
```

Première installation des tests navigateur :

```bash
npm install
npx playwright install chromium
```

Avec un Chromium déjà présent : `PW_CHROMIUM=/chemin/vers/chrome npm run test:browser`.

Les tests tournent aussi à chaque `push` via GitHub Actions.
