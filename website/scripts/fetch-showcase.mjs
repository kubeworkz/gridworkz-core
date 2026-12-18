#!/usr/bin/env node
// Fetches the published showcase bundles before a build and checks them the
// same way fetch-modules.mjs checks its modules: every file is verified
// against the digest the branch publishes. The branch is written by
// tools/showcase/publish.sh in kubeworkz/grxcp on a passing SHOWCASE GATE.
//
// Output:
//   public/showcase/            the published manifest, records and traces,
//                               served beside the pages
//   .showcase/bundle.json       the build-time snapshot the pages render from
//
// On any failure both are removed, the page says so, and the build goes on.
// SHOWCASE_URL overrides the bundle branch base (http, https or file).
// SHOWCASE_RAW_URL overrides the raw repository base used for the source,
// workload and conformance files at the build commit.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEBSITE = resolve(HERE, '..');
const BASE = (process.env.SHOWCASE_URL || 'https://raw.githubusercontent.com/kubeworkz/grxcp/showcase').replace(/\/+$/, '');
const RAW = (process.env.SHOWCASE_RAW_URL || 'https://raw.githubusercontent.com/kubeworkz/grxcp').replace(/\/+$/, '');
const PUBLIC_OUT = join(WEBSITE, 'public/showcase');
const SNAPSHOT_OUT = join(WEBSITE, '.showcase/bundle.json');
const BRANCH_URL = 'https://github.com/kubeworkz/grxcp/tree/showcase';
const REPO = 'kubeworkz/grxcp';

const TIMEOUT_MS = 45000;
const HEX64 = /^[0-9a-f]{64}$/;
const SHA40 = /^[0-9a-f]{40}$/;
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const TOP_KEYS = new Set(['schema', 'created_at', 'backends']);
const BACKEND_KEYS = new Set(['schema', 'backend', 'build', 'grxcc', 'sysroot', 'created_at', 'items']);
const ITEM_KEYS = new Set(['name', 'kind', 'pass', 'mark', 'record', 'record_sha256', 'trace', 'trace_sha256']);

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function exactKeys(obj, keys, where) {
  assert(obj && typeof obj === 'object' && !Array.isArray(obj), `${where} is not an object`);
  const missing = [...keys].filter((k) => !(k in obj));
  const extra = Object.keys(obj).filter((k) => !keys.has(k));
  assert(missing.length === 0, `${where} is missing ${missing.join(', ')}`);
  assert(extra.length === 0, `${where} has unknown fields ${extra.join(', ')}`);
}

function urlFor(base, path) {
  const clean = base.replace(/\/+$/, '');
  const full = `${clean}/${path}`;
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
      throw new Error(`${path}: ${e.message}`);
    }
  }
  let r;
  try {
    r = await fetch(ref, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
    });
  } catch (e) {
    throw new Error(`${path}: ${e.message}`);
  }
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

function parseJson(bytes, where) {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch (e) {
    throw new Error(`${where}: invalid JSON (${e.message})`);
  }
}

function checkBackend(manifest, name) {
  exactKeys(manifest, BACKEND_KEYS, `${name}/manifest.json`);
  assert(manifest.schema === 1, `${name}: manifest schema is not 1`);
  assert(manifest.backend === name, `${name}: manifest names backend ${manifest.backend}`);
  assert(STAMP.test(manifest.created_at), `${name}: created_at is not a UTC timestamp`);
  assert(manifest.build && SHA40.test(manifest.build.sha), `${name}: build.sha is not a git SHA`);
  assert(typeof manifest.build.dirty === 'boolean', `${name}: build.dirty is not a boolean`);
  assert(manifest.grxcc && HEX64.test(manifest.grxcc.sha256 || ''), `${name}: grxcc.sha256 is not a sha256`);
  assert(manifest.sysroot && typeof manifest.sysroot === 'object', `${name}: sysroot is not an object`);
  assert(Array.isArray(manifest.items) && manifest.items.length > 0, `${name}: manifest items is empty`);

  const seen = new Set();
  for (const item of manifest.items) {
    exactKeys(item, ITEM_KEYS, `${name} item`);
    assert(SAFE_NAME.test(item.name), `${name}: bad item name ${JSON.stringify(item.name)}`);
    assert(!seen.has(item.name), `${name}: item ${item.name} is listed twice`);
    seen.add(item.name);
    assert(typeof item.kind === 'string' && item.kind, `${name}/${item.name}: kind is empty`);
    assert(typeof item.pass === 'boolean', `${name}/${item.name}: pass is not a boolean`);
    assert(typeof item.mark === 'string', `${name}/${item.name}: mark is not a string`);
    assert(item.record === `${item.name}.json`, `${name}/${item.name}: record is ${item.record}`);
    assert(item.trace === `${item.name}.trace.json`, `${name}/${item.name}: trace is ${item.trace}`);
    assert(HEX64.test(item.record_sha256 || ''), `${name}/${item.name}: bad record digest`);
    assert(HEX64.test(item.trace_sha256 || ''), `${name}/${item.name}: bad trace digest`);
  }
}

