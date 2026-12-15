// Opt-in "Reveal destination": asks the link service where a link goes with a headers-only request,
// then checks the final address with the same pipeline. The page itself is never opened or run.
import { analyze, type Analysis } from './analyze';
import { lookupHeaders, isDownload } from './headers';

export interface RevealResult { analysis?: Analysis; error?: string; unchanged?: boolean; }

const canon = (u: string) => u.replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();

// Reveal destination for a Destination Hidden link: one headers-only lookup, then the final address
// goes through analyze(). unchanged is true when the service did not forward anywhere new.
export async function revealDestination(a: Analysis, fetchImpl?: (u: string, i?: any) => Promise<any>, timeoutMs = 8000): Promise<RevealResult> {
  if (a.kind !== 'url' || !a.openUrl) return { error: 'Only web links can be revealed.' };
  const h = await lookupHeaders(a.openUrl, fetchImpl, timeoutMs);
  if (!h.ok || !h.finalUrl) return { error: h.error ?? 'The destination could not be read.' };
  if (canon(h.finalUrl) === canon(h.startUrl)) {
    return { unchanged: true, error: `${a.service?.name ?? 'The service'} did not reveal a destination with a standard redirect. It may use code inside the page; Safe preview can follow it.` };
  }
  const next = analyze(h.finalUrl);
  next.revealedFrom = a.input;
  next.findings.push({ level: 'note', source: 'reveal', text: `Revealed by asking ${a.service?.name ?? a.regDomain ?? 'the link service'} for the destination (headers only; the page was not opened).` });
  if (isDownload(h)) {
    next.findings.unshift({ level: 'warn', source: 'reveal', text: `The destination is a file download${h.contentType ? ` (${h.contentType.split(';')[0]})` : ''}, not a web page.` });
    if (next.verdict === 'safe' || next.verdict === 'hidden') next.verdict = 'warn';
  }
  return { analysis: next };
}
