// Safe-preview controller. Every top-frame navigation is cancelled and VETTED before the WebView is
// allowed to load it:
//   1. static checks on the address (blocked schemes, blocklist, redirect services, rules, model);
//   2. a headers-only request, which follows server redirects and spots file downloads by their
//      headers BEFORE anything is loaded (Android's WebView would otherwise save downloads itself).
// Only then is the final address loaded. The page is watched until it has been quiet for settleMs.
// No React Native imports: the screen wires WebView events to these methods, and
// scripts/test_core.ts drives the same methods with a simulated WebView and a local HTTP server.
import type { Analysis } from './analyze';
import { lookupHeaders, isDownload, type HeaderResult } from './headers';
import { summarize, emptyEvents, MAX_HOPS, type Hop, type HopSource, type PreviewEvents, type PreviewResult } from './previewPolicy';

export type Phase = 'checking' | 'loading' | 'settling' | 'done';
export interface PreviewState { phase: Phase; loadUrl?: string; status: string; hops: Hop[]; result?: PreviewResult; }
export interface Deps {
  analyze: (url: string) => Analysis;
  lookup?: (url: string) => Promise<HeaderResult>;
  setTimer: (fn: () => void, ms: number) => any;
  clearTimer: (t: any) => void;
}
export interface Options { settleMs: number; maxMs: number; }
// Quiet time before the result is shown, and the overall time limit (milliseconds).
export const DEFAULTS: Options = { settleMs: 3000, maxMs: 20000 };

const PASS_SCHEMES = /^(about:blank|about:srcdoc)/i;
// One form for each address (lowercase scheme and host, no trailing slash), so repeats are recognized.
export const canonical = (u: string) => {
  const m = /^(https?):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?/i.exec(u.trim());
  if (!m) return u.trim();
  return `${m[1].toLowerCase()}://${m[2].toLowerCase()}${m[3].replace(/\/+$/, '')}${m[4] ?? ''}`;
};

// Runs one Safe preview: vets every navigation before it may load, collects the page's events,
// and finishes when the page has been quiet for settleMs (or after maxMs).
export class PreviewController {
  private ev: PreviewEvents = emptyEvents();
  private hops: Hop[] = [];
  private vetted = new Set<string>();
  private inFlight = new Set<string>();
  private settleTimer: any = null;
  private maxTimer: any = null;
  private done = false;
  private state: PreviewState;

  constructor(private start: Analysis, private deps: Deps, private onChange: (s: PreviewState) => void, private opts: Options = DEFAULTS) {
    this.state = { phase: 'checking', status: 'Checking the link…', hops: [] };
  }

  private emit(patch: Partial<PreviewState>) { this.state = { ...this.state, ...patch, hops: [...this.hops] }; this.onChange(this.state); }
  getState() { return this.state; }

  begin() {
    this.maxTimer = this.deps.setTimer(() => { this.ev.timedOut = true; this.finish(); }, this.opts.maxMs);
    void this.vet(this.start.openUrl ?? this.start.input, 'start');
  }

  cancel() { this.done = true; this.clearTimers(); }

  private clearTimers() {
    if (this.settleTimer) this.deps.clearTimer(this.settleTimer);
    if (this.maxTimer) this.deps.clearTimer(this.maxTimer);
    this.settleTimer = this.maxTimer = null;
  }

  private finish() {
    if (this.done) return;
    this.done = true;
    this.clearTimers();
    const result = summarize(this.start, this.hops, this.ev);
    this.emit({ phase: 'done', status: 'Finished', result });
  }

  private pushHop(url: string, source: HopSource, analysis: Analysis, h?: HeaderResult) {
    const last = this.hops[this.hops.length - 1];
    if (last && canonical(last.url) === canonical(url)) return last;
    const hop: Hop = { url, source, analysis, status: h?.status, contentType: h?.contentType };
    this.hops.push(hop);
    if (this.hops.length > MAX_HOPS) { this.ev.tooManyHops = true; this.finish(); }
    return hop;
  }

