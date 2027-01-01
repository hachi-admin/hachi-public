/**
 * check-asset-version.js — refuse a dashboard change that ships without a new asset version.
 *
 * GitHub Pages serves these files with `max-age=600`, and index.html, app.js and dashboard.css
 * expire independently. That means a reader can hold new HTML against old JavaScript for up to
 * ten minutes — and, if a tab has been open, considerably longer. The symptom is a change that is
 * demonstrably live on the server and invisible in the browser, which is exactly what happened.
 *
 * The version query is what breaks that: a new `?v=` is a different URL, so the browser cannot
 * serve the old file. It only works if it is actually bumped, which is what this checks.
 *
 * Usage: node scripts/check-asset-version.js <base-ref>
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const base = process.argv[2] || 'origin/main';
const sh = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim();

let changed = [];
try {
  changed = sh(`git diff --name-only ${base}...HEAD`).split('\n').filter(Boolean);
} catch (err) {
  // Passing because the diff could not be computed is the same as not having the check at all,
  // and it would look green. Say so and fail.
  console.error(`✖ check-asset-version: could not diff against ${base} — ${err.message}`);
  console.error('  Does the workflow check out with fetch-depth: 0?');
  process.exit(1);
}

// Each page and the cached files it loads with a ?v=. A change to any of them must bump that page.
const PAGES = [
  { page: 'dash/index.html', assets: ['dash/app.js', 'dash/dashboard.css', 'shared/neu.css', 'shared/ui.js', 'shared/api-base.js'],
    pattern: /(?:app\.js|dashboard\.css|neu\.css|ui\.js|api-base\.js)\?v=(\d+)/g },
  { page: 'ops/index.html', assets: ['ops/ops.js', 'ops/api-client.js', 'ops/ops.css', 'shared/api-base.js'],
    pattern: /(?:ops\.js|api-client\.js|ops\.css|api-base\.js)\?v=(\d+)/g },
];

const versionOf = (src, pattern) => {
  const versions = [...src.matchAll(pattern)].map((m) => Number(m[1]));
  return versions.length ? Math.max(...versions) : 0;
};

let checked = 0;
let failed = false;
for (const { page, assets, pattern } of PAGES) {
  const touched = changed.filter((f) => assets.includes(f));
  if (!touched.length) continue;
  checked += touched.length;
  let before = 0;
  let isNew = false;
  try {
    before = versionOf(execSync(`git show ${base}:${page}`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }), pattern);
  } catch { isNew = true; }
  // A page that did not exist on the base has no cached copy to break.
  if (isNew) {
    console.log(`check-asset-version: ${page} is new`);
    continue;
  }
  const now = versionOf(readFileSync(page, 'utf8'), pattern);
  if (now <= before) {
    console.error(
      `\n✖ ${touched.join(', ')} changed but the asset version in ${page} is still ?v=${now}.\n` +
      `  Readers will keep the cached copy for up to 10 minutes, or longer with a tab open.\n` +
      `  Bump every ?v= in ${page} to ${before + 1}.\n`);
    failed = true;
    continue;
  }
  console.log(`check-asset-version: ${page}: ${touched.length} asset(s) changed, version ${before} → ${now}`);
}
if (failed) process.exit(1);
if (!checked) console.log('check-asset-version: no cached assets changed');
