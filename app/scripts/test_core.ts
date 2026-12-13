// Unit and scenario tests for the guardrails (run: npm run test:core).
// Covers: destination-hidden rule, blocklist, domain-first display, reveal, header lookups against a
// real local HTTP server, the safe-preview controller driven by a simulated WebView, and regression
// of earlier verdicts. Uses only made-up links on reserved domains or links already collected by hand.
import assert from 'node:assert/strict';
import http from 'node:http';
import { analyze, type Analysis } from '../src/core/analyze';
import { addTestEntries, fingerprint, isBlocklisted, BLOCKLIST_INFO } from '../src/core/blocklist';
import { linkParts } from '../src/core/display';
import { lookupHeaders, isDownload, type HeaderResult } from '../src/core/headers';
import { revealDestination } from '../src/core/reveal';
import { PreviewController, canonical, type PreviewState } from '../src/core/previewController';
import { MAX_HOPS } from '../src/core/previewPolicy';

let passed = 0, failed = 0;
const results: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; results.push(`  ok    ${name}`); }
  catch (e: any) { failed++; results.push(`  FAIL  ${name}\n        ${String(e?.message ?? e).split('\n').join('\n        ')}`); }
}

// ---------- fixtures ----------
const ROUND2_SHORT = ['https://unzb4.app.link/IcGrUcpxrAb', 'https://hovqr.to/162b8ea4', 'https://nikke.onelink.me/cCNP/AX25QRDL?af_qr=true',
  'https://bit.ly/4iolti8?r=qr', 'https://bit.ly/4iFA4Wa?r=qr', 'https://qrcodes.pro/5rucy7', 'https://qrco.de/bg26Lf', 'https://discord.gg/JGEw7fd4K5',
  'https://discord.gg/cjJ5hesT', 'https://qr-codes.io/gd3q3E', 'https://forms.gle/JCk1kB9XPuFZNFxT7', 'https://qr.link/Xh1sS7',
  'https://forms.gle/HUSWjt4b7yNqJZadA', 'https://eepurl.com/c1z3Y5', 'https://forms.gle/VhCd83XgEEQCTgCD9', 'https://forms.gle/XqRdUierT1KLvffu6',
  'https://forms.gle/W7DgmUT8FqSzNi9K8', 'https://tinyurl.com/hxcosplay', 'https://qrco.de/bckjXd', 'https://discord.gg/qvPed9WNGE',
  'https://t.co/shrwR4KCpc', 'https://discord.gg/uxnc7XvgcF', 'https://tinyurl.com/5fwhr73r'];
// Verdicts the app gave these ordinary links BEFORE this change (model + rules unchanged for them).
const ORDINARY_BEFORE: [string, string][] = [
  ['https://www.amiami.com/eng/?utm_source=AX&utm_medium=novelty&utm_campaign=2307', 'safe'], ['https://pie.co.jp/english/', 'safe'],
  ['https://www.facebook.com/pieintlglobal', 'safe'], ['https://www.youtube.com/channel/UCqwh9TN9F1zoHQxHl5bqHTg', 'warn'],
  ['https://www.netflix.com/title/81564905', 'safe'], ['http://www.anime-expo.org/mobile-app/', 'safe'], ['https://shop.sega.com', 'warn'],
  ['https://support.sennheiser-hearing.com/hc/articles/34240322813341-Momentum-5-Wireless', 'warn'], ['https://thebogheart.carrd.co/', 'safe'],
  ['https://linktr.ee/anuw?utm_source=qr_code&utm_medium=desktop_profile', 'safe'], ['https://www.bing.com', 'safe'],
  ['https://docs.google.com/forms/d/e/1FAIpQLSePnnvsj7z7xqjoSbVSoyf2jn7KDiyoBcpLGFTb1sOWDnjwdQ/viewform', 'safe'],
  ['https://www.instagram.com/costco/', 'safe'], ['https://www.ticketmaster.com/broadway', 'safe'], ['https://www.uw.edu/', 'safe']];
