// Applies SITE_MODE to a finished build (SPEC.md "Site modes"). Run after
// `astro build`, with the same SITE_MODE (and OUT_DIR, if set):
//   open    checks that no gate page was built; changes nothing.
//   locked  encrypts every HTML page except imprint and privacy with
//           SITE_PASSWORD, using the gate page as StatiCrypt's template.
//   closed  publishes the gate page as / and 404.html; deletes every other
//           page except imprint and privacy.
// Both locked and closed remove rss.xml, which would leak titles.
// Usage: SITE_MODE=locked SITE_PASSWORD=... node scripts/site-mode.mjs
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, mkdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { GATE_PATH, PUBLIC_PAGES, SITE_MODE } from '../src/lib/site-mode.mjs';

const OUT = process.env.OUT_DIR ?? 'dist';
const REMEMBER_DAYS = 30; // keep in sync with src/pages/[gate].astro
const MIN_PASSWORD = 12;
// StatiCrypt's salt is public (it ships in every locked page). A fixed salt keeps
// "Remember me" working across deploys; change it to log everyone out.
const { salt: SALT } = JSON.parse(readFileSync('scripts/staticrypt.json', 'utf8'));
const gateDir = join(OUT, GATE_PATH);
const gate = join(gateDir, 'index.html');
let pruneAssets = false;

const fail = (msg) => {
  console.error(`[site-mode] ${msg}`);
  process.exit(1);
};
const htmlFiles = () =>
  readdirSync(OUT, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.html'))
    .map((f) => f.replace(/\\/g, '/'));
const removeEmptyDirs = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const p = join(dir, e.name);
    removeEmptyDirs(p);
    if (readdirSync(p).length === 0) rmSync(p, { recursive: true });
  }
};

if (!existsSync(OUT)) fail(`${OUT}/ does not exist. Run astro build first.`);

if (SITE_MODE === 'open') {
  if (existsSync(gateDir)) fail(`${gateDir} exists in open mode. Was the build run with another SITE_MODE?`);
  console.log('[site-mode] open: nothing to do');
  process.exit(0);
}

// Checked before anything changes, so a missing password leaves the build untouched.
const password = process.env.SITE_PASSWORD ?? '';
if (SITE_MODE === 'locked' && password.length < MIN_PASSWORD) {
  fail(`locked mode needs SITE_PASSWORD with at least ${MIN_PASSWORD} characters.`);
}
if (!existsSync(gate)) fail(`${gate} is missing. Build with the same SITE_MODE (${SITE_MODE}).`);
rmSync(join(OUT, 'rss.xml'), { force: true });

// Set the gate and the public pages aside, so they are neither deleted nor encrypted.
// Inside the project, so moving the build there is a rename on the same disk.
const aside = mkdtempSync('.site-mode-');
const keep = PUBLIC_PAGES.filter((p) => existsSync(join(OUT, p)));
for (const p of keep) {
  mkdirSync(dirname(join(aside, p)), { recursive: true });
  renameSync(join(OUT, p), join(aside, p));
}
const template = join(aside, 'gate.html');
renameSync(gate, template);

if (SITE_MODE === 'closed') {
  for (const f of htmlFiles()) rmSync(join(OUT, f));
  copyFileSync(template, join(OUT, 'index.html'));
  copyFileSync(template, join(OUT, '404.html'));
  pruneAssets = true;
} else {
  // StatiCrypt writes <-d>/<input folder name>/<path>. So the build moves into
  // a staging folder under its own name, and comes back encrypted.
  const staged = join(aside, basename(resolve(OUT)));
  renameSync(OUT, staged);
  const run = spawnSync(
    resolve('node_modules/.bin/staticrypt'),
    [staged, '-r', '-d', dirname(resolve(OUT)), '-t', template, '-s', SALT, '-c', 'false', '--remember', String(REMEMBER_DAYS), '--short'],
    { env: { ...process.env, STATICRYPT_PASSWORD: password }, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' },
  );
  if (run.status !== 0) fail(`staticrypt exited ${run.status}`);
}

for (const p of keep) {
  mkdirSync(dirname(join(OUT, p)), { recursive: true });
  renameSync(join(aside, p), join(OUT, p));
}
rmSync(aside, { recursive: true, force: true });
if (pruneAssets) {
  // Closed: drop built assets (project images and the like) that no remaining page uses.
  const assets = join(OUT, '_astro');
  const used = new Set();
  const scan = (file) => {
    for (const [, name] of readFileSync(file, 'utf8').matchAll(/\/_astro\/([^"'()\s?#]+)/g)) {
      if (used.has(name) || !existsSync(join(assets, name))) continue;
      used.add(name);
      if (/\.(css|js)$/.test(name)) scan(join(assets, name));
    }
  };
  for (const f of htmlFiles()) scan(join(OUT, f));
  if (existsSync(assets)) {
    for (const f of readdirSync(assets, { recursive: true, encoding: 'utf8' })) {
      if (!used.has(f.replace(/\\/g, '/')) && !statSync(join(assets, f)).isDirectory()) rmSync(join(assets, f));
    }
  }
}
removeEmptyDirs(OUT);
console.log(`[site-mode] ${SITE_MODE}: ${htmlFiles().join(', ')}`);
