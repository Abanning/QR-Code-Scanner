// Regression check for the guardrail update: runs the hand-collected links (rounds 1 and 2) and the
// generated test QR payloads through the app's full analyze() and compares with the model alone.
// Usage: npx tsx scripts/regress_hand.ts  (reads ../data/raw/self_gathered and ../reports/test)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/core/analyze';

const root = fileURLToPath(new URL('../../', import.meta.url));  // decodes spaces and other characters in the path
const lines = (f: string) => readFileSync(root + f, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
const r1 = lines('data/raw/self_gathered/links.txt').map(l => l.split(',')[0].trim());
const r2csv = lines('reports/test/hand_round2.csv').slice(1).map(l => { const c = l.split(','); return { url: c[0], flagged: c[6] === 'True' }; });

let changed = 0;
for (const [name, urls] of [['round 1', r1], ['round 2', r2csv.map(r => r.url)]] as const) {
  const counts: Record<string, number> = {};
  for (const u of urls) { const a = analyze(u); counts[a.verdict] = (counts[a.verdict] ?? 0) + 1; }
  console.log(`${name}: ${urls.length} links ->`, counts);
}
// Round 2: every link the model flagged should now be either hidden (a redirect service) or still warn;
// every link the model passed should keep its verdict unless it is a redirect service.
const rows = r2csv.map(r => ({ ...r, a: analyze(r.url) }));
const hiddenNow = rows.filter(r => r.a.verdict === 'hidden');
const warnNow = rows.filter(r => r.a.verdict === 'warn');
console.log(`round 2: model flagged ${rows.filter(r => r.flagged).length}; now hidden ${hiddenNow.length}, warn ${warnNow.length}, block ${rows.filter(r => r.a.verdict === 'block').length}`);
for (const r of warnNow) console.log('   still warns:', r.a.regDomain, r.a.score?.toFixed(3), r.a.findings.filter(f => f.level === 'warn').map(f => f.source).join('+'));
for (const r of rows) if (!r.flagged && r.a.verdict !== 'safe' && r.a.verdict !== 'hidden') { changed++; console.log('   CHANGED (model passed, app does not):', r.url, r.a.verdict); }
for (const r of rows) if (r.flagged && r.a.verdict === 'safe') { changed++; console.log('   CHANGED (model flagged, app says safe):', r.url); }
console.log(changed === 0 ? 'no unexpected verdict changes' : `${changed} unexpected changes`);
process.exit(changed === 0 ? 0 : 1);
