# 🎁 Git Wrapped

<img src="demo/recap-exemple.png" width="320" align="right" alt="Exemple de synthèse">

Ton année de code façon *Wrapped* : commits, projets, langages, heures de pointe, plus longue série, profil de dev… le tout en story animée, avec une image à partager à la fin.

**100 % local.** Pas de connexion GitHub, pas de token, pas de serveur. Le script lit les dépôts git déjà clonés sur ta machine — **privés compris** — et génère une seule page HTML qui s'ouvre dans ton navigateur.

## Lancer

Une seule commande (Node 16+ et git requis) :

```bash
npx github:SyanCode/GitWrapped
```

C'est tout. Il cherche tes dépôts dans ton dossier personnel, retrouve **tous tes emails de commit**, et ouvre `gitwrapped-2026.html`.

### Tous tes emails, automatiquement

Perso, pro, ancienne école, adresse `noreply` de GitHub… Git Wrapped part de ta config git (globale et de chaque dépôt), puis suit les liens : un email utilisé avec ton nom est à toi, un nom utilisé avec un de tes emails aussi, et ainsi de suite. Les identités génériques (`root`, bots, « Your Name »…) sont ignorées, et les commits de tes collègues ne sont pas comptés.

Pas de config git (poste d'école, machine partagée) ? Il part de ton login système, puis des comptes GitHub propriétaires de dépôts où tu as fait au moins la moitié des commits.

La liste des emails retenus s'affiche dans le terminal. Si l'un d'eux n'est pas à toi : `--exclude-email`. S'il en manque un : `--email`.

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
| `--name "Ton Nom"` | Reconnaît aussi ce nom d'auteur (et tous les emails utilisés avec) |
| `--exclude-email x@y.com` | Ignore un email détecté à tort |
| `--all-authors` | Compte tous les commits, quel que soit l'auteur (dépôts où tu es seul·e) |
| `--depth 5` | Profondeur de recherche des dépôts |
| `--github TonPseudo` | Ajoute tes dépôts GitHub (publics, ou privés si `gh` est connecté) |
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
- **Aucun accès réseau par défaut.** Le script n'appelle que `git log` et `git config` en local. Avec `--github`, il ne fait que lire (liste des dépôts et `git clone`).
- **Page verrouillée.** Le HTML généré embarque une Content-Security-Policy `default-src 'none'` : le navigateur lui interdit de contacter le moindre serveur (pas de police, pas d'analytics, rien).
- **Tes messages de commit restent chez toi.** Ils sont dans le fichier généré, sur ton disque, et nulle part ailleurs. Avant de partager la page elle-même, utilise `--hide-repos` ; l'image PNG ne contient que les noms de projets et les stats.

## Ce qui est compté

- Les commits de l'année (hors merges) sur toutes les branches, dédupliqués entre clones.
- Ceux faits avec n'importe lequel de tes emails détectés (voir plus haut).
- Les lignes de code hors fichiers générés (lockfiles, `dist/`, `node_modules/`, `.min.js`…).
- L'heure est celle de ton fuseau au moment du commit.

Par défaut, seuls les dépôts présents sur ta machine sont vus.

### Tes dépôts GitHub qui ne sont pas sur cette machine

```bash
npx github:SyanCode/GitWrapped --github TonPseudo
```

Git Wrapped liste tes dépôts modifiés dans l'année, les clone en lecture seule dans `~/.cache/gitwrapped` (mis à jour aux lancements suivants), puis les ajoute à l'analyse. Aucun compte n'est demandé et rien n'est envoyé.

Il fait deux choses :

1. **Le calendrier de contributions de ton profil**, privé compris. C'est ce qui donne le total global, le calendrier, la série record et les jours actifs. Pour que tes dépôts privés y soient comptés, active-le une fois sur ton profil GitHub : au-dessus du calendrier, *Contribution settings* → coche **Private contributions**. GitHub n'expose que des nombres par jour : ni noms de dépôts, ni messages.
2. **Tes dépôts clonés en lecture seule**, pour le détail (projets, langages, heures, messages) :
   - sans rien d'autre : tes dépôts **publics** (API publique, 60 requêtes par heure) ;
   - si la [CLI `gh`](https://cli.github.com) est connectée sur ta machine : **tous** les dépôts auxquels tu as accès, privés, organisations et collaborations compris. Le token reste chez `gh` ; Git Wrapped ne le voit jamais.

## Les slides

1. Intro · 2. Nombre de commits · 3. Lignes ajoutées / supprimées · 4. Top projets · 5. Top langages · 6. Heure de pointe · 7. Jour préféré et journée record · 8. Plus longue série + calendrier · 9. Mots favoris dans tes messages · 10. Commit le plus tardif · 11. Ton mode de dev (Night Shift, Ship Mode, Hotfix Energy…) · 12. Synthèse de toutes tes stats en une image

Navigation : touche à droite / à gauche, appui long pour mettre en pause, flèches du clavier, `P` pour pause.