function checkRecord(rec, item, manifest, name) {
  const where = `${name}/${item.name}.json`;
  assert(rec && typeof rec === 'object', `${where}: not an object`);
  assert(rec.schema === 1, `${where}: schema is not 1`);
  assert(rec.sample === item.name, `${where}: sample is ${rec.sample}`);
  assert(rec.backend === manifest.backend, `${where}: backend is ${rec.backend}`);
  for (const key of ['build', 'grxcc', 'sysroot']) {
    assert(isDeepStrictEqual(rec[key], manifest[key]), `${where}: ${key} differs from the manifest`);
  }
  assert(rec.source && typeof rec.source.path === 'string' && rec.source.path.length > 0, `${where}: source.path is empty`);
  assert(!rec.source.path.startsWith('/') && !rec.source.path.split('/').includes('..'), `${where}: source.path escapes the repo`);
  assert(HEX64.test(rec.source.sha256 || ''), `${where}: source.sha256 is not a sha256`);
  assert(rec.trace && rec.trace.path === item.trace, `${where}: trace.path is not ${item.trace}`);
  assert(rec.trace.sha256 === item.trace_sha256, `${where}: trace digest differs from the manifest`);
  assert(rec.result && rec.result.pass === item.pass, `${where}: result.pass differs from the manifest`);
  assert(rec.result.mark === item.mark, `${where}: result.mark differs from the manifest`);
  assert(Number.isInteger(rec.result.exit_code), `${where}: result.exit_code is not an integer`);
  assert(typeof rec.result.stdout === 'string' && typeof rec.result.stderr === 'string', `${where}: result streams are not strings`);
  assert(STAMP.test(rec.recorded_at), `${where}: recorded_at is not a UTC timestamp`);
  assert(rec.device && typeof rec.device === 'object', `${where}: device is not an object`);
  assert(Array.isArray(rec.launches), `${where}: launches is not a list`);
  for (const l of rec.launches) {
    assert(l && typeof l.name === 'string', `${where}: launch has no name`);
    assert(l.cycles === null || Number.isFinite(l.cycles), `${where}: launch ${l.name} has bad cycles`);
  }
}

function parseConformance(text, sha) {
  const m = text.match(/\*\*(\d+) of (\d+) tracked CUDA Runtime entry points implemented \((\d+)%\)\.\*\*/);
  assert(m, `docs/conformance.md at ${sha.slice(0, 7)} has no headline`);
  return {
    implemented: Number(m[1]),
    total: Number(m[2]),
    percent: Number(m[3]),
    headline: `${m[1]} of ${m[2]} tracked CUDA Runtime entry points implemented (${m[3]}%).`,
    sha,
    url: `https://github.com/${REPO}/blob/${sha}/docs/conformance.md`,
  };
}