const TEST_QR: [string, string][] = [
  ['https://www.uw.edu/', 'safe'], ['https://www.instagram.com/costco/', 'safe'], ['https://www.ticketmaster.com/broadway?utm_source=qr&utm_medium=print', 'safe'],
  ['http://paypal-secure-login.example/verify/account', 'warn'], ['http://192.0.2.15/admin/login.php', 'warn'],
  ['https://www.uw.edu/r?url=https://evil.example/login', 'warn'], ['https://wallet-recover.example/download/app.apk', 'warn'],
  ["javascript:alert('test')", 'block'], ['myapp://transfer?amount=100', 'block'], ['WIFI:S:Cafe Guest;T:nopass;;', 'info'],
  ['otpauth://totp/Example:alex@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example', 'warn'], ['tel:+12065550100', 'info'],
  ['Table 12 - thank you for visiting!', 'info']];

async function main() {
  // ---------- destination hidden ----------
  await test('all 23 round-2 short links get the destination-hidden verdict, and the model is skipped', () => {
    for (const u of ROUND2_SHORT) {
      const a = analyze(u);
      assert.equal(a.verdict, 'hidden', `${u} -> ${a.verdict}`);
      assert.equal(a.score, undefined, `${u} was scored by the model`);
      assert.ok(a.service, `${u} has no service`);
    }
  });
  await test('forms and invite links carry a platform-specific caution', () => {
    assert.match(analyze('https://forms.gle/abc123').findings[0].text, /Google Forms.*never enter a password/);
    assert.match(analyze('https://discord.gg/xyz').findings[0].text, /Discord/);
  });
  await test('a short link that also hides another address in its query is still a warning', () => {
    const a = analyze('https://bit.ly/abc?url=https://evil.example/login');
    assert.equal(a.verdict, 'warn');
  });
  await test('ordinary links keep their earlier verdicts (no change to model or rules)', () => {
    for (const [u, v] of ORDINARY_BEFORE) assert.equal(analyze(u).verdict, v, u);
  });
  await test('the 13 test QR payloads keep their expected verdicts', () => {
    for (const [u, v] of TEST_QR) assert.equal(analyze(u).verdict, v, u);
  });

  // ---------- blocklist ----------
  await test('fingerprints match Python hashlib on ASCII, punycode, and Unicode inputs', () => {
    const expected: [string, string][] = [['example.com', 'a379a6f6eeafb9a5'], ['blocklist-test.example/phish/login', 'e4f3a4434c9e12fe'],
      ['xn--pple-43d.com/id', 'f39d87cb1cbe0fd4'], ['sub.domain.example.co.uk/path/to/page.html', '5796523c852fa537'], ['ünïcode.example/päth', '94751e490a702eb2']];
    for (const [s, h] of expected) assert.equal(fingerprint(s), h, s);
  });
  await test(`the shipped blocklist loads (${BLOCKLIST_INFO.count} fingerprints)`, () => {
    assert.ok(BLOCKLIST_INFO.count > 30000);
    assert.equal(isBlocklisted('www.uw.edu'), false);
  });
  await test('a blocklisted link is blocked after normalization (scheme, www, case, trailing slash, query)', () => {
    addTestEntries(['blocklist-test.example/phish/login']);
    for (const u of ['https://blocklist-test.example/phish/login', 'http://WWW.Blocklist-Test.example/phish/login/', 'blocklist-test.example/phish/login?id=7#x']) {
      const a = analyze(u);
      assert.equal(a.verdict, 'block', u); assert.equal(a.blocklisted, true, u);
    }
    assert.notEqual(analyze('https://blocklist-test.example/phish/other').blocklisted, true);
  });
  await test('a reported link with a query blocks only that exact query', () => {
    addTestEntries(['tracker.example/r?u=abc123']);
    assert.equal(analyze('https://tracker.example/r?u=abc123').verdict, 'block');
    assert.notEqual(analyze('https://tracker.example/r?u=other').blocklisted, true);
    assert.notEqual(analyze('https://tracker.example/r').blocklisted, true);
  });
  await test('legitimate redirect and form endpoints reported in the feeds are not blocked wholesale', () => {
    for (const u of ['https://www.bing.com', 'https://www.google.com/url', 'https://forms.office.com/Pages/ResponsePage.aspx', 'https://us2.campaign-archive.com/', 'https://www.google.com'])
      assert.notEqual(analyze(u).blocklisted, true, u);
  });
  await test('the blocklist is checked before the redirect-service rule', () => {
    addTestEntries(['bit.ly/blocked-test']);
    assert.equal(analyze('https://bit.ly/blocked-test').verdict, 'block');
  });

  // ---------- domain-first display ----------
  await test('domain-first display picks out the registered domain', () => {
    const cases: [string, string, string, string, string][] = [
      ['https://shop.sega.com', 'sega.com', 'https://shop.', 'sega.com', ''],
      ['https://paypal.com.account-verify.top/login', 'account-verify.top', 'https://paypal.com.', 'account-verify.top', '/login'],
      ['https://paypal.com@evil.example/x', 'evil.example', 'https://paypal.com@', 'evil.example', '/x'],
      ['http://192.0.2.15/admin/login.php', '192.0.2.15', 'http://', '192.0.2.15', '/admin/login.php'],
      ['www.uw.edu', 'uw.edu', 'www.', 'uw.edu', ''],
      ['https://sub.domain.example.co.uk:8443/a?b=c#d', 'example.co.uk', 'https://sub.domain.', 'example.co.uk', ':8443/a?b=c#d']];
    for (const [u, opens, before, dom, after] of cases) {
      const p = linkParts(u)!;
      assert.deepEqual([p.opens, p.before, p.domain, p.after], [opens, before, dom, after], u);
    }
  });
  await test('analysis carries the display parts for every web link', () => {
    assert.equal(analyze('https://paypal.com.account-verify.top/login').link?.opens, 'account-verify.top');
  });

  // ---------- reveal destination (mocked fetch) ----------
  const fakeFetch = (map: Record<string, { url: string; status?: number; headers?: Record<string, string> }>) =>
    async (u: string, init?: any) => {
      const r = map[u]; if (!r) throw new Error('network');
      return { url: r.url, status: r.status ?? 200, headers: { get: (k: string) => r.headers?.[k.toLowerCase()] ?? null }, method: init?.method };
    };
  await test('reveal re-checks the final address and records where it came from', async () => {
    const a = analyze('https://bit.ly/4iolti8?r=qr');
    const r = await revealDestination(a, fakeFetch({ 'https://bit.ly/4iolti8?r=qr': { url: 'https://www.ticketmaster.com/broadway', headers: { 'content-type': 'text/html' } } }));
    assert.equal(r.analysis?.verdict, 'safe'); assert.equal(r.analysis?.regDomain, 'ticketmaster.com');
    assert.equal(r.analysis?.revealedFrom, 'https://bit.ly/4iolti8?r=qr');
    assert.ok(r.analysis?.findings.some(f => f.source === 'reveal'));
  });
  await test('reveal of a short link leading to a flagged address warns', async () => {
    const r = await revealDestination(analyze('https://tinyurl.com/abc'), fakeFetch({ 'https://tinyurl.com/abc': { url: 'http://192.0.2.15/login.php' } }));
    assert.equal(r.analysis?.verdict, 'warn');
  });
  await test('reveal reports when the service gives no standard redirect', async () => {
    const r = await revealDestination(analyze('https://forms.gle/abc'), fakeFetch({ 'https://forms.gle/abc': { url: 'https://forms.gle/abc' } }));
    assert.equal(r.unchanged, true); assert.match(r.error!, /Safe preview/);
  });
  await test('reveal flags a destination that is a file download', async () => {
    const r = await revealDestination(analyze('https://bit.ly/app'), fakeFetch({ 'https://bit.ly/app': { url: 'https://files.example/get?id=9', headers: { 'content-type': 'application/vnd.android.package-archive' } } }));
    assert.equal(r.analysis?.verdict, 'warn'); assert.match(r.analysis!.findings[0].text, /file download/);
  });
  await test('reveal reports a network failure without crashing', async () => {
    const r = await revealDestination(analyze('https://bit.ly/x'), fakeFetch({}));
    assert.ok(r.error && !r.analysis);
  });

  // ---------- header lookups against a real local HTTP server ----------
  const server = http.createServer((req, res) => {
    const u = req.url ?? '/';
    if (u === '/s/abc') { res.writeHead(301, { Location: '/mid' }); return res.end(); }
    if (u === '/mid') { res.writeHead(302, { Location: '/final' }); return res.end(); }
    if (u === '/final') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end('<html>ok</html>'); }
    if (u === '/nohead') { if (req.method === 'HEAD') { res.writeHead(405); return res.end(); } res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('ok'); }
    if (u === '/file') { res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Disposition': 'attachment; filename="update.apk"' }); return res.end(); }
    if (u === '/slow') { setTimeout(() => { res.writeHead(200); res.end(); }, 3000); return; }
    res.writeHead(404); res.end();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as any).port; const base = `http://127.0.0.1:${port}`;
  await test('headers lookup follows a 301 then 302 chain to the final address', async () => {
    const h = await lookupHeaders(`${base}/s/abc`);
    assert.equal(h.finalUrl, `${base}/final`); assert.equal(h.status, 200); assert.equal(h.method, 'HEAD'); assert.equal(isDownload(h), false);
  });
  await test('headers lookup falls back to GET when HEAD is refused', async () => {
    const h = await lookupHeaders(`${base}/nohead`); assert.equal(h.method, 'GET'); assert.equal(h.status, 200);
  });
  await test('an attachment header is recognized as a download', async () => {
    assert.equal(isDownload(await lookupHeaders(`${base}/file`)), true);
  });
  await test('a slow service times out cleanly', async () => {
    const h = await lookupHeaders(`${base}/slow`, fetch, 300); assert.equal(h.ok, false); assert.match(h.error!, /in time/);
  });
  server.close();

  // ---------- safe preview: simulated WebView sessions ----------
  type Page = { password?: boolean; jsRedirect?: string; popup?: string; appLaunch?: string; httpStatus?: number; neverLoads?: boolean; garbageMessage?: boolean };
  async function session(startUrl: string, headers: Record<string, Partial<HeaderResult>>, pages: Record<string, Page>, platform: 'ios' | 'android' = 'ios') {
    const start: Analysis = analyze(startUrl);
    const loaded: string[] = [];
    let state!: PreviewState;
    let resolveDone!: () => void; const done = new Promise<void>(r => (resolveDone = r));
    let lastLoad: string | undefined;
    const lookup = async (u: string): Promise<HeaderResult> => {
      const h = headers[canonical(u)] ?? headers[u];
      if (!h) return { ok: true, startUrl: u, finalUrl: u, status: 200, contentType: 'text/html' };
      return { ok: true, startUrl: u, finalUrl: u, status: 200, contentType: 'text/html', ...h };
    };
    const ctrl = new PreviewController(start, { analyze, lookup, setTimer: (f, ms) => setTimeout(f, ms), clearTimer: t => clearTimeout(t) },
      s => {
        state = s;
        if (s.phase === 'done') resolveDone();
        if (s.loadUrl && s.loadUrl !== lastLoad) { lastLoad = s.loadUrl; setTimeout(() => load(s.loadUrl!), 1); }
      }, { settleMs: 30, maxMs: 1500 });
    function load(url: string) {
      if (platform === 'ios') assert.equal(ctrl.shouldStart({ url, isTopFrame: true }), true, `vetted page refused: ${url}`);
      if (ctrl.onLoadStart(url)) return;
      loaded.push(url);
      const p = pages[canonical(url)] ?? {};
      if (p.neverLoads) return;
      if (p.httpStatus) ctrl.onHttpError(url, p.httpStatus);
      if (p.garbageMessage) { ctrl.onMessage('not json'); ctrl.onMessage(JSON.stringify({ t: 'safe', href: url })); ctrl.onMessage(JSON.stringify({ t: 'pw' })); }
      if (p.password) ctrl.onMessage(JSON.stringify({ t: 'pw', href: url }));
      if (p.popup) ctrl.onOpenWindow(p.popup);
      ctrl.onLoadEnd(url);
      if (p.appLaunch) setTimeout(() => ctrl.shouldStart({ url: p.appLaunch!, isTopFrame: true }), 5);
      if (p.jsRedirect) setTimeout(() => ctrl.shouldStart({ url: p.jsRedirect!, isTopFrame: true }), 5);
    }
    ctrl.begin();
    await done;
    return { result: state.result!, loaded };
  }

  await test('preview: an ordinary page with no activity is clean and can be opened', async () => {
    const { result, loaded } = await session('https://www.uw.edu/', {}, {});
    assert.equal(result.outcome, 'clean'); assert.deepEqual(loaded, ['https://www.uw.edu/']); assert.equal(result.finalUrl, 'https://www.uw.edu/');
  });
  await test('preview: a short link is followed to its destination and reported as ending there', async () => {
    const { result, loaded } = await session('https://bit.ly/4iolti8?r=qr', { 'https://bit.ly/4iolti8?r=qr': { finalUrl: 'https://www.ticketmaster.com/broadway' } }, {});
    assert.equal(result.outcome, 'clean'); assert.deepEqual(loaded, ['https://www.ticketmaster.com/broadway']);
    assert.ok(result.findings.some(f => /ends on ticketmaster.com/.test(f.text)));
  });
  await test('preview: a page-code redirect to a flagged address is a warning', async () => {
    const { result } = await session('https://www.uw.edu/', {}, { 'https://www.uw.edu': { jsRedirect: 'http://192.0.2.15/login.php' } });
    assert.equal(result.outcome, 'warn'); assert.ok(result.findings.some(f => /forwarded to 192.0.2.15/.test(f.text)));
  });
  await test('preview: a page trying to launch another app is blocked and nothing is opened', async () => {
    const { result } = await session('https://www.uw.edu/', {}, { 'https://www.uw.edu': { appLaunch: 'intent://scan/#Intent;scheme=zxing;end' } });
    assert.equal(result.outcome, 'block'); assert.match(result.findings[0].text, /another app/);
  });
  await test('preview: a file download found by its headers is blocked BEFORE the WebView loads it', async () => {
    const { result, loaded } = await session('https://www.uw.edu/', { 'https://files.example/get?id=1': { contentDisposition: 'attachment; filename=a.apk', contentType: 'application/octet-stream' } },
      { 'https://www.uw.edu': { jsRedirect: 'https://files.example/get?id=1' } });
    assert.equal(result.outcome, 'block'); assert.ok(!loaded.some(u => u.includes('files.example')), 'download URL reached the WebView');
  });
  await test('preview: a sign-in form on the same, unflagged site is only a note', async () => {
    const { result } = await session('https://www.instagram.com/costco/', {}, { 'https://www.instagram.com/costco': { password: true } });
    assert.equal(result.outcome, 'clean'); assert.ok(result.findings.some(f => f.level === 'note' && /sign-in form/.test(f.text)));
  });
  await test('preview: a password request behind a short link is a warning', async () => {
    const { result } = await session('https://tinyurl.com/abc', { 'https://tinyurl.com/abc': { finalUrl: 'https://login.account-check.example/' } },
      { 'https://login.account-check.example': { password: true } });
    assert.equal(result.outcome, 'warn'); assert.ok(result.findings.some(f => /asks for a password/.test(f.text)));
  });
  await test('preview: a redirect to a blocklisted link is blocked', async () => {
    addTestEntries(['blocked-hop.example/steal']);
    const { result, loaded } = await session('https://www.uw.edu/', {}, { 'https://www.uw.edu': { jsRedirect: 'https://blocked-hop.example/steal' } });
    assert.equal(result.outcome, 'block'); assert.ok(!loaded.some(u => u.includes('blocked-hop')));
  });
  await test(`preview: an endless redirect chain stops after ${MAX_HOPS} steps with a warning`, async () => {
    const pages: Record<string, Page> = {};
    for (let i = 0; i < 12; i++) pages[`https://hop${i}.example.com/p`] = { jsRedirect: `https://hop${i + 1}.example.com/p` };
    const { result } = await session('https://hop0.example.com/p', {}, pages);
    assert.equal(result.outcome, 'warn'); assert.ok(result.findings.some(f => /kept forwarding/.test(f.text)));
  });
  await test('preview: bouncing through more than 3 sites is a warning', async () => {
    const { result } = await session('https://www.uw.edu/', {}, {
      'https://www.uw.edu': { jsRedirect: 'https://www.bing.com/' }, 'https://www.bing.com': { jsRedirect: 'https://www.netflix.com/title/81564905' },
      'https://www.netflix.com/title/81564905': { jsRedirect: 'https://www.ticketmaster.com/broadway' } });
    assert.equal(result.outcome, 'warn'); assert.ok(result.findings.some(f => /bounced through 4/.test(f.text)));
  });
  await test('preview: an unreachable link is reported as unreachable', async () => {
    const { result } = await session('https://www.uw.edu/', { 'https://www.uw.edu': { ok: false, finalUrl: undefined, error: 'The link service could not be reached.' } }, {});
    assert.equal(result.outcome, 'unreachable');
  });
  await test('preview: a page redirect to an address that does not respond is noted, and the page it stayed on is the one offered', async () => {
    const t0 = Date.now();
    const { result } = await session('https://www.uw.edu/', { 'https://login.bank.example/verify': { ok: false, finalUrl: undefined, error: 'no response' } },
      { 'https://www.uw.edu': { jsRedirect: 'https://login.bank.example/verify' } });
    assert.ok(Date.now() - t0 < 1000, 'should settle, not wait for the time limit');
    assert.ok(!result.findings.some(f => /still loading/.test(f.text)), 'should not time out');
    assert.ok(result.findings.some(f => /bank.example, which did not respond/.test(f.text)));
    assert.equal(result.finalUrl, 'https://www.uw.edu/');
  });
  // ---- trusted sign-in pages (the brunch review code, scanned 2026-12-12: development data) ----
  const REVIEW = 'https://search.google.com/local/writereview?placeid=ChIJkTtnrYhskFQRuAW_QTilgLQ';
  const LOGIN1 = 'https://accounts.google.com/ServiceLogin?continue=https://search.google.com/local/writereview?placeid%3DChIJkTtnrYhskFQRuAW_QTilgLQ&hl=en';
  const LOGIN2 = 'https://accounts.google.com/v3/signin/identifier?continue=https%3A%2F%2Fsearch.google.com%2Flocal%2Fwritereview%3Fplaceid%3DChIJkTtnrYhskFQRuAW_QTilgLQ&ifkv=AdBytiN&flowName=GlifWebSignIn';
  await test("preview: a Google review code that passes through Google's own sign-in is clean, with a note", async () => {
    const { result } = await session('https://g.page/r/CbgFv0E4pYC0EAI/review', { 'https://g.page/r/CbgFv0E4pYC0EAI/review': { finalUrl: REVIEW }, [LOGIN1]: { finalUrl: LOGIN2 } },
      { [REVIEW]: { jsRedirect: LOGIN1 }, [LOGIN2]: { password: true } });
    assert.equal(result.outcome, 'clean', JSON.stringify(result.findings));
    assert.equal(result.findings.filter(f => /Google's own sign-in page \(accounts\.google\.com\)/.test(f.text)).length, 1);
  });
  await test('preview: UW NetID sign-in after a campus link is clean, with a note', async () => {
    const IDP = 'https://idp.u.washington.edu/idp/profile/SAML2/Redirect/SSO?execution=e1s1';
    const { result } = await session('https://canvas.uw.edu/courses/1', {}, { 'https://canvas.uw.edu/courses/1': { jsRedirect: IDP }, [IDP]: { password: true } });
    assert.equal(result.outcome, 'clean', JSON.stringify(result.findings)); assert.ok(result.findings.some(f => /UW NetID's own sign-in page/.test(f.text)));
  });
  for (const [name, fake] of [
    ['a lookalike host', 'https://accounts.google.com.verify-login.example/signin?continue=https://x.example/'],
    ['the @ trick', 'https://accounts.google.com@verify-login.example/signin'],
    ['plain http', 'http://accounts.google.com/signin?continue=https://x.example/'],
    ['another part of google.com that anyone can publish on', 'https://sites.google.com/view/payroll-login'],
  ] as const) {
    await test(`preview: a fake sign-in using ${name} still warns`, async () => {
      const { result } = await session('https://g.page/r/CbgFv0E4pYC0EAI/review', {}, { 'https://g.page/r/CbgFv0E4pYC0EAI/review': { jsRedirect: fake }, [canonical(fake)]: { password: true } });
      assert.equal(result.outcome, 'warn', JSON.stringify(result.findings)); assert.ok(!result.findings.some(f => /own sign-in page/.test(f.text)));
    });
  }
  await test('preview: the same finding from several steps is shown once', async () => {
    const A = 'https://track.example/r?url=https://a.example/', B = 'https://track.example/r2?url=https://b.example/';
    const { result } = await session('https://www.uw.edu/', {}, { 'https://www.uw.edu': { jsRedirect: A }, [A]: { jsRedirect: B } });
    const texts = result.findings.map(f => f.text); assert.equal(texts.length, new Set(texts).size, JSON.stringify(texts));
  });
  await test('preview: Android guard stops a page load that skipped the check', async () => {
    const start = analyze('https://www.uw.edu/');
    const ctrl = new PreviewController(start, { analyze, lookup: async u => ({ ok: true, startUrl: u, finalUrl: u, status: 200, contentType: 'text/html' }), setTimer: setTimeout, clearTimer: clearTimeout }, () => {}, { settleMs: 30, maxMs: 500 });
    assert.equal(ctrl.onLoadStart('https://unvetted.example/x'), true);
    assert.equal(ctrl.onLoadStart('intent://evil'), true);
    ctrl.cancel();
  });
  await test('preview: malformed or unknown monitor messages are ignored', async () => {
    const { result } = await session('https://www.uw.edu/', {}, { 'https://www.uw.edu': { garbageMessage: true } });
    assert.equal(result.outcome, 'clean'); assert.equal(result.findings.length, 0);
  });
  await test('preview: a flagged address that behaves normally is clean, with the flag carried as a note', async () => {
    const { result } = await session('https://shop.sega.com', {}, {});
    assert.equal(result.outcome, 'clean'); assert.ok(result.findings.some(f => /address itself was flagged/.test(f.text)));
  });
  await test('preview: a page that never finishes loading stops at the time limit', async () => {
    const { result } = await session('https://www.uw.edu/', {}, { 'https://www.uw.edu': { neverLoads: true } });
    assert.ok(result.findings.some(f => /still loading/.test(f.text)));
  });
  await test('preview: pop-up attempts are blocked and noted', async () => {
    const { result } = await session('https://www.uw.edu/', {}, { 'https://www.uw.edu': { popup: 'https://ads.example/x' } });
    assert.equal(result.outcome, 'clean'); assert.ok(result.findings.some(f => /new window/.test(f.text)));
  });
  await test('preview: Android-style session (no shouldStart for loads we start) gives the same result', async () => {
    const { result } = await session('https://www.uw.edu/', {}, { 'https://www.uw.edu': { jsRedirect: 'http://192.0.2.15/login.php' } }, 'android');
    assert.equal(result.outcome, 'warn');
  });

  console.log(results.join('\n'));
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main();
