#!/usr/bin/env node
/*
 * Git Wrapped — ton année de code, façon "Wrapped".
 *
 * 100 % local : ce script lit les dépôts git déjà présents sur ta machine
 * (privés compris), calcule tes stats et génère UNE page HTML autonome.
 * Aucune connexion GitHub, aucun token, aucune requête réseau.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { spawnSync } = require('child_process');

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

const HELP = `
  Git Wrapped — ton année de code, 100 % en local

  Usage
    npx github:SyanCode/GitWrapped [dossiers...] [options]

  Par défaut, cherche tes dépôts git dans ton dossier personnel.

  Options
    --year <aaaa>       Année à analyser (défaut : année en cours)
    --email <a,b,...>   Emails d'auteur en plus de ceux de ta config git
    --name <nom>        Nom d'auteur à reconnaître en plus
    --exclude-email <e> Ignore un email détecté à tort
    --all-authors       Compte tous les commits, quel que soit l'auteur
    --depth <n>         Profondeur de recherche des dépôts (défaut : 5)
    --github <pseudo>   Récupère aussi tes dépôts GitHub (lecture seule, sans
                        compte). Privés compris si la CLI gh est connectée.
    --hide-repos        Masque les noms de dépôts (utile avant de partager)
    --out <fichier>     Chemin du fichier HTML généré
    --json              Écrit aussi les stats brutes en JSON
    --no-open           N'ouvre pas le navigateur
    --demo              Génère un Wrapped avec des données fictives
    -h, --help          Affiche cette aide
`;

function parseArgs(argv) {
  const opts = {
    roots: [],
    year: null,
    emails: [],
    names: [],
    excludeEmails: [],
    allAuthors: false,
    depth: 5,
    github: null,
    hideRepos: false,
    out: null,
    json: false,
    open: true,
    demo: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) fail(`L'option ${a} attend une valeur.`);
      return v;
    };
    switch (a) {
      case '-h':
      case '--help':
        process.stdout.write(HELP);
        process.exit(0);
        break;
      case '--year': opts.year = parseInt(next(), 10); break;
      case '--email': opts.emails.push(...next().split(',').map((s) => s.trim()).filter(Boolean)); break;
      case '--name': opts.names.push(next().trim()); break;
      case '--exclude-email': opts.excludeEmails.push(...next().split(',').map((x) => x.trim()).filter(Boolean)); break;
      case '--all-authors': opts.allAuthors = true; break;
      case '--depth': opts.depth = parseInt(next(), 10); break;
      case '--github': opts.github = next().replace(/^@/, '').trim(); break;
      case '--hide-repos': opts.hideRepos = true; break;
      case '--out': opts.out = next(); break;
      case '--json': opts.json = true; break;
      case '--no-open': opts.open = false; break;
      case '--demo': opts.demo = true; break;
      default:
        if (a.startsWith('-')) fail(`Option inconnue : ${a}\n${HELP}`);
        opts.roots.push(expandHome(a));
    }
  }
  if (!opts.year || Number.isNaN(opts.year)) {
    const now = new Date();
    // En janvier-février, on regarde plutôt l'année qui vient de se terminer.
    opts.year = now.getMonth() < 2 ? now.getFullYear() - 1 : now.getFullYear();
  }
  if (!opts.roots.length) opts.roots.push(os.homedir());
  return opts;
}

function expandHome(p) {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return path.resolve(p);
}

function fail(msg) {
  process.stderr.write(`\n  ✖ ${msg}\n\n`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Git helpers
// ---------------------------------------------------------------------------

function git(args, cwd) {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 512,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
  });
  if (res.error) {
    if (res.error.code === 'ENOENT') fail("git n'est pas installé (ou pas dans le PATH).");
    return '';
  }
  if (res.status !== 0) return '';
  return res.stdout;
}

const SKIP_DIRS = new Set([
  'node_modules', '.cache', '.npm', '.yarn', '.pnpm-store', '.cargo', '.rustup',
  '.gradle', '.m2', '.nuget', '.vscode', '.idea', '.Trash', 'Library', 'Applications',
  'AppData', 'vendor', 'venv', '.venv', '__pycache__', 'dist', 'build', 'target',
  '.local', '.docker', 'go', 'Pods', 'DerivedData', 'snap', '.git',
]);

/** Parcourt les dossiers à la recherche de dépôts git (sans descendre dedans). */
function findRepos(roots, maxDepth) {
  const found = new Set();
  const visit = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((e) => e.name === '.git')) {
      found.add(dir);
      return; // les sous-modules sont ignorés volontairement
    }
    if (depth >= maxDepth) return;
    for (const e of entries) {
      if (!e.isDirectory() || e.isSymbolicLink()) continue;
      if (SKIP_DIRS.has(e.name)) continue;
      if (e.name.startsWith('.') && depth > 0) continue;
      visit(path.join(dir, e.name), depth + 1);
    }
  };
  for (const r of roots) visit(r, 0);
  return [...found];
}