async function fetchShowcase() {
  const topBytes = await getBytes(BASE, 'manifest.json');
  const top = parseJson(topBytes, 'manifest.json');
  exactKeys(top, TOP_KEYS, 'published manifest');
  assert(top.schema === 1, 'published manifest schema is not 1');
  assert(STAMP.test(top.created_at), 'published manifest created_at is not a UTC timestamp');
  assert(top.backends && typeof top.backends === 'object' && !Array.isArray(top.backends), 'published manifest backends is not an object');
  const names = Object.keys(top.backends);
  assert(names.length > 0, 'published manifest has no backends');

  const workloadCache = new Map();
  const conformanceCache = new Map();
  const sourceCache = new Map();
  const backends = {};

  const getWorkload = (sha) => {
    if (!workloadCache.has(sha)) {
      workloadCache.set(sha, (async () => {
        const bytes = await getBytes(RAW, `${sha}/tools/showcase/workload.json`);
        const doc = parseJson(bytes, `workload.json at ${sha.slice(0, 7)}`);
        assert(doc.schema === 1 && Array.isArray(doc.items) && doc.items.length > 0, `workload.json at ${sha.slice(0, 7)} is not schema 1`);
        return doc;
      })());
    }
    return workloadCache.get(sha);
  };
  const getConformance = (sha) => {
    if (!conformanceCache.has(sha)) {
      conformanceCache.set(sha, (async () => {
        const bytes = await getBytes(RAW, `${sha}/docs/conformance.md`);
        return parseConformance(bytes.toString('utf8'), sha);
      })());
    }
    return conformanceCache.get(sha);
  };
  const getSource = (sha, path) => {
    const key = `${sha}:${path}`;
    if (!sourceCache.has(key)) {
      sourceCache.set(key, getBytes(RAW, `${sha}/${path}`));
    }
    return sourceCache.get(key);
  };

  for (const name of names) {
    assert(SAFE_NAME.test(name), `bad backend name ${JSON.stringify(name)}`);
    const entry = top.backends[name];
    exactKeys(entry, new Set(['manifest', 'sha256']), `published manifest backend ${name}`);
    assert(entry.manifest === `${name}/manifest.json`, `${name}: manifest path is ${entry.manifest}`);
    assert(HEX64.test(entry.sha256 || ''), `${name}: manifest digest is not a sha256`);

    const manifestBytes = await getBytes(BASE, entry.manifest);
    assert(sha256(manifestBytes) === entry.sha256, `${name}: manifest digest does not match the published manifest`);
    const manifest = parseJson(manifestBytes, entry.manifest);
    checkBackend(manifest, name);

    const sha = manifest.build.sha;
    const [workload, conformance] = await Promise.all([getWorkload(sha), getConformance(sha)]);
    const workloadByName = new Map(workload.items.map((w) => [w.name, w]));
    assert(workloadByName.size === workload.items.length, `${name}: workload lists an item twice`);
    assert(workloadByName.size === manifest.items.length,
      `${name}: workload has ${workloadByName.size} items but manifest has ${manifest.items.length}`);

    const records = {};
    const sources = {};
    const traces = {};
    const files = {};

    const loaded = await Promise.all(manifest.items.map(async (item) => {
      const [recordBytes, traceBytes] = await Promise.all([
        getBytes(BASE, `${name}/${item.record}`),
        getBytes(BASE, `${name}/${item.trace}`),
      ]);
      assert(sha256(recordBytes) === item.record_sha256, `${name}/${item.name}: record digest does not match the manifest`);
      assert(sha256(traceBytes) === item.trace_sha256, `${name}/${item.name}: trace digest does not match the manifest`);
      const rec = parseJson(recordBytes, `${name}/${item.record}`);
      checkRecord(rec, item, manifest, name);

      const w = workloadByName.get(item.name);
      assert(w, `${name}/${item.name}: not in the workload`);
      assert(w.kind === item.kind, `${name}/${item.name}: workload kind ${w.kind} is not ${item.kind}`);
      assert(w.source === rec.source.path, `${name}/${item.name}: workload source ${w.source} is not ${rec.source.path}`);

      const sourceBytes = await getSource(sha, rec.source.path);
      assert(sha256(sourceBytes) === rec.source.sha256, `${name}/${item.name}: source digest does not match the record`);
      return {
        item,
        rec,
        recordBytes,
        traceBytes,
        source: { path: rec.source.path, sha256: rec.source.sha256, text: sourceBytes.toString('utf8') },
      };
    }));

    for (const { item, rec, recordBytes, traceBytes, source } of loaded) {
      records[item.name] = rec;
      sources[item.name] = source;
      traces[item.name] = { path: item.trace, sha256: item.trace_sha256 };
      files[item.name] = { recordBytes, traceBytes };
    }

    backends[name] = {
      manifest,
      manifest_sha256: entry.sha256,
      manifestBytes,
      records,
      sources,
      traces,
      files,
      workload,
      conformance,
    };
  }

  const primaryName = ['simx', 'rtlsim', ...names].find((n) => names.includes(n));
  const primary = backends[primaryName];
  const workload = primary.workload.items;
  for (const name of names) {
    const w = backends[name].workload;
    assert(isDeepStrictEqual(w.items.map((i) => [i.name, i.kind, i.source]),
      workload.map((i) => [i.name, i.kind, i.source])),
    `${name}: workload differs from ${primaryName}`);
  }

  const snapshot = {
    schema: 1,
    fetched_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    source: { repo: REPO, branch: 'showcase', branch_url: BRANCH_URL },
    published_manifest_sha256: sha256(topBytes),
    published: top,
    workload,
    conformance: primary.conformance,
    backends: Object.fromEntries(names.map((name) => [name, {
      manifest: backends[name].manifest,
      manifest_sha256: backends[name].manifest_sha256,
      records: backends[name].records,
      sources: backends[name].sources,
      traces: backends[name].traces,
      conformance: backends[name].conformance,
    }])),
  };

  rmSync(PUBLIC_OUT, { recursive: true, force: true });
  rmSync(SNAPSHOT_OUT, { force: true });
  mkdirSync(PUBLIC_OUT, { recursive: true });
  mkdirSync(dirname(SNAPSHOT_OUT), { recursive: true });
  writeFileSync(join(PUBLIC_OUT, 'manifest.json'), topBytes);
  for (const name of names) {
    mkdirSync(join(PUBLIC_OUT, name), { recursive: true });
    writeFileSync(join(PUBLIC_OUT, name, 'manifest.json'), backends[name].manifestBytes);
    for (const item of backends[name].manifest.items) {
      const f = backends[name].files[item.name];
      writeFileSync(join(PUBLIC_OUT, name, item.record), f.recordBytes);
      writeFileSync(join(PUBLIC_OUT, name, item.trace), f.traceBytes);
    }
  }
  writeFileSync(SNAPSHOT_OUT, JSON.stringify(snapshot, null, 2) + '\n');

  const summary = names.map((n) => `${n}@${backends[n].manifest.build.sha.slice(0, 7)}`).join(', ');
  console.log(`[showcase] ${names.length} backend(s), ${workload.length} items each (${summary}), checked against the published manifest`);
}

try {
  await fetchShowcase();
} catch (e) {
  rmSync(PUBLIC_OUT, { recursive: true, force: true });
  rmSync(SNAPSHOT_OUT, { force: true });
  console.warn(`[showcase] not fetched (${e.message}); its page will say so`);
}
