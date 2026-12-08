# 🎁 Git Wrapped

<img src="demo/recap-exemple.png" width="320" align="right" alt="Exemple de synthèse">

Ton année de code façon *Wrapped* : commits, projets, langages, heures de pointe, plus longue série, profil de dev… le tout en story animée, avec une image à partager à la fin.

**100 % local.** Pas de connexion GitHub, pas de token, pas de serveur. Le script lit les dépôts git déjà clonés sur ta machine — **privés compris** — et génère une seule page HTML qui s'ouvre dans ton navigateur.

## Lancer

Une seule commande (Node 16+ et git requis) :

```bash
npx github:SyanCode/GitWrapped
```

C'est tout. Il cherche tes dépôts dans ton dossier personnel, garde les commits signés avec ton email git, et ouvre `gitwrapped-2026.html`.

Pour viser un dossier précis :

```bash
npx github:SyanCode/GitWrapped ~/code ~/boulot
```

Sans npx :

```bash
git clone https://github.com/SyanCode/GitWrapped && node GitWrapped/bin/gitwrapped.js
```

Aperçu avec des données fictives : `npm run demo`, puis ouvre `demo/index.html`.

## Options

| Option | Effet |
| --- | --- |
| `--year 2025` | Analyse une autre année |
| `--email a@x.com,b@y.com` | Ajoute des emails d'auteur (ex. ton email pro ou `@users.noreply.github.com`) |
| `--name "Ton Nom"` | Reconnaît aussi ce nom d'auteur |
| `--depth 5` | Profondeur de recherche des dépôts |
| `--hide-repos` | Remplace les noms de dépôts par `projet-secret-N` (pratique avant de partager) |
| `--out fichier.html` | Où écrire la page |
| `--json` | Écrit aussi les stats brutes en JSON |
| `--no-open` | N'ouvre pas le navigateur |
| `--demo` | Données fictives |

## Partager

La dernière slide génère une image de synthèse (1080×1920, format story) avec toutes tes stats : mode de dev, commits, lignes, série record, jours actifs, heure de pointe, top projets, top langages, calendrier de l'année, jour préféré, commit le plus tardif et mot favori.

- **Partager** ouvre le menu de partage natif sur mobile (Instagram, WhatsApp…). Sur ordinateur, le bouton devient **Télécharger**.
- **Copier** met l'image dans le presse-papier, prête à coller dans Slack, X ou Discord.

L'image est dessinée dans le navigateur : elle ne passe par aucun serveur.

## Pourquoi tu peux lui faire confiance

- **Aucune dépendance.** Un seul fichier JS (~400 lignes) et un template HTML : tout se lit en dix minutes.
- **Aucun accès réseau.** Le script n'appelle que `git log` et `git config` en local.
- **Page verrouillée.** Le HTML généré embarque une Content-Security-Policy `default-src 'none'` : le navigateur lui interdit de contacter le moindre serveur (pas de police, pas d'analytics, rien).
- **Tes messages de commit restent chez toi.** Ils sont dans le fichier généré, sur ton disque, et nulle part ailleurs. Avant de partager la page elle-même, utilise `--hide-repos` ; l'image PNG ne contient que les noms de projets et les stats.

## Ce qui est compté

- Les commits de l'année (hors merges) sur toutes les branches, dédupliqués entre clones.
- Ceux dont l'email ou le nom d'auteur correspond à ta config git (globale et par dépôt) ou aux options.
- Les lignes de code hors fichiers générés (lockfiles, `dist/`, `node_modules/`, `.min.js`…).
- L'heure est celle de ton fuseau au moment du commit.

Limite : seuls les dépôts présents sur ta machine sont vus. Un projet jamais cloné ici n'apparaîtra pas — clone-le (ou fais un `git fetch`) avant de lancer.

## Les slides

1. Intro · 2. Nombre de commits · 3. Lignes ajoutées / supprimées · 4. Top projets · 5. Top langages · 6. Heure de pointe · 7. Jour préféré et journée record · 8. Plus longue série + calendrier · 9. Mots favoris dans tes messages · 10. Commit le plus tardif · 11. Ton mode de dev (Night Shift, Ship Mode, Hotfix Energy…) · 12. Synthèse de toutes tes stats en une image

Navigation : touche à droite / à gauche, appui long pour mettre en pause, flèches du clavier, `P` pour pause.
