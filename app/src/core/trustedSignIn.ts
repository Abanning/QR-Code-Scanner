// Trusted sign-in pages, frozen 2026-12-12 from each provider's own documentation.
// Matched on the EXACT host name over https only: nobody else can publish a page on
// accounts.google.com, but anyone can on sites.google.com or docs.google.com, so the rest of
// google.com is NOT trusted. Used only by Safe preview, so that a provider's normal sign-in step
// (a password field, a continue= address in the link) is a note instead of a warning.
// Limit: a malicious app can still ask for account access through a real sign-in (consent phishing).
export const TRUSTED_SIGN_IN: Readonly<Record<string, string>> = Object.freeze({
  'accounts.google.com': 'Google',
  'login.microsoftonline.com': 'Microsoft',
  'login.live.com': 'Microsoft',
  'appleid.apple.com': 'Apple',
  'idp.u.washington.edu': 'UW NetID',          // UW Shibboleth IdP (ciso.uw.edu / ois.uw.edu docs)
});

/** The provider's name if the address is one of its sign-in pages, otherwise undefined. */
export function trustedSignIn(url: string): { host: string; name: string } | undefined {
  // https only, no user info (blocks https://accounts.google.com@evil.example), default port only.
  const m = /^https:\/\/([a-z0-9.-]+)(?::443)?(?:[/?#]|$)/i.exec(url.trim());
  if (!m) return undefined;
  const host = m[1].toLowerCase().replace(/\.$/, '');
  const name = TRUSTED_SIGN_IN[host];
  return name ? { host, name } : undefined;
}