function repoDisplayName(dir) {
  const url = git(['config', '--get', 'remote.origin.url'], dir).trim();
  if (url) {
    const m = url.match(/[:/]([^/:]+\/[^/]+?)(?:\.git)?\/?$/);
    if (m) return m[1];
  }
  return path.basename(dir);
}

// ---------------------------------------------------------------------------
// GitHub (optionnel) : liste tes dépôts et les clone en lecture seule
// ---------------------------------------------------------------------------

const GH_API = process.env.GITWRAPPED_GITHUB_API || 'https://api.github.com';
const GH_URL = process.env.GITWRAPPED_GITHUB_URL || 'https://github.com';

function getJSON(url) {
  return new Promise((resolve, reject) => {
    (url.startsWith('http:') ? require('http') : https).get(url, { headers: { 'User-Agent': 'gitwrapped', Accept: 'application/vnd.github+json' } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        if (res.statusCode === 404) return reject(new Error('compte GitHub introuvable'));
        if (res.statusCode === 403 || res.statusCode === 429) return reject(new Error('limite de GitHub atteinte (60 requêtes par heure sans compte), réessaie plus tard'));
        if (res.statusCode !== 200) return reject(new Error(`GitHub a répondu ${res.statusCode}`));
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

/** Dépôts de l'utilisateur modifiés pendant l'année. */
async function listGithubRepos(user, year) {
  const since = Date.UTC(year, 0, 1);
  // CLI gh déjà connectée sur la machine : privés compris (le token ne sort pas de chez toi).
  const me = spawnSync('gh', ['api', 'user', '--jq', '.login'], { encoding: 'utf8' });
  if (!me.error && me.status === 0 && me.stdout.trim().toLowerCase() === user.toLowerCase()) {
    // Ton propre compte : tous les dépôts auxquels tu as accès (orgas et collaborations comprises).
    const all = spawnSync('gh', ['api', '--paginate', 'user/repos?affiliation=owner,collaborator,organization_member&per_page=100', '--jq', '.[] | [.full_name, .pushed_at] | @tsv'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (all.status === 0) {
      const repos = all.stdout.trim().split('\n').filter(Boolean).map((l) => l.split('\t'))
        .filter(([, p]) => Date.parse(p) >= since).map(([n]) => n);
      return { via: 'gh', repos };
    }
  }
  const gh = spawnSync('gh', ['repo', 'list', user, '--limit', '1000', '--json', 'nameWithOwner,pushedAt'], { encoding: 'utf8' });
  if (!gh.error && gh.status === 0) {
    try {
      const list = JSON.parse(gh.stdout);
      return { via: 'gh', repos: list.filter((r) => Date.parse(r.pushedAt) >= since).map((r) => r.nameWithOwner) };
    } catch { /* on passe à l'API publique */ }
  }
  const repos = [];
  for (let page = 1; page <= 10; page++) {
    const list = await getJSON(`${GH_API}/users/${encodeURIComponent(user)}/repos?per_page=100&page=${page}&type=owner&sort=pushed`);
    for (const r of list) if (Date.parse(r.pushed_at) >= since) repos.push(r.full_name);
    if (list.length < 100) break;
  }
  return { via: 'api', repos };
}

function getText(url) {
  return new Promise((resolve, reject) => {
    (url.startsWith('http:') ? require('http') : https).get(url, { headers: { 'User-Agent': 'gitwrapped' } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => (res.statusCode === 200 ? resolve(body) : reject(new Error(`GitHub a répondu ${res.statusCode}`))));
    }).on('error', reject);
  });
}

/**
 * Calendrier de contributions du profil public : un nombre par jour, dépôts
 * privés compris si l'option "Private contributions" est activée sur le profil.
 * Aucun détail (dépôt, message, heure) : juste des totaux.
 */
async function fetchContributions(user, year) {
  const html = await getText(`${GH_URL}/users/${encodeURIComponent(user)}/contributions?from=${year}-01-01&to=${year}-12-31`);
  const dateById = new Map();
  for (const m of html.matchAll(/<td\b[^>]*>/g)) {
    const tag = m[0];
    const d = /data-date="(\d{4}-\d{2}-\d{2})"/.exec(tag);
    const id = /\bid="([^"]+)"/.exec(tag);
    if (d && id) dateById.set(id[1], d[1]);
  }
  const perDay = new Array(daysIn(year)).fill(0);
  let total = 0;
  let seen = 0;
  for (const m of html.matchAll(/<tool-tip\b[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
    const date = dateById.get(m[1]);
    if (!date || +date.slice(0, 4) !== year) continue;
    seen++;
    const n = /^\s*(\d[\d,]*)\s+contribution/i.exec(m[2]);
    const count = n ? parseInt(n[1].replace(/,/g, ''), 10) : 0;
    const [y, mo, d] = date.split('-').map(Number);
    perDay[dayOfYear(y, mo, d)] = count;
    total += count;
  }
  if (!seen) throw new Error('format du calendrier GitHub non reconnu');
  return { perDay, total };
}

/** Clone (ou met à jour) chaque dépôt en "bare" dans ~/.cache/gitwrapped. */
function syncGithubRepos(names, via) {
  const cache = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'gitwrapped');
  fs.mkdirSync(cache, { recursive: true });
  const dirs = [];
  names.forEach((full, i) => {
    process.stdout.write(`\r  ⬇️   GitHub ${i + 1}/${names.length} : ${full}\x1b[K`);
    const dir = path.join(cache, full.replace('/', '__') + '.git');
    if (fs.existsSync(path.join(dir, 'HEAD'))) {
      git(['fetch', '--quiet', '--prune', 'origin', '+refs/heads/*:refs/heads/*'], dir);
    } else if (via === 'gh') {
      spawnSync('gh', ['repo', 'clone', full, dir, '--', '--bare', '--quiet'], { stdio: 'ignore', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    } else {
      git(['clone', '--bare', '--quiet', `${GH_URL}/${full}.git`, dir]);
    }
    if (fs.existsSync(path.join(dir, 'HEAD'))) dirs.push(dir);
  });
  process.stdout.write(`\r  ⬇️   ${dirs.length} dépôts GitHub à jour (cache : ${cache})\x1b[K\n`);
  return dirs;
}

// ---------------------------------------------------------------------------
// Langages
// ---------------------------------------------------------------------------

const LANGS = {
  js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript',
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript',
  py: 'Python', ipynb: 'Python', rb: 'Ruby', php: 'PHP', go: 'Go', rs: 'Rust',
  java: 'Java', kt: 'Kotlin', kts: 'Kotlin', scala: 'Scala', swift: 'Swift',
  m: 'Objective-C', mm: 'Objective-C', c: 'C', h: 'C', cc: 'C++', cpp: 'C++',
  cxx: 'C++', hpp: 'C++', hh: 'C++', cs: 'C#', fs: 'F#', vb: 'Visual Basic',
  dart: 'Dart', lua: 'Lua', r: 'R', jl: 'Julia', ex: 'Elixir', exs: 'Elixir',
  erl: 'Erlang', hs: 'Haskell', clj: 'Clojure', ml: 'OCaml', zig: 'Zig',
  nim: 'Nim', sol: 'Solidity', vue: 'Vue', svelte: 'Svelte', astro: 'Astro',
  html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'SCSS', sass: 'SCSS', less: 'Less',
  sh: 'Shell', bash: 'Shell', zsh: 'Shell', fish: 'Shell', ps1: 'PowerShell',
  sql: 'SQL', graphql: 'GraphQL', gql: 'GraphQL', proto: 'Protobuf',
  md: 'Markdown', mdx: 'Markdown', tex: 'TeX', yml: 'YAML', yaml: 'YAML',
  toml: 'TOML', tf: 'Terraform', hcl: 'Terraform', nix: 'Nix', gd: 'GDScript',
  twig: 'Twig', blade: 'PHP', erb: 'Ruby', liquid: 'Liquid', elm: 'Elm',
  json: 'JSON', xml: 'XML',
};
const SPECIAL_FILES = { Dockerfile: 'Docker', Makefile: 'Makefile', Gemfile: 'Ruby', Rakefile: 'Ruby' };

// Fichiers générés qui gonfleraient artificiellement les stats.
const IGNORE_FILE = /(^|\/)(node_modules|vendor|dist|build|\.next|coverage|target)\/|(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock|Cargo\.lock|Gemfile\.lock|poetry\.lock|go\.sum|\.min\.(js|css)|\.map|\.snap)$/;

function langOf(file) {
  const base = file.split('/').pop();
  if (SPECIAL_FILES[base]) return SPECIAL_FILES[base];
  const dot = base.lastIndexOf('.');
  if (dot < 0) return null;
  return LANGS[base.slice(dot + 1).toLowerCase()] || null;
}

// ---------------------------------------------------------------------------
// Collecte
// ---------------------------------------------------------------------------

const GENERIC_NAME = /^(root|admin|administrator|user|ubuntu|ec2-user|pi|vagrant|unknown|github|git|test|you|your name|.*\[bot\]|github-actions|dependabot|renovate|web-flow)$/;
const GENERIC_EMAIL = /(^root@|^admin@|@localhost|\.local$|\.localdomain$|\[bot\]|^noreply@github\.com$|^you@example\.com$|^your\.?email@|actions@github\.com$)/;

/** Nom le plus probable : celui associé à ton email le plus utilisé. */
function mine0(emails, counts, byEmail) {
  const top = [...emails].sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0))[0];
  const n = top && [...(byEmail.get(top) || [])][0];
  return n ? n.replace(/\b\w/g, (c) => c.toUpperCase()) : null;
}

function collect(opts) {
  const log = (s) => process.stdout.write(s);
  log(`\n  🎁  Git Wrapped ${opts.year}\n`);
  log(opts.github
    ? `  🔒  Aucun compte, aucun envoi : GitHub est seulement lu (clone en lecture seule)\n\n`
    : `  🔒  100 % local — aucune connexion, aucun envoi de données\n\n`);
  log(`  🔎  Recherche des dépôts dans ${opts.roots.join(', ')} …`);

  const local = findRepos(opts.roots, opts.depth);
  log(` ${local.length} trouvés\n`);
  const repos = local.concat(opts.extraRepos || []);
  if (!repos.length) fail("Aucun dépôt git trouvé. Indique un dossier : gitwrapped ~/code");

  const since = `${opts.year}-01-01T00:00:00`;
  const until = `${opts.year + 1}-01-01T00:00:00`;

  // Identités de départ : config globale, config de chaque dépôt, options.
  const seedEmails = new Set(opts.emails.map((e) => e.toLowerCase()));
  const seedNames = new Set(opts.names.map((n) => n.toLowerCase()));
  const addSeed = (cwd) => {
    const e = git(['config', 'user.email'], cwd).trim().toLowerCase();
    const n = git(['config', 'user.name'], cwd).trim().toLowerCase();
    if (e) seedEmails.add(e);
    if (n) seedNames.add(n);
  };
  addSeed(os.homedir());
  for (const r of repos) addSeed(r);

  // Toutes les paires (nom, email) d'auteur de l'année, sur tous les dépôts.
  const byEmail = new Map(); // email -> Set(noms)
  const byName = new Map(); // nom -> Set(emails)
  const commitsByEmail = new Map();
  const emailsByRepo = new Map(); // dépôt -> Map(email -> commits)
  let i = 0;
  for (const dir of repos) {
    i++;
    log(`\r  👤  Recherche de tes identités ${i}/${repos.length}\x1b[K`);
    const out = git(['log', '--all', '--no-merges', `--since=${since}`, `--until=${until}`, '--format=%an%x1f%ae'], dir);
    const here = new Map();
    for (const line of out.split('\n')) {
      const [n, e] = line.split('\x1f');
      if (!e) continue;
      const name = n.trim().toLowerCase();
      const email = e.trim().toLowerCase();
      if (!byEmail.has(email)) byEmail.set(email, new Set());
      byEmail.get(email).add(name);
      if (!byName.has(name)) byName.set(name, new Set());
      byName.get(name).add(email);
      commitsByEmail.set(email, (commitsByEmail.get(email) || 0) + 1);
      here.set(email, (here.get(email) || 0) + 1);
    }
    emailsByRepo.set(dir, here);
  }

  const NOREPLY = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/;
  const localPart = (e) => e.split('@')[0].replace(/^\d+\+/, '');

  // Expansion : un email utilisé avec un de tes noms est à toi, un nom utilisé
  // avec un de tes emails aussi, et ainsi de suite. Les identités génériques
  // (root, bots, "Your Name"…) ne servent jamais de lien. Un pseudo (login,
  // compte GitHub) relie aussi les emails qui commencent par ce pseudo.
  const emails = new Set();
  const names = new Set();
  const expand = (seedE, seedN) => {
    const queue = [...[...seedE].map((e) => ['e', e]), ...[...seedN].map((n) => ['n', n])];
    while (queue.length) {
      const [kind, v] = queue.pop();
      if (kind === 'e') {
        if (emails.has(v) || GENERIC_EMAIL.test(v)) continue;
        emails.add(v);
        const gh = NOREPLY.exec(v);
        if (gh) queue.push(['n', gh[1]]);
        for (const n of byEmail.get(v) || []) queue.push(['n', n]);
      } else {
        if (!v || names.has(v) || GENERIC_NAME.test(v)) continue;
        names.add(v);
        for (const e of byName.get(v) || []) queue.push(['e', e]);
        if (!/\s/.test(v)) for (const e of byEmail.keys()) if (localPart(e) === v) queue.push(['e', e]);
      }
    }
  };

  const hadConfig = seedEmails.size + seedNames.size > 0;
  let ghHint = null;
  let login = '';
  try { login = os.userInfo().username.toLowerCase(); } catch { /* pas de login */ }
  if (opts.github) seedNames.add(opts.github.toLowerCase());

  const owners = new Map(); // propriétaire GitHub -> dépôts
  for (const r of repos) {
    const m = /github\.com[:/]+([^/]+)\//i.exec(git(['config', '--get', 'remote.origin.url'], r));
    if (!m) continue;
    const o = m[1].toLowerCase();
    if (!owners.has(o)) owners.set(o, { handle: m[1], dirs: [] });
    owners.get(o).dirs.push(r);
  }

  if (opts.allAuthors) {
    for (const e of byEmail.keys()) emails.add(e);
  } else {
    expand(seedEmails, seedNames);
    // Poste sans config git (école, machine partagée) : on part du login système.
    const usedHints = [];
    if (![...emails].some((e) => commitsByEmail.has(e)) && login) {
      expand([], [login]);
      if ([...emails].some((e) => commitsByEmail.has(e))) usedHints.push(login);
    }
    // Tes comptes GitHub : les propriétaires des dépôts où tu as fait au moins
    // la moitié des commits de l'année. Un projet d'un autre où tu as juste
    // contribué, ou que tu as seulement cloné, ne compte pas.
    for (let pass = 0; pass < 3; pass++) {
      const before = emails.size;
      for (const [o, { dirs }] of owners) {
        if (names.has(o) || GENERIC_NAME.test(o)) continue;
        const yours = dirs.some((d) => {
          let mineN = 0;
          let all = 0;
          for (const [e, n] of emailsByRepo.get(d) || []) {
            all += n;
            if (emails.has(e)) mineN += n;
          }
          return mineN > 0 && mineN * 2 >= all;
        });
        if (yours) expand([], [o]);
      }
      if (emails.size === before) break;
    }
    // Pseudo GitHub à suggérer : un compte dont le nom sert aussi d'auteur de commit.
    ghHint = ([...owners].find(([o]) => names.has(o) && (byName.has(o) || [...emails].some((e) => localPart(e) === o))) || [])[1]?.handle || null;
    if (!hadConfig && usedHints.length) log(`\r\x1b[K  💡  Pas d'email dans ta config git : identité devinée depuis ${usedHints.join(', ')}\n`);
  }
  for (const e of opts.excludeEmails) emails.delete(e.toLowerCase());
  log(`\r\x1b[K`);
  const found = [...emails].some((e) => commitsByEmail.has(e));
  if (!opts.allAuthors && !found) {
    const top = [...commitsByEmail].sort((a, b) => b[1] - a[1]).slice(0, 8);
    fail(`Impossible de savoir qui tu es (aucun email dans ta config git).\n\n`
      + (top.length ? `    Emails trouvés dans tes dépôts en ${opts.year} :\n${top.map(([e, n]) => `      ${e}  (${n})`).join('\n')}\n\n` : '')
      + `    Relance avec le tien : --email toi@exemple.com`);
  }

  const displayName = git(['config', '--global', 'user.name']).trim()
    || (mine0(emails, commitsByEmail, byEmail) || '');
  const mine = [...emails].filter((e) => commitsByEmail.has(e)).sort((a, b) => commitsByEmail.get(b) - commitsByEmail.get(a));
  if (opts.allAuthors) {
    log(`  👥  Tous les auteurs comptés (${byEmail.size} emails)\n`);
  } else {
    log(`  👤  ${mine.length} email${mine.length > 1 ? 's' : ''} de commit détecté${mine.length > 1 ? 's' : ''} :\n`);
    for (const e of mine) log(`        ${e}  (${commitsByEmail.get(e)})\n`);
    if (!mine.length) log(`        aucun commit en ${opts.year} avec : ${[...emails].join(', ')}\n`);
  }

  // Filtre côté git pour ne pas lire les stats des autres auteurs (gros dépôts).
  const authorArgs = opts.allAuthors ? [] : ['--fixed-strings', ...[...emails].map((e) => `--author=<${e}>`)];
  const seen = new Set();
  const commits = [];
  i = 0;
  for (const dir of repos) {
    i++;
    log(`\r  📦  Lecture des commits ${i}/${repos.length}\x1b[K`);
    const out = git([
      '-c', 'core.quotepath=off',
      'log', '--all', '--no-merges', '--regexp-ignore-case',
      `--since=${since}`, `--until=${until}`,
      ...authorArgs,
      '--pretty=format:%x1e%H%x1f%ae%x1f%an%x1f%aI%x1f%s',
      '--numstat',
    ], dir);
    if (!out) continue;
    let repoName = null;
    for (const chunk of out.split('\x1e')) {
      if (!chunk.trim()) continue;
      const nl = chunk.indexOf('\n');
      const header = nl < 0 ? chunk : chunk.slice(0, nl);
      const [hash, email, name, iso, subject] = header.split('\x1f');
      if (!hash || seen.has(hash)) continue;
      if (!opts.allAuthors && !emails.has((email || '').trim().toLowerCase())) continue;
      // Garde la date telle qu'elle a été écrite (heure locale de l'auteur).
      const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || '');
      if (!m || +m[1] !== opts.year) continue;
      seen.add(hash);
      repoName = repoName || repoDisplayName(dir);
      let add = 0;
      let del = 0;
      const langs = {};
      if (nl >= 0) {
        for (const line of chunk.slice(nl + 1).split('\n')) {
          const parts = line.split('\t');
          if (parts.length < 3 || parts[0] === '-') continue;
          const file = parts.slice(2).join('\t');
          if (IGNORE_FILE.test(file)) continue;
          const a = +parts[0] || 0;
          const d = +parts[1] || 0;
          add += a;
          del += d;
          const l = langOf(file);
          if (l) langs[l] = (langs[l] || 0) + a + d;
        }
      }
      commits.push({
        repo: repoName,
        y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5],
        subject: subject || '',
        add, del, langs,
      });
    }
  }
  log(`\r  📦  ${commits.length} commits lus dans ${repos.length} dépôts\x1b[K\n`);
  return { commits, repoCount: repos.length, author: displayName || mine[0] || '', ghHint };
}

// ---------------------------------------------------------------------------
// Statistiques
// ---------------------------------------------------------------------------

const STOP = new Set(`a an and are as at be by de des du en et for from in into is it la le les of on or pour que qui sur the this to un une with add added update updated use fix fixed wip merge remove removed more some ne pas au aux via when dans par avec plus`.split(' '));
const CONVENTIONAL = /^(feat|fix|chore|docs|style|refactor|perf|test|tests|build|ci|revert)(\(.+?\))?!?:/i;

function dayOfYear(y, mo, d) {
  return Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(y, 0, 1)) / 86400000);
}

function daysIn(year) {
  return Math.round((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000);
}

function computeStats(raw, opts) {
  const { commits } = raw;
  const year = opts.year;
  const daysInYear = daysIn(year);
  const perDay = new Array(daysInYear).fill(0);
  const hours = new Array(24).fill(0);
  const weekdays = new Array(7).fill(0); // lundi = 0
  const months = new Array(12).fill(0);
  const repos = {};
  const langs = {};
  const words = {};
  const types = {};
  let add = 0;
  let del = 0;
  let latest = null; // commit le plus tard dans la nuit
  let first = null;

  const nightScore = (c) => (c.h < 5 ? c.h + 24 : c.h) * 60 + c.mi;

  for (const c of commits) {
    const doy = dayOfYear(c.y, c.mo, c.d);
    perDay[doy]++;
    hours[c.h]++;
    weekdays[(new Date(Date.UTC(c.y, c.mo - 1, c.d)).getUTCDay() + 6) % 7]++;
    months[c.mo - 1]++;
    add += c.add;
    del += c.del;
    const r = (repos[c.repo] = repos[c.repo] || { commits: 0, add: 0, del: 0 });
    r.commits++;
    r.add += c.add;
    r.del += c.del;
    for (const [l, n] of Object.entries(c.langs)) langs[l] = (langs[l] || 0) + n;

    const conv = CONVENTIONAL.exec(c.subject);
    if (conv) types[conv[1].toLowerCase()] = (types[conv[1].toLowerCase()] || 0) + 1;
    const text = c.subject.replace(CONVENTIONAL, '').toLowerCase();
    for (const w of text.match(/[a-zà-ÿ][a-zà-ÿ0-9'-]{2,}/g) || []) {
      if (!STOP.has(w)) words[w] = (words[w] || 0) + 1;
    }
    if (!latest || nightScore(c) > nightScore(latest)) latest = c;
    const key = doy * 1440 + c.h * 60 + c.mi;
    if (!first || key < first.key) first = { key, c };
  }

  // Calendrier GitHub : complète les jours avec l'activité vue sur GitHub
  // (dépôts privés et projets absents de cette machine compris).
  if (opts.calendar) {
    opts.calendar.perDay.forEach((n, i) => {
      if (n > perDay[i]) {
        const extra = n - perDay[i];
        const dt = new Date(Date.UTC(year, 0, 1 + i));
        weekdays[(dt.getUTCDay() + 6) % 7] += extra;
        months[dt.getUTCMonth()] += extra;
        perDay[i] = n;
      }
    });
  }

  // Séries de jours consécutifs.
  let best = 0;
  let bestEnd = -1;
  let run = 0;
  perDay.forEach((n, i) => {
    run = n ? run + 1 : 0;
    if (run > best) {
      best = run;
      bestEnd = i;
    }
  });
  const activeDays = perDay.filter(Boolean).length;
  const busiest = perDay.reduce((b, n, i) => (n > perDay[b] ? i : b), 0);

  const fixCount = commits.filter((c) => /\b(fix|bug|hotfix|patch|oops|typo|corrige|répare)/i.test(c.subject)).length;
  const night = hours.slice(22).concat(hours.slice(0, 5)).reduce((a, b) => a + b, 0);
  const morning = hours.slice(5, 10).reduce((a, b) => a + b, 0);
  const weekend = weekdays[5] + weekdays[6];
  const total = commits.length || 1;

  const langList = Object.entries(langs)
    .filter(([l]) => !['JSON', 'XML', 'YAML', 'Markdown', 'TOML'].includes(l) || Object.keys(langs).length < 3)
    .sort((a, b) => b[1] - a[1]);
  const langTotal = langList.reduce((s, [, n]) => s + n, 0) || 1;

  const repoList = Object.entries(repos)
    .sort((a, b) => b[1].commits - a[1].commits)
    .map(([name, r], i) => ({ name: opts.hideRepos ? `projet-secret-${i + 1}` : name, ...r }));

  // Archétype de dev.
  const ratios = {
    night: night / total,
    morning: morning / total,
    weekend: weekend / total,
    fix: fixCount / total,
    refactor: add ? del / add : 0,
    polyglot: langList.filter(([, n]) => n / langTotal > 0.05).length,
    streak: best,
  };
  const archetypes = [
    { id: 'owl', score: ratios.night / 0.25 },
    { id: 'bird', score: ratios.morning / 0.2 },
    { id: 'weekend', score: ratios.weekend / 0.3 },
    { id: 'fixer', score: ratios.fix / 0.3 },
    { id: 'architect', score: ratios.refactor / 0.7 },
    { id: 'polyglot', score: ratios.polyglot / 5 },
    { id: 'marathon', score: ratios.streak / 21 },
    { id: 'builder', score: 1 },
  ].sort((a, b) => b.score - a.score);

  const fmtDate = (doy) => {
    const d = new Date(Date.UTC(year, 0, 1 + doy));
    return { m: d.getUTCMonth() + 1, d: d.getUTCDate() };
  };

  return {
    year,
    author: raw.author,
    generatedAt: new Date().toISOString(),
    totals: {
      commits: commits.length,
      add,
      del,
      activeDays,
      reposScanned: raw.repoCount,
      reposActive: repoList.length,
      contributions: opts.calendar ? opts.calendar.total : null,
    },
    perDay,
    hours,
    weekdays,
    months,
    repos: repoList.slice(0, 5),
    langs: langList.slice(0, 5).map(([name, n]) => ({ name, pct: Math.round((n / langTotal) * 1000) / 10 })),
    streak: { days: best, end: bestEnd >= 0 ? fmtDate(bestEnd) : null, start: bestEnd >= 0 ? fmtDate(bestEnd - best + 1) : null },
    busiest: { ...fmtDate(busiest), count: perDay[busiest] },
    latest: latest && { h: latest.h, mi: latest.mi, m: latest.mo, d: latest.d, subject: latest.subject.slice(0, 80), repo: opts.hideRepos ? null : latest.repo },
    first: first && { m: first.c.mo, d: first.c.d, h: first.c.h, mi: first.c.mi, subject: first.c.subject.slice(0, 80) },
    words: Object.entries(words).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([w, n]) => ({ w, n })),
    types: Object.entries(types).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t, n]) => ({ t, n })),
    fixCount,
    archetype: archetypes[0].id,
    ratios,
  };
}

