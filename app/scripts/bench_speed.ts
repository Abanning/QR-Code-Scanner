// Speed and memory benchmark for the on-device analysis pipeline (run on the development computer).
// Usage, from app/:  npx tsx scripts/bench_speed.ts
// Times analyze() (parser, blocklist, rules, features, and model) and the model's forward pass alone
// over the 346 golden reference links plus both hand-collected rounds, and reports the JS heap.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/core/analyze';
import { extract } from '../src/core/features';
import { score } from '../src/core/model';
import { splitUrl, registeredDomain } from '../src/core/normalize';

// fileURLToPath decodes %20 and similar, so paths with spaces work
const root = fileURLToPath(new URL('../../', import.meta.url));
const golden = JSON.parse(readFileSync(new URL('../src/model/golden.json', import.meta.url), 'utf8')).cases;
const lines = (f: string) => readFileSync(root + f, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
const links: string[] = [...golden.map((c: any) => c.url ?? c.input ?? c.link).filter(Boolean),
  ...lines('data/raw/self_gathered/links.txt'), ...lines('data/raw/self_gathered/links_round2.txt')];
const N = 200_000;

for (let i = 0; i < 20_000; i++) analyze(links[i % links.length]);          // warm-up
let t = process.hrtime.bigint();
for (let i = 0; i < N; i++) analyze(links[i % links.length]);
const full = Number(process.hrtime.bigint() - t) / N / 1000;

const parts = links.map(u => splitUrl(u)).filter(Boolean) as [string, string][];
const vecs = parts.map(([h, p]) => extract(h, p, registeredDomain(h)));
t = process.hrtime.bigint();
for (let i = 0; i < N; i++) score(vecs[i % vecs.length]);
const fwd = Number(process.hrtime.bigint() - t) / N / 1000;

const mem = process.memoryUsage();
console.log(`machine: ${os.cpus()[0]?.model} (${os.platform()} ${os.arch()}), Node ${process.version}`);
console.log(`links: ${links.length}, calls: ${N}`);
console.log(`analyze() per link: ${full.toFixed(1)} µs`);
console.log(`model forward pass only: ${fwd.toFixed(1)} µs`);
console.log(`JS heap used: ${(mem.heapUsed / 1048576).toFixed(1)} MB, resident set: ${(mem.rss / 1048576).toFixed(1)} MB`);
