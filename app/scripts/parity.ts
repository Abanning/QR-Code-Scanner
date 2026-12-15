// Parity test: the TypeScript port must match the Python reference on every golden case.
import golden from '../src/model/golden.json';
import { splitUrl, registeredDomain } from '../src/core/normalize';
import { extract, FEATURE_NAMES } from '../src/core/features';
import { score } from '../src/core/model';

let fails = 0;
for (const c of (golden as any).cases) {
  const hp = splitUrl(c.url);
  const problems: string[] = [];
  if (!hp) { problems.push('unparseable'); }
  else {
    const [host, path] = hp; const reg = registeredDomain(host);
    if (host !== c.host) problems.push(`host ${host} != ${c.host}`);
    if (path !== c.path) problems.push(`path ${path} != ${c.path}`);
    if (reg !== c.reg_domain) problems.push(`reg_domain ${reg} != ${c.reg_domain}`);
    const f = extract(c.host, c.path, c.reg_domain);
    f.forEach((v, j) => { if (Math.abs(v - c.features[j]) > 1e-9) problems.push(`${FEATURE_NAMES[j]} ${v} != ${c.features[j]}`); });
    const s = score(c.features);
    if (Math.abs(s - c.score) > 1e-6) problems.push(`score ${s} != ${c.score}`);
  }
  if (problems.length) { fails++; console.log('FAIL', c.url, problems.join('; ')); }
}
const n = (golden as any).cases.length;
console.log(`${n - fails}/${n} golden cases match`);
process.exit(fails ? 1 : 0);
