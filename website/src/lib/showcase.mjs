// Reads the showcase snapshot written by scripts/fetch-showcase.mjs and turns
// it into page data. Pages render only this data; scripts/check-showcase.mjs
// compares each built page with the same functions.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const GRXCP_REPO = 'kubeworkz/grxcp';
export const SHOWCASE_BRANCH_URL = `https://github.com/${GRXCP_REPO}/tree/showcase`;

export const DEVICE_ROWS = [
  ['name', 'Device'],
  ['backend', 'Backend'],
  ['computeCapability', 'Compute capability'],
  ['warpSize', 'Warp size'],
  ['warpsPerSM', 'Warps per SM'],
  ['multiProcessorCount', 'SMs'],
  ['clusterCount', 'Clusters'],
  ['socketSize', 'Socket size'],
  ['issueWidth', 'Issue width'],
  ['maxThreadsPerBlock', 'Max threads per block'],
  ['totalGlobalMem', 'Global memory (bytes)'],
  ['sharedMemPerSM', 'Shared memory per SM (bytes)'],
  ['cacheLineSize', 'Cache line (bytes)'],
  ['clockRateMHz', 'Clock (MHz)'],
  ['peakMemoryBandwidthMBs', 'Peak memory bandwidth (MB/s)'],
  ['unifiedAddressing', 'Unified addressing'],
  ['managedMemory', 'Managed memory'],
  ['capabilities', 'Capabilities'],
  ['warpShuffleIsEmulated', 'Warp shuffle emulated'],
  ['eventTimingIsDeviceSide', 'Event timing is device side'],
  ['constantMemoryIsGlobal', 'Constant memory is global'],
];

export const ANALOG_ROWS = [
  ['emulated', 'Analog GEMM emulated'],
  ['tilePresent', 'Photonic tile present'],
  ['activationBits', 'Activation bits'],
  ['weightBits', 'Weight bits'],
  ['adcBits', 'ADC bits'],
  ['impairments', 'Impairments'],
  ['calibrationValid', 'Calibration valid'],
  ['tileRows', 'Tile rows'],
  ['tileCols', 'Tile columns'],
];

export const KIND_NOTES = {
  sample: 'Passed means the program checked its computed values against a host reference.',
  library: "This is the bench's own verdict. It is red on this sysroot by design.",
  sanitizer: 'This run passes when grx-sanitize finds the planted bug at its source line.',
};

function snapshotPath() {
  if (process.env.SHOWCASE_SNAPSHOT) return resolve(process.env.SHOWCASE_SNAPSHOT);
  const candidates = [
    resolve(process.cwd(), '.showcase/bundle.json'),
    resolve(process.cwd(), 'website/.showcase/bundle.json'),
  ];
  return candidates.find((p) => existsSync(p)) || candidates[0];
}

export function loadShowcase() {
  const path = snapshotPath();
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function shortSha(sha) {
  return String(sha || '').slice(0, 7);
}

export function fmtDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-US', { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' }) + ' UTC';
}

export function formatValue(v) {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return String(v);
}

export function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function orderedBackends(snapshot) {
  const names = Object.keys(snapshot.backends);
  const preferred = ['simx', 'rtlsim'];
  return [
    ...preferred.filter((n) => names.includes(n)),
    ...names.filter((n) => !preferred.includes(n)).sort(),
  ];
}

function builtUrl(sha, path) {
  return `https://github.com/${GRXCP_REPO}/blob/${sha}/${path}`;
}

export function listSamples(snapshot) {
  return snapshot.workload.map((item) => item.name);
}

export function buildSampleModel(snapshot, name) {
  const item = snapshot.workload.find((i) => i.name === name);
  if (!item) throw new Error(`showcase workload has no item ${name}`);
  const backends = orderedBackends(snapshot).map((bname) => {
    const b = snapshot.backends[bname];
    const rec = b.records[name];
    if (!rec) throw new Error(`showcase backend ${bname} has no record for ${name}`);
    const src = b.sources[name];
    const manifestItem = b.manifest.items.find((i) => i.name === name);
    return {
      name: bname,
      manifest_sha256: b.manifest_sha256,
      created_at: b.manifest.created_at,
      recorded_at: rec.recorded_at,
      build: rec.build,
      grxcc: rec.grxcc,
      sysroot: rec.sysroot,
      pass: rec.result.pass,
      mark: rec.result.mark,
      exit_code: rec.result.exit_code,
      stdout: rec.result.stdout,
      stderr: rec.result.stderr,
      launches: rec.launches.map((l) => ({ name: l.name, cycles: l.cycles })),
      device: rec.device,
      source: {
        path: rec.source.path,
        sha256: rec.source.sha256,
        text: src.text,
        url: builtUrl(rec.build.sha, rec.source.path),
      },
      trace: {
        path: rec.trace.path,
        sha256: rec.trace.sha256,
        url: `/showcase/${bname}/${rec.trace.path}`,
      },
      record: {
        path: manifestItem.record,
        sha256: manifestItem.record_sha256,
        url: `/showcase/${bname}/${manifestItem.record}`,
      },
      conformance: b.conformance,
    };
  });
  const first = backends[0];
  return {
    schema: 1,
    sample: name,
    title: item.title || name,
    kind: item.kind,
    source_path: first.source.path,
    conformance: snapshot.conformance,
    published: {
      manifest_sha256: snapshot.published_manifest_sha256,
      created_at: snapshot.published.created_at,
      fetched_at: snapshot.fetched_at,
      branch_url: snapshot.source.branch_url,
    },
    item_count: snapshot.workload.length,
    backends,
  };
}

export function buildIndexModel(snapshot) {
  const backends = orderedBackends(snapshot);
  const kinds = {};
  for (const item of snapshot.workload) kinds[item.kind] = (kinds[item.kind] || 0) + 1;
  const items = snapshot.workload.map((item) => {
    const first = snapshot.backends[backends[0]];
    const rec = first.records[item.name];
    return {
      name: item.name,
      kind: item.kind,
      title: item.title || item.name,
      source_path: rec ? rec.source.path : item.source,
      backends: backends.map((bname) => {
        const b = snapshot.backends[bname];
        const r = b.records[item.name];
        const mi = b.manifest.items.find((i) => i.name === item.name);
        return {
          name: bname,
          manifest_sha256: b.manifest_sha256,
          build_sha: r.build.sha,
          build_dirty: r.build.dirty,
          created_at: b.manifest.created_at,
          recorded_at: r.recorded_at,
          pass: r.result.pass,
          mark: r.result.mark,
          record_sha256: mi.record_sha256,
          trace_sha256: mi.trace_sha256,
        };
      }),
    };
  });
  return {
    schema: 1,
    conformance: snapshot.conformance,
    published: {
      manifest_sha256: snapshot.published_manifest_sha256,
      created_at: snapshot.published.created_at,
      fetched_at: snapshot.fetched_at,
      branch_url: snapshot.source.branch_url,
    },
    item_count: snapshot.workload.length,
    kinds,
    backends: backends.map((bname) => {
      const b = snapshot.backends[bname];
      return {
        name: bname,
        manifest_sha256: b.manifest_sha256,
        created_at: b.manifest.created_at,
        build: b.manifest.build,
        grxcc: b.manifest.grxcc,
        sysroot: b.manifest.sysroot,
        conformance: b.conformance,
      };
    }),
    items,
  };
}