// ---------------------------------------------------------------------------
// Démo
// ---------------------------------------------------------------------------

function demoData(opts) {
  let seed = 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const repoNames = ['moi/side-project', 'boite/api-backend', 'moi/dotfiles', 'boite/dashboard', 'moi/jeu-du-dimanche', 'moi/blog'];
  const repoW = [0.34, 0.26, 0.12, 0.14, 0.09, 0.05];
  const langSets = [
    { TypeScript: 6, CSS: 1 }, { Go: 5, SQL: 1 }, { Shell: 3, Lua: 1 },
    { TypeScript: 4, Svelte: 3 }, { Rust: 5 }, { Markdown: 3, HTML: 1 },
  ];
  const msgs = ['fix: login redirect', 'feat: add dark mode', 'refactor api client', 'wip', 'fix typo', 'feat: export csv',
    'update deps', 'please work', 'feat(ui): new onboarding', 'perf: cache queries', 'chore: cleanup', 'fix: flaky test',
    'feat: dashboard charts', 'docs: readme', 'refactor: split modules', 'fix: timezone bug'];
  const commits = [];
  const days = daysIn(opts.year);
  for (let doy = 0; doy < days; doy++) {
    const date = new Date(Date.UTC(opts.year, 0, 1 + doy));
    const wd = date.getUTCDay();
    let p = wd === 0 || wd === 6 ? 0.45 : 0.78;
    if (doy > 150 && doy < 175) p = 0.98; // grosse série en juin
    if (doy > 210 && doy < 228) p = 0.05; // vacances
    if (rnd() > p) continue;
    const n = 1 + Math.floor(rnd() * rnd() * 11);
    for (let k = 0; k < n; k++) {
      let x = rnd();
      let ri = 0;
      while (ri < repoW.length - 1 && (x -= repoW[ri]) > 0) ri++;
      const hr = rnd() < 0.35 ? [22, 23, 0, 1, 2][Math.floor(rnd() * 5)] : 9 + Math.floor(rnd() * 11);
      const a = Math.floor(rnd() * rnd() * 300);
      const langs = {};
      for (const [l, w] of Object.entries(langSets[ri])) langs[l] = Math.round(a * w * rnd());
      commits.push({
        repo: repoNames[ri], y: opts.year, mo: date.getUTCMonth() + 1, d: date.getUTCDate(),
        h: hr, mi: Math.floor(rnd() * 60), subject: msgs[Math.floor(rnd() * msgs.length)],
        add: a, del: Math.floor(a * rnd() * 0.7), langs,
      });
    }
  }
  return { commits, repoCount: 23, author: 'Dev Démo' };
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------

function render(stats) {
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'template', 'wrapped.html'), 'utf8');
  // Échappe "<" pour qu'aucun message de commit ne puisse casser le <script>.
  const json = JSON.stringify(stats).replace(/</g, '\\u003c');
  return tpl.replace('/*__GITWRAPPED_DATA__*/null', json);
}

