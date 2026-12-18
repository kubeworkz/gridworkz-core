#!/usr/bin/env node
// Build check for the showcase pages.
//
// Fails when a page's data differs from the fetched bundle, when a rendered
// value is missing, or when the published showcase manifest on the branch has
// moved since the bundle was fetched (a stale bundle).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import {
  loadShowcase, buildIndexModel, buildSampleModel, listSamples, fmtDate, shortSha,
} from '../src/lib/showcase.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEBSITE = resolve(HERE, '..');
const DIST = join(WEBSITE, 'dist');
const PAGES = join(DIST, 'playground/showcase');
const PUBLISHED = join(WEBSITE, 'public/showcase');
const BASE = (process.env.SHOWCASE_URL || 'https://raw.githubusercontent.com/kubeworkz/grxcp/showcase').replace(/\/+$/, '');
const TIMEOUT_MS = 45000;

function fail(msg) {
  throw new Error(msg);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function urlFor(base, path) {
  const full = `${base.replace(/\/+$/, '')}/${path}`;
  if (full.startsWith('file://')) return full;
  const u = new URL(full);
  u.searchParams.set('cb', String(Date.now()));
  return u.toString();
}

async function getBytes(base, path) {
  const ref = urlFor(base, path);
  if (ref.startsWith('file://')) {
    try {
      return readFileSync(fileURLToPath(ref));
    } catch (e) {
      throw new Error(`published ${path}: ${e.message}`);
    }
  }
  let r;
  try {
    r = await fetch(ref, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
    });
  } catch (e) {
    throw new Error(`published ${path}: ${e.message}`);
  }
  if (!r.ok) throw new Error(`published ${path}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

function extractJson(html, id, where) {
  const re = new RegExp(`<script[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)<\\/script>`);
  const m = html.match(re);
  if (!m) fail(`${where}: missing ${id}`);
  try {
    return JSON.parse(m[1]);
  } catch (e) {
    fail(`${where}: ${id} is not JSON (${e.message})`);
  }
}

function decodeEntities(s) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, key) => {
    if (key in named) return named[key];
    if (key[0] === '#') {
      const code = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return m;
  });
}

function visibleText(html) {
  const main = (html.match(/<main[^>]*>([\s\S]*?)<\/main>/) || ['', ''])[1];
  return decodeEntities(main
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

const norm = (s) => String(s).replace(/\s+/g, ' ').trim();

function sampleDirs() {
  if (!existsSync(PAGES)) return [];
  return readdirSync(PAGES, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(PAGES, e.name, 'index.html')))
    .map((e) => e.name)
    .sort();
}

function checkPublishedFiles(snapshot) {
  const top = join(PUBLISHED, 'manifest.json');
  if (!existsSync(top)) fail('public/showcase/manifest.json is missing');
  if (sha256(readFileSync(top)) !== snapshot.published_manifest_sha256) {
    fail('public/showcase/manifest.json does not match the fetched snapshot');
  }
  for (const [name, b] of Object.entries(snapshot.backends)) {
    const dir = join(PUBLISHED, name);
    const manifestPath = join(dir, 'manifest.json');
    if (!existsSync(manifestPath)) fail(`public/showcase/${name}/manifest.json is missing`);
    if (sha256(readFileSync(manifestPath)) !== b.manifest_sha256) {
      fail(`public/showcase/${name}/manifest.json does not match the snapshot`);
    }
    for (const item of b.manifest.items) {
      for (const [file, digest] of [[item.record, item.record_sha256], [item.trace, item.trace_sha256]]) {
        const p = join(dir, file);
        if (!existsSync(p)) fail(`public/showcase/${name}/${file} is missing`);
        if (sha256(readFileSync(p)) !== digest) {
          fail(`public/showcase/${name}/${file} does not match the manifest digest`);
        }
      }
    }
  }
}

async function checkPublished(snapshot) {
  const liveBytes = await getBytes(BASE, 'manifest.json');
  const liveSha = sha256(liveBytes);
  if (liveSha !== snapshot.published_manifest_sha256) {
    fail(`stale bundle: the published showcase manifest changed since fetch ` +
      `(fetched ${snapshot.published_manifest_sha256.slice(0, 12)}, live ${liveSha.slice(0, 12)})`);
  }
  let live;
  try {
    live = JSON.parse(liveBytes.toString('utf8'));
  } catch (e) {
    fail(`published showcase manifest is not JSON (${e.message})`);
  }
  const liveBackends = live.backends || {};
  const fetchedBackends = snapshot.published.backends || {};
  const names = new Set([...Object.keys(liveBackends), ...Object.keys(fetchedBackends)]);
  for (const name of names) {
    const l = liveBackends[name];
    const f = fetchedBackends[name];
    if (!l || !f) fail(`stale bundle: backend ${name} is only in one manifest`);
    if (l.sha256 !== f.sha256) fail(`stale bundle: backend ${name} manifest digest changed`);
    const bBytes = await getBytes(BASE, l.manifest);
    if (sha256(bBytes) !== l.sha256) {
      fail(`stale bundle: live ${name} manifest does not match the published manifest digest`);
    }
    const snap = snapshot.backends[name];
    if (!snap) fail(`stale bundle: the fetched snapshot has no backend ${name}`);
    if (snap.manifest_sha256 !== l.sha256) {
      fail(`stale bundle: the page bundle for ${name} is not the manifest the branch publishes`);
    }
  }
}

function backendAttrs(html) {
  const out = [];
  for (const m of html.matchAll(/<article\b[^>]*>/g)) {
    const tag = m[0];
    if (!/\bclass="[^"]*\bbackend\b/.test(tag)) continue;
    const attr = (key) => {
      const a = tag.match(new RegExp(`\\b${key}="([^"]*)"`));
      return a ? a[1] : null;
    };
    out.push({
      name: attr('data-backend'),
      sha: attr('data-build-sha'),
      created_at: attr('data-created-at'),
    });
  }
  return out;
}

