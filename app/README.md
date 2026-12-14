# QR Shield (proof of concept)

Expo SDK 58 app. Scans a QR code with the in-app camera, from a photo, or from a pasted link,
and checks it on the phone before anything opens.

## How a link is checked
In this order. The first layer that decides wins:

1. **Payload parser**: Wi-Fi, phone, SMS, email, crypto, and app links get their own card.
2. **Hashed blocklist** (`src/model/blocklist.json`): 41,849 links reported by PhishTank and OpenPhish
   (snapshots from Dec 10). Each link is stored as the first 16 hex characters of the SHA-256 of
   host+path(+query). A match is **Blocked** with no model call. Built by `../src/build_blocklist.py`.
3. **Rules**: `javascript:`, raw IP addresses, `@` tricks, punycode, and similar checks.
4. **Destination-hidden rule** (`src/core/redirectServices.ts`): links from link shorteners, QR
   generators, deep-link services, and invite or form links get **Destination hidden**. The model is
   not asked: training had 348 malicious and only 6 harmless short links, so its score on them says
   "short link", not "phishing". The list is frozen as of 2026-12-12.
5. **Model**: the exported MLP (31 lexical features). It warns above 0.5856.

The card is **domain-first**. The registered domain (the part someone had to buy) is shown large, and
it is highlighted inside the full link, so `paypal.com.account-verify.top` reads as `account-verify.top`.

## What you can do from the card
- **Reveal destination** (Destination hidden only, opt-in): one headers-only request to the link
  service, then the final address goes through steps 2 to 5. The page is not opened. This finds
  standard (HTTP) redirects only. A redirect made by code inside a page needs Safe preview.
- **Safe preview** (`src/ui/PreviewScreen.tsx`, `src/core/previewController.ts`): the page loads in a
  sandboxed, incognito WebView that cannot be tapped or typed into. Every navigation is cancelled and
  checked first (steps 2 to 5 plus a headers-only request), and only then allowed to load. During the
  preview:
  - App launches and file downloads are stopped and reported.
  - Pop-ups and form sends are stopped and reported.
  - A trusted sign-in page is a note, not a warning: `accounts.google.com`, `login.microsoftonline.com`,
    `login.live.com`, `appleid.apple.com`, and UW's `idp.u.washington.edu`
    (`src/core/trustedSignIn.ts`, frozen 2026-12-12). It must match the exact host over https, so
    lookalikes, the `@` trick, plain http, and pages anyone can publish (like `sites.google.com`)
    still warn. This was added after a real Google review code: the signed-out preview reached
    Google's sign-in and warned.
  - A password field on a different site, or after a flagged or hidden link, is a warning.
  - The preview follows at most 8 steps, and bouncing through more than 3 sites is a warning.

  When the page has been quiet for 3 seconds (20 seconds at most), the WebView is removed and the
  result is shown. **Looks safe** offers *Open in browser*, which opens the final address in your
  default browser.
- **Open link / Open anyway / Always open safe links**: as before. Auto-open only applies to Looks
  safe links with no findings.

The web build has no Reveal or Safe preview, because a browser page cannot read another site's
redirects. It says so instead.

## Run it on your phone (Expo Go)
1. Install Node.js 20 or later on your computer, and the Expo Go app on your phone.
2. In Terminal, from this `app` folder:
       npm ci
       npx expo login      (the same Expo account you sign in to in Expo Go)
       npx expo start
3. Scan the QR code shown in Terminal with the iPhone camera, or from inside Expo Go on Android.
   The phone and the computer must be on the same Wi-Fi network (otherwise use `npx expo start --tunnel`).
   Expo Go on iPhone opens the project only when Expo Go and Expo CLI are signed in to the same account.
   The setup script in the project root (`setup.sh` or `setup.ps1`) does all of this; see the root README.

## Checks
- `npm test`: runs every suite below except the blocklist check.
- `npm run typecheck`: TypeScript compiles without errors.
- `npm run test:parity`: TypeScript features and model scores match the Python reference on all
  346 cases in `src/model/golden.json`.
