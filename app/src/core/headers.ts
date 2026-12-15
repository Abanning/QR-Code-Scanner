// Headers-only lookups. React Native's fetch follows HTTP redirects itself (redirect: 'manual' is
// not supported), so the response reports the final address after all server redirects. Nothing
// is rendered and no page code runs. Redirects done by code inside a page are not visible here.

export interface HeaderResult {
  ok: boolean; startUrl: string; finalUrl?: string; status?: number;
  contentType?: string; contentDisposition?: string; method?: 'HEAD' | 'GET'; error?: string;
}

type FetchLike = (url: string, init?: any) => Promise<any>;

async function once(url: string, method: 'HEAD' | 'GET', fetchImpl: FetchLike, timeoutMs: number) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { method, signal: ctrl.signal, headers: { Accept: 'text/html,*/*;q=0.8' } });
  } finally { clearTimeout(timer); }
}

// One headers-only request (HEAD, or GET when the server refuses HEAD) that reports where the link
// finally lands after server redirects, with its status and content type.
export async function lookupHeaders(url: string, fetchImpl: FetchLike = fetch, timeoutMs = 8000): Promise<HeaderResult> {
  const startUrl = /^https?:\/\//i.test(url) ? url : 'https://' + url;
  let res: any; let method: 'HEAD' | 'GET' = 'HEAD';
  try {
    res = await once(startUrl, 'HEAD', fetchImpl, timeoutMs);
    if (res.status === 405 || res.status === 501 || res.status === 403) { method = 'GET'; res = await once(startUrl, 'GET', fetchImpl, timeoutMs); }
  } catch (e: any) {
    try { method = 'GET'; res = await once(startUrl, 'GET', fetchImpl, timeoutMs); }
    catch (e2: any) { return { ok: false, startUrl, error: e2?.name === 'AbortError' ? 'The link service did not answer in time.' : 'The link service could not be reached.' }; }
  }
  const get = (h: string) => (res.headers?.get?.(h) ?? undefined) || undefined;
  const finalUrl: string | undefined = res.url || undefined;
  return { ok: !!finalUrl, startUrl, finalUrl, status: res.status, contentType: get('content-type'),
           contentDisposition: get('content-disposition'), method, error: finalUrl ? undefined : 'The response did not include a final address.' };
}

const PAGE_TYPES = /^(text\/html|application\/xhtml\+xml|text\/plain)\b/i;

/** True when the response is a file download rather than a page the preview should render. */
export function isDownload(h: HeaderResult): boolean {
  if (h.contentDisposition && /attachment/i.test(h.contentDisposition)) return true;
  if (!h.contentType) return false;
  return !PAGE_TYPES.test(h.contentType) && !/^image\//i.test(h.contentType);
}
