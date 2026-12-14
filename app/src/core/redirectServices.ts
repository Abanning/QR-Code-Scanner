// Redirect services: links whose real destination is chosen by a third-party service and hidden in
// a short token, so the address itself carries no evidence about where it leads.
//
// The list is defined by FUNCTION, not by test results: every entry is a service whose documented
// purpose is to forward visitors elsewhere. It was frozen on 2026-12-12, after the round 2 real-QR
// links were scored (so round 2 is development data) and before round 3 was collected (the clean
// test). The model is never consulted for these links: our training data holds 348 malicious and
// only 6 harmless links from such services, so its score there would only reflect that imbalance.

export type ServiceKind = 'shortener' | 'qr_generator' | 'deep_link' | 'invite_or_form';

export interface RedirectService { name: string; kind: ServiceKind; }

const S = (name: string, kind: ServiceKind): RedirectService => ({ name, kind });

export const REDIRECT_SERVICES: Record<string, RedirectService> = {
  // General link shorteners
  'bit.ly': S('Bitly', 'shortener'), 'bitly.com': S('Bitly', 'shortener'), 'j.mp': S('Bitly', 'shortener'),
  'tinyurl.com': S('TinyURL', 'shortener'), 't.co': S('X (Twitter)', 'shortener'), 'goo.gl': S('Google', 'shortener'),
  'ow.ly': S('Hootsuite', 'shortener'), 'is.gd': S('is.gd', 'shortener'), 'v.gd': S('v.gd', 'shortener'),
  'buff.ly': S('Buffer', 'shortener'), 'rebrand.ly': S('Rebrandly', 'shortener'), 'cutt.ly': S('Cuttly', 'shortener'),
  'shorturl.at': S('ShortURL', 'shortener'), 'tiny.cc': S('tiny.cc', 'shortener'), 'rb.gy': S('rb.gy', 'shortener'),
  't.ly': S('T.LY', 'shortener'), 's.id': S('s.id', 'shortener'), 'lnkd.in': S('LinkedIn', 'shortener'),
  'shor.by': S('Shorby', 'shortener'), 'bl.ink': S('BL.INK', 'shortener'), 'short.gy': S('Short.io', 'shortener'),
  'tr.ee': S('Linktree', 'shortener'), 'clck.ru': S('Yandex', 'shortener'), 'shorturl.asia': S('ShortURL', 'shortener'),
  // QR-code generators that print their own redirect link into the code
  'qrco.de': S('QR Code Generator', 'qr_generator'), 'l.ead.me': S('QR Code Generator', 'qr_generator'),
  'qr.codes': S('QR Codes', 'qr_generator'), 'qr.link': S('QR.link', 'qr_generator'),
  'qrcodes.pro': S('QRCodes.pro', 'qr_generator'), 'qr-codes.io': S('QR-Codes.io', 'qr_generator'),
  'hovqr.to': S('Hovercode', 'qr_generator'), 'me-qr.com': S('ME-QR', 'qr_generator'), 'uqr.me': S('uQR.me', 'qr_generator'),
  'qr.page': S('Uniqode', 'qr_generator'), 'qrfy.io': S('QRFY', 'qr_generator'),
  // App deep-link and attribution services (forward to an app store or a web page)
  'app.link': S('Branch', 'deep_link'), 'onelink.me': S('AppsFlyer', 'deep_link'), 'page.link': S('Firebase', 'deep_link'),
  'adj.st': S('Adjust', 'deep_link'), 'sng.link': S('Singular', 'deep_link'),
  // Invite and form short links (the platform is known, but anyone can create the content)
  'forms.gle': S('Google Forms', 'invite_or_form'), 'discord.gg': S('Discord', 'invite_or_form'),
  'eepurl.com': S('Mailchimp', 'invite_or_form'),
};

/** The service behind a host, matching the host itself or its registered domain. */
export function redirectService(host: string, regDomain: string): RedirectService | undefined {
  return REDIRECT_SERVICES[host] ?? REDIRECT_SERVICES[regDomain];
}
