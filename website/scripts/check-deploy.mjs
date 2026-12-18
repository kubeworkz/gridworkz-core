#!/usr/bin/env node
// Checks that gridworkz.com serves the latest main build: the build-log date
// is not older than main, the live build commit matches main, and the
// showcase pages are live.
const SITE = (process.env.SITE_URL || 'https://gridworkz.com').replace(/\/+$/, '');
const REPO = 'kubeworkz/gridworkz-core';
const TIMEOUT_MS = 30000;
const MONTHS = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
};

function fail(msg) {
  throw new Error(msg);
}

async function get(path) {
  let r;
  try {
    r = await fetch(`${SITE}${path}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
    });
  } catch (e) {
    fail(`${path}: ${e.message}`);
  }
  if (!r.ok) fail(`${path}: HTTP ${r.status}`);
  return await r.text();
}

async function latestMain() {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'gridworkz-check-deploy' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  let r;
  try {
    r = await fetch(`https://api.github.com/repos/${REPO}/commits/main`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers,
    });
  } catch (e) {
    fail(`GitHub main: ${e.message}`);
  }
  if (!r.ok) {
    const hint = r.status === 403 ? ' (set GITHUB_TOKEN if rate-limited)' : '';
    fail(`GitHub main: HTTP ${r.status}${hint}`);
  }
  const j = await r.json();
  if (!j.sha) fail('GitHub main: no commit SHA');
  return { sha: j.sha, date: String(j.commit?.committer?.date || '').slice(0, 10) };
}

function buildLogDate(html) {
  const m = html.match(/Updated\s+([A-Z][a-z]{2})\s+(\d{1,2}),\s+(\d{4})/);
  if (!m) fail('/build-log/: no "Updated <date>" line');
  const mm = MONTHS[m[1]];
  if (!mm) fail(`/build-log/: unknown month ${m[1]}`);
  return `${m[3]}-${mm}-${m[2].padStart(2, '0')}`;
}

function metaContent(html, name) {
  const tag = html.match(new RegExp(`<meta\\b[^>]*\\bname="${name}"[^>]*>`));
  if (!tag) return null;
  const m = tag[0].match(/\bcontent="([^"]*)"/);
  return m ? m[1] : null;
}

async function main() {
  const main = await latestMain();

  const log = await get('/build-log/');
  const built = buildLogDate(log);
  if (main.date && built < main.date) {
    fail(`stale deploy: build-log says Updated ${built}, latest main commit is ${main.date}`);
  }

  const home = await get('/');
  const live = metaContent(home, 'build-commit');
  if (!live) fail('the live site has no build-commit marker (old build or missing marker)');
  if (live !== main.sha) {
    fail(`stale deploy: live build is ${live.slice(0, 7)}, latest main is ${main.sha.slice(0, 7)}`);
  }

  const index = await get('/playground/showcase/');
  if (/data-showcase-unavailable/.test(index)) {
    fail('/playground/showcase/: showcase is unavailable on this deploy');
  }
  if (!/data-showcase-index/.test(index)) fail('/playground/showcase/: no showcase data marker');
  if (!/Model numbers/.test(index)) fail('/playground/showcase/: missing model-number banner');
  if (!/tracked CUDA Runtime entry points implemented/.test(index)) {
    fail('/playground/showcase/: missing conformance rate');
  }

  const sample = await get('/playground/showcase/01_vector_add/');
  if (!/data-showcase-sample="01_vector_add"/.test(sample)) {
    fail('/playground/showcase/01_vector_add/: no sample marker');
  }
  if (!/data-backend="simx"/.test(sample) || !/data-backend="rtlsim"/.test(sample)) {
    fail('/playground/showcase/01_vector_add/: missing backend sections');
  }

  console.log(`[deploy] build-log date ${built} is not older than main (${main.date})`);
  console.log(`[deploy] live build ${live.slice(0, 7)} matches main ${main.sha.slice(0, 7)}`);
  console.log('[deploy] showcase index and 01_vector_add are live');
}

try {
  await main();
} catch (e) {
  console.error(`[deploy] FAIL ${e.message}`);
  process.exitCode = 1;
}
