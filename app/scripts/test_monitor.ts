// Runs the injected page monitor inside jsdom and checks what it reports (run: npm run test:monitor).
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { MONITOR_JS } from '../src/core/monitorScript';

async function run(html: string, act?: (w: any) => void, waitMs = 600, before?: (w: any) => void) {
  const quiet = new VirtualConsole(); // jsdom does not implement real navigation for form.submit(); that notice is expected
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://page.example/login', pretendToBeVisual: true, virtualConsole: quiet });
  const msgs: any[] = [];
  const w = dom.window as any;
  w.ReactNativeWebView = { postMessage: (s: string) => msgs.push(JSON.parse(s)) };
  if (before) before(w);
  w.eval(MONITOR_JS);
  w.eval(MONITOR_JS); // injected twice (before and after load) must not double-report
  if (act) act(w);
  await new Promise(r => setTimeout(r, waitMs));
  dom.window.close();
  return msgs;
}

let passed = 0, failed = 0;
async function t(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; console.log('  ok   ', name); } catch (e: any) { failed++; console.log('  FAIL ', name, '\n       ', e.message); }
}

(async () => {
  await t('reports a password field present at load, once', async () => {
    const m = await run('<form><input type="text"><input type="PASSWORD" name="p"></form>');
    assert.deepEqual(m.filter(x => x.t === 'pw'), [{ t: 'pw', href: 'https://page.example/login' }]);
  });
  await t('reports a password field added later by page code', async () => {
    const m = await run('<div id="x"></div>', w => setTimeout(() => { w.document.getElementById('x').innerHTML = '<input type="password">'; }, 200));
    assert.equal(m.filter(x => x.t === 'pw').length, 1);
  });
  await t('reports a field whose type is switched to password', async () => {
    const m = await run('<input id="p" type="text">', w => setTimeout(() => { w.document.getElementById('p').setAttribute('type', 'password'); }, 150));
    assert.equal(m.filter(x => x.t === 'pw').length, 1);
  });
  await t('reports nothing on a page without password fields', async () => {
    const m = await run('<p>Menu</p><input type="email">');
    assert.equal(m.length, 0);
  });
  await t('reports and swallows window.open', async () => {
    let ret: any = 'x';
    const m = await run('<p>hi</p>', w => { ret = w.open('https://ads.example/pop'); });
    assert.equal(ret, null); assert.deepEqual(m, [{ t: 'popup', href: 'https://ads.example/pop' }]);
  });
  await t('reports form.submit() and does not send the form', async () => {
    let sent = 0;
    const m = await run('<form id="f" action="https://collect.example/"></form>', w => { w.document.getElementById('f').submit(); }, 300,
      w => { w.HTMLFormElement.prototype.submit = () => { sent++; }; }); // stands in for the browser's real submit
    assert.ok(m.some(x => x.t === 'autosubmit')); assert.equal(sent, 0, 'the real submit must not run');
  });
  await t('reports requestSubmit() and a scripted button click, and cancels both before page handlers run', async () => {
    const seen: boolean[] = [];
    const m = await run('<form id="f" action="https://collect.example/"><input name="q" value="x"><button id="b">Go</button></form>', w => {
      const f = w.document.getElementById('f');
      f.addEventListener('submit', (e: any) => seen.push(e.defaultPrevented));
      w.addEventListener('submit', (e: any) => seen.push(e.defaultPrevented));
      f.requestSubmit();
      w.document.getElementById('b').click();
    }, 300);
    assert.equal(m.filter(x => x.t === 'autosubmit').length, 2);
    assert.deepEqual(seen, [], 'the page handlers should never see the submit event');
  });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