function openFile(file) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', file] : [file];
  try {
    const child = require('child_process').spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    /* pas de navigateur : tant pis, le chemin est affiché */
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.github && !opts.demo) {
    process.stdout.write(`\n  🌐  Liste des dépôts GitHub de ${opts.github} …`);
    let list;
    try {
      list = await listGithubRepos(opts.github, opts.year);
    } catch (e) {
      fail(`GitHub : ${e.message}`);
    }
    process.stdout.write(` ${list.repos.length} modifiés en ${opts.year}${list.via === 'gh' ? ' (privés compris, via gh)' : ' (publics)'}\n`);
    opts.extraRepos = syncGithubRepos(list.repos, list.via);
    try {
      opts.calendar = await fetchContributions(opts.github, opts.year);
      process.stdout.write(`  📅  Calendrier GitHub : ${opts.calendar.total} contributions en ${opts.year} (privées comprises si activées sur ton profil)\n`);
    } catch (e) {
      process.stdout.write(`  ⚠️   Calendrier GitHub indisponible (${e.message})\n`);
    }
  }
  const raw = opts.demo ? demoData(opts) : collect(opts);
  if (!raw.commits.length && !(opts.calendar && opts.calendar.total)) {
    fail(`Aucun commit trouvé pour ${opts.year}. Essaie --email ton@autre-email.com ou --year ${opts.year - 1}`);
  }
  const stats = computeStats(raw, opts);
  const out = path.resolve(opts.out || `gitwrapped-${opts.year}.html`);
  fs.writeFileSync(out, render(stats));
  if (opts.json) fs.writeFileSync(out.replace(/\.html?$/, '') + '.json', JSON.stringify(stats, null, 2));

  process.stdout.write(`\n  ✨  Ton Wrapped est prêt : ${out}\n`);
  process.stdout.write(`      ${stats.totals.commits} commits · ${stats.totals.activeDays} jours actifs · ${stats.repos.length ? stats.repos[0].name : ''}\n\n`);
  if (!opts.github && raw.ghHint) {
    process.stdout.write(`  💡  Des projets GitHub qui ne sont pas sur cette machine ? Ajoute-les :\n`);
    process.stdout.write(`      npx github:SyanCode/GitWrapped --github ${raw.ghHint}\n\n`);
  }
  if (opts.open) openFile(out);
}

if (require.main === module) main().catch((e) => fail(e.message));

module.exports = { computeStats, demoData, render };