- `npm run test:core` (47 tests):
  - the destination-hidden rule, and that ordinary links and test QR codes keep their verdicts
  - blocklist fingerprints match Python's, exact query matching, and legitimate endpoints such as
    `bing.com` or `google.com/url` are not blocked
  - the domain-first display
  - Reveal against mocked responses and a real local HTTP server
  - 18 simulated Safe preview sessions in iOS and Android event order: clean, short link, code
    redirect, app launch, download, password, blocklisted hop, endless chain, site bouncing,
    unreachable, dead-end redirect, Android late-answer guard, garbage messages, time limit, pop-up
  - trusted sign-ins: the Google review chain and UW NetID come out clean, and four fake sign-ins
    still warn; a repeated finding is shown once
- `npm run test:monitor` (7 tests): the injected page monitor runs in jsdom. It reports password
  fields (present at load, added later, or switched to password), stops `window.open`, and stops
  `form.submit()`, `requestSubmit()`, and scripted button clicks before the page's own handlers run.
- `npm run test:regress`: hand-collected rounds 1 and 2 through the full app. Round 1 stays 31 safe and 1
  warn. In round 2, all 23 short or redirect links become Destination hidden, the same 3
  ordinary links still warn, and no other verdict changes.
- `npm run test:blocklist`: every feed link is found in the app's blocklist, except one bare
  platform host (`netlify.app`) left out on purpose. Needs `../data/raw/feeds`.

## Testing Safe preview on a phone
`python3 ../scripts/preview_test_server.py` serves 11 harmless local test pages from the Mac:
- ordinary page
- server redirect
- code redirect away
- app launch
- password form
- direct download
- page-started download
- pop-up
- automatic form send
- endless redirects
- a late redirect, which shows a known limit

Open `http://localhost:8765` on the Mac. It shows a QR code and the expected result for each page.
Scan them with QR Shield and tap Safe preview. The terminal logs every request, which proves for
example that the download was checked with HEAD and never fetched with GET. No outside site is
contacted.

The QR images need `python3 -m pip install qrcode`. Without it, the page lists the links instead.
Most tests start as **Be careful** because the address is a raw IP address over http. That is
expected.

## Known limits (for the report)
- A redirect made by page code more than 3 seconds after the page goes quiet is missed (test 11 shows this).
- A server that answers the headers-only check differently from the real load (cloaking) could
  still start an Android download. The WebView then auto-saves it to Downloads, and the app has no
  hook to stop that.
- The page's own code runs, as in any browser visit, but with no cookies, no saved logins, and no
  taps. A page can tamper with the monitor. That can only hide findings, never produce Looks safe on
  its own.
- On iOS, plain-http pages may be refused by Apple's App Transport Security in a standalone build.
- Safe preview cannot prove a page is honest. It only reports what it saw.
- Trusted sign-in pages pass consent phishing: a malicious app asking for account access through
  the real Google or Microsoft sign-in. A sign-in page not on the list still warns.

## Where things are
- `src/core/normalize.ts`, `src/core/features.ts`: ports of `../src/urlnorm.py` and `../src/features.py`.
- `src/core/model.ts`: forward pass of the exported MLP (`src/model/model.json`, written by `../src/export_model.py`).
- `src/core/analyze.ts`: payload types, blocklist, rules, the destination-hidden rule, the model, and
  the Block > Warn > Hidden > Safe policy.
- `src/core/blocklist.ts`, `src/core/redirectServices.ts`, `src/core/display.ts`: guardrail helpers.
- `src/core/headers.ts`, `src/core/reveal.ts`: headers-only lookups and Reveal destination.
- `src/core/previewController.ts`, `src/core/previewPolicy.ts`, `src/core/monitorScript.ts`: Safe preview.
- `src/ui/`: VerdictSheet (domain-first card), PreviewScreen (`.web.tsx` is the web fallback), LinkText, Btn, theme.
- `src/storage.ts`: the auto-open setting and the local decision log (last 50 checks, kept only on the phone; "Clear history" on the home screen deletes it after a confirmation).