  /** Check an address before the WebView may load it. */
  async vet(url: string, source: HopSource) {
    if (this.done) return;
    const key = canonical(url);
    if (this.inFlight.has(key)) return;
    this.inFlight.add(key);
    if (this.settleTimer) { this.deps.clearTimer(this.settleTimer); this.settleTimer = null; }
    const a = this.deps.analyze(url);
    this.pushHop(url, source, a);
    if (this.done) return;
    if (a.verdict === 'block') { this.finish(); return; }
    this.emit({ phase: 'checking', status: `Checking ${a.regDomain ?? 'the address'}…` });

    const h = await (this.deps.lookup ?? lookupHeaders)(url);
    this.inFlight.delete(key);
    if (this.done) return;
    if (!h.ok || !h.finalUrl) {
      if (this.ev.pagesLoaded === 0) { this.ev.loadError = h.error ?? 'no response'; this.finish(); return; }
      // A loaded page tried to go somewhere that does not answer: the WebView stays on the current
      // page, so note it and keep watching that page.
      this.ev.deadEnds.push(url);
      this.armSettle();
      return;
    }
    let target = h.finalUrl;
    if (canonical(target) !== key) {
      const b = this.deps.analyze(target);
      this.pushHop(target, 'server-redirect', b, h);
      if (this.done) return;
      if (b.verdict === 'block') { this.finish(); return; }
    } else if (this.hops.length) {
      const last = this.hops[this.hops.length - 1]; last.status = h.status; last.contentType = h.contentType;
    }
    if (isDownload(h)) { this.ev.downloads.push(target); this.finish(); return; }
    this.vetted.add(canonical(target));
    this.emit({ phase: 'loading', loadUrl: target, status: `Loading ${this.hops[this.hops.length - 1].analysis.regDomain ?? 'the page'}…` });
  }

  // ---- WebView event handlers (must answer synchronously and fast) ----

  /** onShouldStartLoadWithRequest. Returns true only for addresses already vetted. */
  shouldStart(req: { url: string; isTopFrame?: boolean; navigationType?: string }): boolean {
    if (this.done) return false;
    const url = req.url;
    if (PASS_SCHEMES.test(url)) return true;
    const web = /^https?:\/\//i.test(url);
    if (req.isTopFrame === false) {
      if (web) return true;                     // sub-frames and embeds load inside the sandbox
      this.ev.blockedSchemes.push(url); this.finishSoon(); return false;
    }
    if (!web) { this.ev.blockedSchemes.push(url); this.finishSoon(); return false; }
    if (this.vetted.has(canonical(url))) return true;
    if (req.navigationType === 'formsubmit') this.ev.formSubmits.push(url);
    void this.vet(url, 'page-redirect');
    return false;
  }

  /** onLoadStart: a second guard in case a navigation slipped past shouldStart (Android allows a
   *  navigation if the JavaScript answer takes longer than 250 ms). Returns true to stop loading. */
  onLoadStart(url: string): boolean {
    if (this.done || PASS_SCHEMES.test(url) || this.vetted.has(canonical(url))) return false;
    if (/^https?:\/\//i.test(url)) void this.vet(url, 'page-redirect');
    else { this.ev.blockedSchemes.push(url); this.finishSoon(); }
    return true;
  }

  onLoadEnd(url: string) {
    if (this.done || !this.vetted.has(canonical(url))) return;
    this.ev.pagesLoaded += 1;
    this.armSettle();
  }

  /** Finish once the page has been quiet (no navigation being checked) for settleMs. */
  private armSettle() {
    if (this.done || this.inFlight.size) return;
    if (this.settleTimer) this.deps.clearTimer(this.settleTimer);
    this.emit({ phase: 'settling', status: 'Watching for redirects…' });
    this.settleTimer = this.deps.setTimer(() => this.finish(), this.opts.settleMs);
  }

  onLoadError(description: string) {
    if (this.done) return;
    if (this.ev.pagesLoaded === 0 && !this.inFlight.size) { this.ev.loadError = description || 'the page did not load'; this.finish(); }
  }

  onHttpError(url: string, status: number) { if (!this.done) this.ev.httpErrors.push({ url, status }); }
  onOpenWindow(url: string) { if (!this.done) this.ev.popups.push(url); }
  onFileDownload(url: string) { if (!this.done) { this.ev.downloads.push(url); this.finish(); } }

  /** Messages from the injected monitor. Unknown or malformed messages are ignored. */
  onMessage(data: string) {
    if (this.done) return;
    let m: any;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object' || typeof m.href !== 'string') return;
    if (m.t === 'pw' && !this.ev.passwordPages.includes(m.href)) this.ev.passwordPages.push(m.href);
    else if (m.t === 'popup') this.ev.popups.push(m.href);
    else if (m.t === 'autosubmit') this.ev.formSubmits.push(m.href);
  }

  private finishSoon() { this.deps.setTimer(() => this.finish(), 0); }
}
