// Port of src/urlnorm.py. The model only sees host + path (see config.json).
import { parse } from 'tldts';

const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]{0,15}:\/\//;
export const IP_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

export interface SplitUrl { scheme: string; userinfo: string; host: string; port: string; path: string; query: string; fragment: string; }

/** Mirrors Python urllib.parse.urlsplit closely enough for http(s) links. */
export function splitParts(raw: string): SplitUrl | null {
  let s = raw.trim().replace(/[\t\n\r]/g, '');
  if (!SCHEME_RE.test(s)) s = 'http://' + s;
  const schemeEnd = s.indexOf('://');
  const scheme = s.slice(0, schemeEnd).toLowerCase();
  let rest = s.slice(schemeEnd + 3);
  let fragment = '', query = '';
  const hashAt = rest.indexOf('#');
  if (hashAt >= 0) { fragment = rest.slice(hashAt + 1); rest = rest.slice(0, hashAt); }
  const qAt = rest.indexOf('?');
  if (qAt >= 0) { query = rest.slice(qAt + 1); rest = rest.slice(0, qAt); }
  const slashAt = rest.indexOf('/');
  const netloc = slashAt >= 0 ? rest.slice(0, slashAt) : rest;
  const path = slashAt >= 0 ? rest.slice(slashAt) : '';
  const atAt = netloc.lastIndexOf('@');
  const userinfo = atAt >= 0 ? netloc.slice(0, atAt) : '';
  let hostport = atAt >= 0 ? netloc.slice(atAt + 1) : netloc;
  let port = '';
  if (hostport.startsWith('[')) return null; // IPv6 literals are not supported by the model
  const colon = hostport.lastIndexOf(':');
  if (colon >= 0) { port = hostport.slice(colon + 1); hostport = hostport.slice(0, colon); }
  return { scheme, userinfo, host: hostport.toLowerCase(), port, path, query, fragment };
}

/** Port of split_url(): returns [host, path] or null. */
export function splitUrl(raw: string): [string, string] | null {
  const p = splitParts(raw);
  if (!p) return null;
  let host = p.host.replace(/^\.+|\.+$/g, '');
  if (host.startsWith('www.')) host = host.slice(4);
  if (!host || host.includes(' ') || !host.includes('.')) return null;
  return [host, p.path.replace(/\/+$/, '')];
}

/** Port of registered_domain(): unknown suffixes fall back to the full host, as tldextract does. */
export function registeredDomain(host: string): string {
  if (IP_RE.test(host)) return host;
  const r = parse(host, { allowPrivateDomains: false });
  if (!r.isIcann || !r.domain) return host;
  return r.domain;
}