function checkSampleVisible(html, model, where) {
  const text = visibleText(html);
  const need = (value, why) => {
    const v = norm(value);
    if (v && !text.includes(v)) fail(`${where}: missing ${why}: ${JSON.stringify(v)}`);
  };
  need(model.conformance.headline, 'conformance headline');
  need(model.kind, 'kind');
  for (const b of model.backends) {
    need(b.name, 'backend');
    need(b.build.sha, 'build SHA');
    need(fmtDate(b.created_at), 'bundle date');
    need(fmtDate(b.recorded_at), 'record date');
    need(b.mark, 'pass mark');
    for (const stream of [b.stdout, b.stderr]) {
      for (const line of String(stream).split('\n')) need(line, `${b.name} output line`);
    }
    for (const l of b.launches) {
      need(l.name, 'launch name');
      need(l.cycles === null ? 'no counter' : l.cycles, 'launch cycles');
    }
  }
}

function checkIndexVisible(html, model) {
  const text = visibleText(html);
  const need = (value, why) => {
    const v = norm(value);
    if (v && !text.includes(v)) fail(`index: missing ${why}: ${JSON.stringify(v)}`);
  };
  need(model.conformance.headline, 'conformance headline');
  for (const b of model.backends) {
    need(b.name, 'backend');
    need(b.build.sha, 'build SHA');
    need(fmtDate(b.created_at), 'bundle date');
  }
  for (const item of model.items) {
    need(item.title, 'item title');
    for (const b of item.backends) {
      need(b.name, 'item backend');
      need(shortSha(b.build_sha), 'item build');
      need(fmtDate(b.created_at), 'item date');
      need(b.mark, 'item mark');
    }
  }
}

async function main() {
  const snapshot = loadShowcase();
  const indexPath = join(PAGES, 'index.html');
  if (!snapshot) {
    if (!existsSync(indexPath)) fail('no showcase index page was built');
    const html = readFileSync(indexPath, 'utf8');
    if (!/data-showcase-unavailable/.test(html)) {
      fail('no bundle snapshot exists but the showcase index does not say it is unavailable');
    }
    const dirs = sampleDirs();
    if (dirs.length) fail(`no bundle snapshot exists but sample pages were built: ${dirs.join(', ')}`);
    console.log('[showcase] no bundle on this deploy; check skipped');
    return;
  }

  checkPublishedFiles(snapshot);
  await checkPublished(snapshot);

  if (!existsSync(indexPath)) fail('showcase index page is missing');
  const indexHtml = readFileSync(indexPath, 'utf8');
  if (!/data-showcase-index/.test(indexHtml)) fail('showcase index has no page data marker');
  const indexModel = buildIndexModel(snapshot);
  const gotIndex = extractJson(indexHtml, 'showcase-index-data', 'index');
  if (!isDeepStrictEqual(gotIndex, indexModel)) {
    fail('index page data does not match the bundle');
  }
  checkIndexVisible(indexHtml, indexModel);

  const samples = listSamples(snapshot);
  for (const name of samples) {
    const p = join(PAGES, name, 'index.html');
    if (!existsSync(p)) fail(`missing sample page ${name}`);
    const html = readFileSync(p, 'utf8');
    const marker = html.match(/data-showcase-sample="([^"]+)"/);
    if (!marker || marker[1] !== name) fail(`${name}: page marker is missing or wrong`);
    const expected = buildSampleModel(snapshot, name);
    const got = extractJson(html, 'showcase-sample-data', name);
    if (!isDeepStrictEqual(got, expected)) fail(`${name}: page data does not match the bundle`);
    const attrs = backendAttrs(html);
    const wantAttrs = expected.backends.map((b) => ({
      name: b.name, sha: b.build.sha, created_at: b.created_at,
    }));
    if (!isDeepStrictEqual(attrs, wantAttrs)) {
      fail(`${name}: backend, build SHA or date on the page differs from the bundle`);
    }
    checkSampleVisible(html, expected, name);
  }

  const built = sampleDirs();
  const extra = built.filter((n) => !samples.includes(n));
  if (extra.length) fail(`built pages not in the bundle: ${extra.join(', ')}`);
  const missing = samples.filter((n) => !built.includes(n));
  if (missing.length) fail(`bundle items with no page: ${missing.join(', ')}`);

  const summary = Object.entries(snapshot.backends)
    .map(([name, b]) => `${name}@${shortSha(b.manifest.build.sha)}`).join(', ');
  console.log(`[showcase] pages match the bundle (${summary}) and the published manifest`);
}

try {
  await main();
} catch (e) {
  console.error(`[showcase] FAIL ${e.message}`);
  process.exitCode = 1;
}
