// Turns what the safe preview observed into a verdict. Pure function, so it is unit-tested with
// simulated sessions (scripts/test_core.ts).
import type { Analysis, Finding } from './analyze';
import { splitUrl, registeredDomain } from './normalize';
import { trustedSignIn } from './trustedSignIn';

export type HopSource = 'start' | 'server-redirect' | 'page-redirect';
export interface Hop { url: string; source: HopSource; analysis: Analysis; status?: number; contentType?: string; }
export interface PreviewEvents {
  passwordPages: string[]; popups: string[]; downloads: string[]; blockedSchemes: string[];
  formSubmits: string[]; httpErrors: { url: string; status: number }[]; deadEnds: string[];
  loadError?: string; timedOut: boolean; tooManyHops: boolean; pagesLoaded: number;
}
export type PreviewOutcome = 'clean' | 'warn' | 'block' | 'unreachable';
export interface PreviewResult { outcome: PreviewOutcome; findings: Finding[]; hops: Hop[]; finalUrl?: string; domains: string[]; }

// The preview stops after MAX_HOPS steps; bouncing through more than MAX_SITES sites is a warning.
export const MAX_HOPS = 8;
export const MAX_SITES = 3;

export const emptyEvents = (): PreviewEvents => ({ passwordPages: [], popups: [], downloads: [], blockedSchemes: [], formSubmits: [], httpErrors: [], deadEnds: [], timedOut: false, tooManyHops: false, pagesLoaded: 0 });

// Registered domain of a link, or just its scheme (such as 'intent:') when it has no host.
export function domainOf(url: string): string {
  const hp = splitUrl(url);
  return hp ? registeredDomain(hp[0]) : url.split(':')[0] + ':';
}
const short = (u: string) => (u.length > 60 ? u.slice(0, 57) + '...' : u);

// Turn a preview's steps and page events into its outcome and findings.
export function summarize(start: Analysis, hops: Hop[], ev: PreviewEvents): PreviewResult {
  const f: Finding[] = [];
  // The same finding is reported once, however many steps produced it.
  const add = (level: Finding['level'], text: string) => { if (!f.some(x => x.text === text)) f.push({ level, text, source: 'preview' }); };
  const signIns = new Map<string, string>();   // trusted sign-in pages the link passed through
  const startDomain = start.regDomain ?? domainOf(start.openUrl ?? start.input);
  const domains: string[] = [];
  for (const h of hops) { const d = h.analysis.regDomain ?? domainOf(h.url); if (!domains.includes(d)) domains.push(d); }

  // Block-level: something the preview stopped from happening.
  for (const u of ev.blockedSchemes) add('block', `The page tried to open another app or run code (${short(u)}). It was stopped.`);
  for (const u of ev.downloads) add('block', ev.pagesLoaded === 0
    ? `The link is a file download (${short(u)}), not a web page. It was stopped before anything was saved.`
    : `The page tried to download a file (${short(u)}). It was stopped; nothing was saved.`);
  for (const h of hops) {
    if (h.analysis.verdict === 'block') {
      const why = h.analysis.findings.find(x => x.level === 'block')?.text ?? 'It is blocked.';
      add('block', h.source === 'start' ? why : `It forwarded to ${h.analysis.regDomain ?? short(h.url)}. ${why}`);
    }
  }

  // Warn-level: suspicious behavior that was observed.
  const flaggedStart = start.verdict === 'warn' || start.verdict === 'hidden';
  for (const h of hops) {
    if (h.source === 'start' || h.analysis.verdict !== 'warn') continue;
    if ((h.analysis.regDomain ?? '') === startDomain) continue;
    const t = trustedSignIn(h.url);
    if (t && !h.analysis.findings.some(x => x.level === 'block')) { signIns.set(t.host, t.name); continue; }
    const why = h.analysis.findings.find(x => x.level === 'warn')?.text ?? 'It was flagged.';
    add('warn', `It forwarded to ${h.analysis.regDomain ?? short(h.url)}. ${why}`);
  }
  for (const page of ev.passwordPages) {
    const t = trustedSignIn(page);
    if (t) { signIns.set(t.host, t.name); continue; }
    const d = domainOf(page);
    const pageHop = [...hops].reverse().find(h => domainOf(h.url) === d);
    const risky = d !== startDomain || flaggedStart || pageHop?.analysis.verdict === 'warn';
    if (risky) add('warn', `The page asks for a password on ${d}. Never sign in from a QR code unless you are sure the site is genuine.`);
    else add('note', `The page has a sign-in form on ${d}. Only sign in if you recognize that site.`);
  }
  if (ev.tooManyHops) add('warn', `It kept forwarding (more than ${MAX_HOPS} steps) and the preview stopped following it.`);
  if (domains.length > MAX_SITES) add('warn', `It bounced through ${domains.length} different sites: ${domains.join(' → ')}.`);
  if (ev.formSubmits.length) add('warn', 'The page tried to send a form by itself. It was stopped.');

  // Notes: context for the user.
  for (const [host, name] of signIns) add('note', `It goes through ${name}'s own sign-in page (${host}). The preview is signed out, so a sign-in step is expected. Only sign in if your browser's address bar shows ${host}.`);
  if (ev.popups.length) add('note', ev.popups.length === 1 ? 'It tried to open a new window; it was blocked.' : `It tried to open ${ev.popups.length} new windows; they were blocked.`);
  for (const e of ev.httpErrors.slice(0, 2)) add('note', `The site answered with an error (${e.status}).`);
  for (const u of ev.deadEnds.slice(0, 2)) add('note', `The page tried to go to ${domainOf(u)}, which did not respond, so it stayed where it was.`);
  if (ev.timedOut) add('note', 'The page was still loading when the preview stopped; the result covers what loaded.');
  // The final address is the last page that actually loaded, never a blocked or dead-end step.
  const last = [...hops].reverse().find(h => h.analysis.verdict !== 'block' && !ev.deadEnds.includes(h.url));
  const finalUrl = last?.url;
  const finalDomain = finalUrl ? domainOf(finalUrl) : undefined;
  if (finalDomain && finalDomain !== startDomain) add('note', `The link ends on ${finalDomain}.`);

  let outcome: PreviewOutcome;
  if (f.some(x => x.level === 'block')) outcome = 'block';
  else if (ev.pagesLoaded === 0 && ev.loadError) { outcome = 'unreachable'; add('note', `The page could not be loaded: ${ev.loadError}`); }
  else if (f.some(x => x.level === 'warn')) outcome = 'warn';
  else {
    outcome = 'clean';
    if (start.verdict === 'warn') {
      const why = start.findings.filter(x => x.level === 'warn').map(x => x.text).join(' ');
      add('note', `Nothing harmful happened while previewing, but the address itself was flagged: ${why}`);
    }
  }
  return { outcome, findings: f, hops, finalUrl, domains };
}
