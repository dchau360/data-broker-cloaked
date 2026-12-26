// Refreshes core/data/github-registry.json and github-manifest.json, the offline copy of the GitHub broker registry.
// Usage: npm run update:registry. Then set REGISTRY_SNAPSHOT_COUNT in shared/registry.ts to the printed count.
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const BASE = 'https://raw.githubusercontent.com/markramm/data-broker-registry/main/data';
const DATA = new URL('../core/data/', import.meta.url);

async function download(name) {
  const response = await fetch(`${BASE}/${name}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${name} answered HTTP ${response.status}`);
  return response.json();
}

/** Must stay in step with canonicalForHash in core/registry-sync.ts. */
const serialize = (value) => {
  if (Array.isArray(value)) return `[${value.map(serialize).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${serialize(value[key])}`).join(',')}}`;
};
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const contentHash = (brokers) => {
  const canonical = serialize(brokers.map(({ last_verified: _, ...rest }) => rest).sort(byId));
  return `sha256:${createHash('sha256').update(canonical).digest('hex')}`;
};

const [{ _meta, brokers }, manifest] = await Promise.all([download('brokers.json'), download('manifest.json')]);
const actual = contentHash(brokers);
if (manifest.content_hash !== _meta.content_hash || manifest.content_hash !== actual) {
  throw new Error(
    `Nothing was saved, because the hashes differ: manifest ${manifest.content_hash}, brokers.json ${_meta.content_hash}, computed ${actual}`,
  );
}

const meta = {
  source: `${BASE}/brokers.json`,
  license: 'CC BY-NC-SA 4.0, https://creativecommons.org/licenses/by-nc-sa/4.0/',
  attribution: _meta.attribution,
  changes: 'Only the layout: one broker per line. Every field is kept, so that content_hash can be checked.',
  dataset_version: _meta.dataset_version,
  content_hash: _meta.content_hash,
};
// One broker per line, so that updates can be reviewed as a diff.
const lines = brokers.map((broker) => JSON.stringify(broker));
await writeFile(new URL('github-registry.json', DATA), `{"_meta":${JSON.stringify(meta)},"brokers":[\n${lines.join(',\n')}\n]}\n`);
await writeFile(new URL('github-manifest.json', DATA), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`Saved ${lines.length} brokers (dataset ${manifest.dataset_version}, verified ${actual})`);
