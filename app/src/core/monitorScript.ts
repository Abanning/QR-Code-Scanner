// Injected into every page the safe preview loads. It reports password fields, pop-up attempts and
// form sends, and it stops pop-ups and form sends: the preview is look-only and the user cannot tap,
// so any form send is the page's own code. (Android WebView never asks the app about POST
// navigations, so stopping them here is the only place it can happen.) Messages can only add
// findings, so a page that tampers with this script can hide signals but never earn a "safe" result.
export const MONITOR_JS = `(function () {
  if (window.__qrShieldMonitor) { return; }
  window.__qrShieldMonitor = true;
  var post = function (m) { try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {} };
  var seenPassword = false;
  var scan = function () {
    if (seenPassword) { return; }
    try {
      var inputs = document.getElementsByTagName('input');
      for (var i = 0; i < inputs.length; i++) {
        if (String(inputs[i].type || '').toLowerCase() === 'password') {
          seenPassword = true; post({ t: 'pw', href: String(location.href) }); return;
        }
      }
    } catch (e) {}
  };
  try { window.open = function (u) { post({ t: 'popup', href: String(u || '') }); return null; }; } catch (e) {}
  var formSent = function () { post({ t: 'autosubmit', href: String(location.href) }); };
  // form.submit() fires no submit event, so replace it; requestSubmit() and scripted button clicks
  // fire one, so cancel it in the capture phase before the page's own handlers run.
  try { HTMLFormElement.prototype.submit = function () { formSent(); }; } catch (e) {}
  try { document.addEventListener('submit', function (ev) { formSent(); try { ev.preventDefault(); ev.stopImmediatePropagation(); } catch (x) {} }, true); } catch (e) {}
  try { document.addEventListener('DOMContentLoaded', scan); } catch (e) {}
  try { new MutationObserver(scan).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['type'] }); } catch (e) {}
  var n = 0; var timer = setInterval(function () { scan(); n += 1; if (n > 40) { clearInterval(timer); } }, 250);
  scan();
})(); true;`;
