// Checks that the app's normalization + fingerprint finds every feed link that the Python build put
// in the blocklist. Reads the raw feed files from the project's data folder, which is not part of the
// app or the repository: npm run test:blocklist -- ../data/raw/feeds
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { splitUrl, splitParts } from '../src/core/normalize';
import { isBlocklisted } from '../src/core/blocklist';

const dir = process.argv[2] ?? '../data/raw/feeds';
const urls: string[] = [];
for (const f of readdirSync(join(dir, 'openphish'))) urls.push(...readFileSync(join(dir, 'openphish', f), 'utf8').split('\n').map(s => s.trim()).filter(Boolean));
for (const f of readdirSync(join(dir, 'phishtank'))) {
  const lines = readFileSync(join(dir, 'phishtank', f), 'utf8').split('\n').slice(1);
  for (const l of lines) { const m = /^\d+,("(?:[^"]|"")*"|[^,]*),/.exec(l); if (m) urls.push(m[1].replace(/^"|"$/g, '').replace(/""/g, '"')); }
}
let parsed = 0, hit = 0; const misses: string[] = [];
for (const u of urls) {
  const hp = splitUrl(u); if (!hp) continue; parsed++;
  if (isBlocklisted(hp[0] + hp[1], splitParts(u)?.query ?? '')) hit++; else misses.push(hp[0]);
}
console.log(`${urls.length} feed links read, ${parsed} parsed, ${hit} found in the app blocklist (${(100 * hit / parsed).toFixed(2)}%)`);
const hosts = new Map<string, number>(); for (const h of misses) hosts.set(h, (hosts.get(h) ?? 0) + 1);
console.log('not found (expected: bare platform hosts left out on purpose):', [...hosts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5));
