// Checks every code on the printed test sheet against the app's own analyze(), so the expected
// verdicts printed on the sheet are what the app really shows. Also checks the old sheet (test_qr/README.txt).
// Usage: npx tsx scripts/check_test_codes.ts   (writes ../test_qr/test_codes_checked.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/core/analyze';

const root = fileURLToPath(new URL('../../', import.meta.url));  // decodes spaces and other characters in the path
const sheet = JSON.parse(readFileSync(root + 'test_qr/test_codes.json', 'utf8'));
let bad = 0;
const out = sheet.cases.map((c: any, i: number) => {
  const a = analyze(c.payload);
  const want = sheet.groups[c.group].verdict;
  const ok = a.verdict === want && !a.blocklisted;
  if (!ok) { bad++; console.log(`MISMATCH #${i + 1} ${c.title}: expected ${want}, app says ${a.verdict}${a.blocklisted ? ' (blocklisted!)' : ''}`, a.findings.map(f => f.text)); }
  return { n: i + 1, ...c, verdict: a.verdict, regDomain: a.regDomain, score: a.score,
    reasons: a.findings.filter(f => f.level !== 'note' || f.source === 'service').map(f => f.text) };
});
// The old 13-code sheet: file name prefix = the label printed on it.
const old = readFileSync(root + 'test_qr/README.txt', 'utf8').split('\n').filter(l => /^\d\d_/.test(l));
for (const l of old) {
  const i = l.indexOf(': '); const name = l.slice(0, i); const payload = l.slice(i + 2);
  const label = name.split('_')[1]; const v = analyze(payload).verdict;
  const same = label === v || (label === 'info' && v === 'info');
  console.log(`old sheet ${name.padEnd(28)} label ${label.padEnd(5)} app ${v.padEnd(6)} ${same ? 'ok' : 'LABEL WRONG NOW'}`);
}
const counts: Record<string, number> = {};
for (const r of out) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1;
console.log(`${out.length} codes:`, counts, bad ? `${bad} MISMATCHES` : 'all match');
writeFileSync(root + 'test_qr/test_codes_checked.json', JSON.stringify({ checked: new Date().toISOString(), modelVersion: analyze('https://www.uw.edu/').modelVersion, cases: out }, null, 1));
process.exit(bad ? 1 : 0);
