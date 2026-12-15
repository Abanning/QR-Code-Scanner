// Domain-first display: the registered domain (the part someone had to buy) is what the user
// should judge, so the card shows it first and highlights it inside the full link.
import { splitParts, registeredDomain, IP_RE } from './normalize';

export interface LinkParts { opens: string; before: string; domain: string; after: string; }

// Split a link into what it opens, the text before the registered domain, the domain, and the rest.
// Returns null when the link has no host.
export function linkParts(raw: string): LinkParts | null {
  const p = splitParts(raw);
  if (!p) return null;
  const host = p.host.replace(/^\.+|\.+$/g, '');
  if (!host) return null;
  const reg = IP_RE.test(host) ? host : registeredDomain(host.startsWith('www.') ? host.slice(4) : host);
  const at = host.lastIndexOf(reg);
  const sub = at > 0 ? host.slice(0, at) : '';
  const shownScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw.trim()) ? p.scheme + '://' : '';
  const userinfo = p.userinfo ? p.userinfo + '@' : '';
  const port = p.port ? ':' + p.port : '';
  const query = p.query ? '?' + p.query : '';
  const fragment = p.fragment ? '#' + p.fragment : '';
  return { opens: reg, before: shownScheme + userinfo + sub, domain: at >= 0 ? reg : host, after: port + p.path + query + fragment };
}
