# GTD

Application web (HTML / CSS / JavaScript, sans serveur, sans framework) pour la méthode **Getting Things Done** de David Allen. Installable comme application mobile (PWA), utilisable hors-ligne. Les données restent dans le navigateur (LocalStorage) : aucun compte, aucun serveur.

Même pile et mêmes stratégies que [homefit-coach](https://github.com/Micha-El-Master/homefit-coach).

## Fonctionnalités

- **Capture** : bouton « + » au centre de la barre du bas, présent sur toutes les pages. Entrée valide et garde le champ actif pour enchaîner. Raccourci d'application : `index.html?capture=1`. **Partage** : depuis une autre application (Android, application installée), « Partager » vers GTD dépose le texte ou le lien dans la boîte.
- **Maintenant** (accueil) : les trois premières actions selon l'endroit où l'on est, le temps et l'énergie disponibles. Les filtres sont partagés avec la page Actions.
- **Clarification** : boîte de réception traitée un élément à la fois, selon l'arbre de décision GTD (actionnable ? plus d'une action ? moins de 2 minutes ? à moi ou à un autre ?). Débouchés : corbeille, référence, un jour / peut-être, fait, action suivante, en attente, projet.
- **Organisation** : actions filtrables par contexte, temps et énergie (jamais de priorité automatique ; une action sans durée ou sans énergie n'est jamais masquée), projets (une prochaine action obligatoire), en attente (relance après 14 jours), un jour / peut-être (réexamen tous les 30 jours), référence, **terminées** (par jour, compteur de la semaine, rouvrir, purge au-delà de 90 jours).
- **Date de début (« pas avant le »)** : une action suivante reste cachée de vos listes et de « Maintenant » jusqu'à sa date. Elle attend dans une section « À venir » (avec « Disponible maintenant » pour la libérer plus tôt) et un projet qui n'a que des actions différées n'est pas « bloqué ». Elle se règle à la clarification ou en modifiant l'action ; la date de début ne peut pas dépasser l'échéance, et une action répétée garde le même écart entre sa date de début et son échéance.
- **Projets « dans l'ordre »** : une case par projet. Dans un projet séquentiel, une seule action est disponible à la fois : les suivantes sont marquées « à suivre » et réapparaissent au fur et à mesure (la notification dit laquelle vient d'être débloquée). Une attente en tête, ou une première action différée, bloque la suite, et la carte du projet l'indique. On réordonne avec ↑ ↓, et terminer une action hors de l'ordre reste permis. Un projet « en parallèle » (par défaut) offre toutes ses actions.
- **Mise à jour de l'application** : quand une nouvelle version est publiée, une bannière « Une nouvelle version est disponible » propose « Recharger » ou « Plus tard » (jamais de rechargement forcé : une saisie en cours est préservée). L'appli cherche une mise à jour quand on y revient (au plus toutes les 5 minutes) ; les Réglages affichent la version et un bouton « Chercher une mise à jour ».
- **Recherche globale** : une loupe 🔍 dans l'en-tête de chaque page (et la touche « / » sur ordinateur) ouvre la recherche. Elle cherche dans les actions, attentes, boîte, « un jour », référence, terminées, projets, horizons et modèles ; les accents et les majuscules sont ignorés, tous les mots saisis doivent être présents (dans le titre, les notes, le contexte, la personne attendue ou le projet), les mots trouvés sont surlignés, et un résultat s'ouvre pour être modifié sur place. La requête reste dans l'adresse (`search.html?q=…`).
- **Capture en rafale** : coller une liste (une idée par ligne) crée un élément par ligne, en une seule écriture ; les puces, numéros et cases (`-`, `•`, `1.`, `[ ]`, `☐`) sont retirés, Entrée valide et Maj+Entrée saute une ligne (100 lignes au plus à la fois).
- **Dictée vocale** : un micro dans la capture, uniquement si le navigateur sait dicter. **Avant la première utilisation, l'appli demande un accord explicite** : sur la plupart des navigateurs la voix est envoyée à un service en ligne pour être transcrite (l'appli ne conserve aucun audio). L'accord se retire dans les Réglages et la dictée le redemande alors.
- **Revue guidée pas à pas** : un assistant (Revue → « Commencer la revue guidée », ou l'alerte de l'accueil) fait passer les étapes de la méthode, une carte à la fois : rassembler le vrac (collecte en rafale), boîte de réception (lien vers la clarification, avec retour à la revue), actions échues (fait / reporter d'une semaine / modifier / garder / supprimer), projets (les bloqués d'abord, ajout d'une prochaine action), attentes (reçu / relancé / à moi / abandonner), un jour / peut-être, horizons, puis un bilan fidèle et l'enregistrement de la revue. Les étapes sans élément à traiter sont sautées, chaque décision est annulable (le bilan se corrige), on peut quitter et reprendre (progression gardée pour la session). La liste de contrôle de la page Revue reste disponible.
- **Modifier** : chaque action, attente, élément « un jour » et projet se modifie dans une feuille (titre, **notes avec liens cliquables**, contexte, durée, énergie, échéance, projet, domaine / objectif).
- **Récurrence** : une action peut se répéter (jours, semaines, mois, années). La terminer crée la suivante à la prochaine date, calculée sans dérive (31 janvier + 1 mois = 28 février, puis 31 mars).
- **Cycles (modèles de projet)** : décrivez une fois une suite d'étapes qui se répète (actions ou attentes) ; chaque étape terminée fait apparaître la suivante. Une étape peut poser une **question** (« même partie ? », « bons résultats ? ») dont chaque réponse renvoie vers une étape, relance un nouveau tour ou une nouvelle partie, ou termine le projet, et demander un **résultat** (une note). Un **délai** court de la fin d'une étape à la fin d'une autre : les étapes concernées reçoivent l'échéance, le jour restant s'affiche (⏱ J-2), et l'appli compte les tours où le délai a été respecté. Le modèle « Enseignement continu » est fourni (audio reçu → écouter → noter → résumé envoyé en 3 jours, puis nouveau tour ou test, résultats, partie suivante) ; vous pouvez le modifier ou créer les vôtres. Les projets déjà démarrés gardent leur copie des étapes.
- **Bibliothèque de modèles** : des modèles prêts à l'emploi, que l'utilisateur ajoute à ses modèles quand il le souhaite (c'est une copie, modifiable et supprimable librement ; on peut en ajouter plusieurs). Un nouveau modèle publié dans une mise à jour est signalé « nouveau » une fois, sur la page Projets puis sur la page Modèles, sans jamais être imposé.
- **Dupliquer, partager et importer un modèle** : « Dupliquer » ouvre l'éditeur sur une copie à adapter. « Partager » donne un code court à copier-coller ou un fichier `.gtd-modele.json` (seul le contenu du modèle voyage : ni identifiant, ni projets, ni données personnelles). « Importer » accepte un code ou un fichier, montre un aperçu, puis demande confirmation ; tout est validé et nettoyé avant d'être enregistré.
- **Supprimer un projet** : vous choisissez le sort de ses actions : les garder sans projet (choix par défaut ; les terminées restent dans l'historique), les renvoyer dans la boîte pour les clarifier à nouveau, ou tout supprimer. Un projet sans action se supprime d'un clic de confirmation. La page Projets liste aussi les **projets terminés** (section dépliable) pour les rouvrir ou les supprimer ; rouvrir un projet à cycle recrée son étape en cours. Supprimer un projet à cycle ne touche pas au modèle.
- **Annuler** : terminer, supprimer, clarifier, modifier ou purger affiche un bouton « Annuler » pendant quelques secondes.
- **Saisie protégée** : capturer une idée ne réinitialise jamais un formulaire en cours de saisie.
- **Horizons de focus** : domaines de responsabilité, objectifs à 1-2 ans, vision à 3-5 ans, raison d'être. Rythme de relecture propre à chaque niveau, projets rattachables à un domaine et à un objectif.
- **Revue hebdomadaire** : étapes construites à partir des données (boîte à vider, échéances dépassées, projets bloqués, attentes anciennes, un jour / peut-être à réexaminer, horizons à relire) et série de semaines de revue.
- **Rappels par l'agenda** : fichier `.ics` de la revue hebdomadaire (jour et heure au choix, alarme comprise) et d'une action avec échéance (reprend la répétition). Une application sans serveur ne peut pas notifier quand elle est fermée ; l'agenda du téléphone, lui, sonne.
- **Synchronisation WebDAV (facultative)** : envoi et récupération manuels d'un fichier sur votre serveur (Nextcloud…). Un envoi est refusé si le serveur contient une version que l'appareil n'a pas récupérée (« forcer » possible). Pas de fusion : c'est tout ou rien, après aperçu. Identifiants stockés localement, jamais exportés.
- **Protection des données** : export / import JSON versionné et validé avec aperçu, copie de sécurité locale avant tout remplacement avec retour arrière en cas d'échec, code de transfert entre appareils (gzip + base64), rappel de sauvegarde.
- Hors-ligne (PWA), thème automatique clair / sombre.

### Limites connues

- **Synchronisation** : le serveur doit autoriser les requêtes depuis le site (en-têtes CORS : `Authorization`, `Content-Type`, `If-Match`, et `Access-Control-Expose-Headers: ETag` pour la protection renforcée) et être en https. Le mot de passe n'est pas chiffré dans le navigateur : utilisez un mot de passe d'application.
- **Partage vers l'appli** : pris en charge sur Android (Chrome, application installée), pas sur iPhone.
- **Données** : elles restent propres à chaque navigateur et à chaque adresse (`localhost` et le site publié ne partagent rien).

## Architecture

| Fichier | Rôle |
|---|---|
| `js/gtd.js` | Logique GTD pure : clarification, édition, récurrence, filtres, historique, santé des projets, revue, horizons, cycles (modèles, étapes, questions, délai). Aucun accès au navigateur. |
| `js/storage.js` | LocalStorage (clés `gtd_*`), dates, export / import / transfert, copie de sécurité, agenda `.ics`, synchronisation WebDAV. |
| `js/app.js` | Thème, barre du bas, feuilles modales, capture et partage, annulation, rendu protégé, filtres partagés, service worker. |
| `js/edit.js` | Feuilles de modification d'un élément et d'un projet. |
| `js/ui-templates.js` | Page des modèles de projet : liste, bibliothèque, démarrage d'un cycle, éditeur d'étapes, de questions et de délai, duplication, partage et import. |
| `js/ui-*.js` | Une page = un fichier d'interface. |
| `sw.js` | Cache hors-ligne (réseau d'abord, cache en repli). **À chaque publication, incrémenter `CACHE_NAME` (sw.js) et `APP_VERSION` (js/app.js) ensemble** : c'est le changement de `sw.js` qui déclenche la bannière « nouvelle version » ; un test vérifie que les deux numéros sont identiques. |

Modèle : un **élément** (`status` : `inbox`, `next`, `waiting`, `someday`, `reference`, `done` ; `notes`, `repeat`…), des **projets** (avec, pour un cycle, leur état `flow` ; `sequential` et `order` pour un projet « dans l'ordre »), des **modèles**, des **entrées d'horizon**, une liste de **dates de revue**, des **réglages**. Le format de sauvegarde porte `schemaVersion`. Les identifiants de synchronisation vivent dans une clé à part (`gtd_sync`), hors sauvegarde.

## Ajouter un modèle à la bibliothèque

Dans `js/gtd.js`, ajoutez une entrée à la liste retournée par `builtinTemplates()` :

```js
{
  key: 'mon-modele',            // unique et STABLE : ne jamais la changer une fois publiée
  name: 'Mon modèle',
  description: 'Une phrase qui explique à quoi il sert.',
  steps: [
    { title: 'Première étape', kind: 'action', ask: null },
    { title: 'Attendre quelque chose', kind: 'waiting', waitingFor: 'la réponse', ask: null },
    // ask : { question, options: [{ label, goto: <n° d'étape (0 = première) | 'end'>, count: '' | 'round' | 'part' }, …], result: null | { label } }
  ],
  timer: null,                  // ou { from: 0, to: 3, days: 3 } : délai de la fin de l'étape `from` à la fin de l'étape `to`
}
```

Le plus simple : créez le modèle dans l'application, utilisez « Partager » → « Télécharger le fichier », et reprenez le champ `template` du fichier. Les tests vérifient que chaque entrée est valide et que les clés sont uniques. Les utilisateurs verront « Nouveau » à leur prochaine visite des modèles.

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
