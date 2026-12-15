// Decision pipeline: payload parser -> blocklist -> redirect services -> rules -> model -> policy.
// Every layer except the model is deterministic. Rules can only make a verdict stricter; they never
// clear a model warning. Order: Block > Warn > Destination hidden > Safe.
import { splitParts, splitUrl, registeredDomain, IP_RE } from './normalize';
import { extract } from './features';
import { score, THRESHOLD, MODEL_VERSION } from './model';
import { isBlocklisted, BLOCKLIST_INFO } from './blocklist';
import { redirectService, type RedirectService } from './redirectServices';
import { linkParts, type LinkParts } from './display';

export type Verdict = 'safe' | 'warn' | 'block' | 'info' | 'hidden';
export type FindingSource = 'rule' | 'model' | 'blocklist' | 'service' | 'payload' | 'reveal' | 'preview';
export interface Finding { level: 'block' | 'warn' | 'note'; text: string; source?: FindingSource; }
// Everything the verdict card needs to know about one scanned code.
export interface Analysis {
  input: string; kind: 'url' | 'wifi' | 'phone' | 'sms' | 'email' | 'otp' | 'crypto' | 'contact' | 'geo' | 'text' | 'app_link';
  verdict: Verdict; score?: number; threshold: number; modelVersion: string;
  displayHost?: string; regDomain?: string; link?: LinkParts; service?: RedirectService; blocklisted?: boolean;
  revealedFrom?: string; openUrl?: string; findings: Finding[]; details?: Record<string, string>;
}

const SERVICE_TEXT: Record<RedirectService['kind'], (name: string) => string> = {
  shortener: n => `${n} short link: the real destination is hidden until you reveal it.`,
  qr_generator: n => `${n} QR redirect: the code forwards to a destination chosen by its creator.`,
  deep_link: n => `${n} app link: it forwards to an app store or a web page chosen by its creator.`,
  invite_or_form: n => `Opens a ${n} link. Anyone can create these, so check who gave it to you and never enter a password.`,
};

const BLOCKED_SCHEMES = ['javascript', 'data', 'file', 'vbscript', 'intent', 'about', 'blob', 'content'];
const REDIRECT_PARAMS = /(^|&)(redirect|redirect_uri|redirect_url|url|u|next|return|returnurl|return_to|continue|dest|destination|target|goto|link)=/i;
const DOWNLOAD_EXT = /\.(exe|apk|zip|rar|msi|dmg|scr|bin|sh|jar|7z|iso|bat|ps1|vbs)$/i;

function base(input: string, kind: Analysis['kind'], verdict: Verdict, findings: Finding[], details?: Record<string, string>): Analysis {
  return { input, kind, verdict, threshold: THRESHOLD, modelVersion: MODEL_VERSION, findings, details };
}

function parseKv(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of body.split(/(?<!\\);/)) { const i = part.indexOf(':'); if (i > 0) out[part.slice(0, i).toUpperCase()] = part.slice(i + 1); }
  return out;
}

// Check one scanned payload through every layer and return its verdict and reasons.
export function analyze(raw: string): Analysis {
  const input = raw.trim();
  if (!input) return base(input, 'text', 'block', [{ level: 'block', text: 'The code is empty.' }]);
  const lower = input.toLowerCase();
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(input);
  const scheme = schemeMatch ? schemeMatch[1].toLowerCase() : '';

  // 1. Non-link payloads: show what the code really does.
  if (lower.startsWith('wifi:')) {
    const kv = parseKv(input.slice(5));
    const open = !kv.T || kv.T.toLowerCase() === 'nopass';
    return base(input, 'wifi', 'info', open ? [{ level: 'warn', text: 'Open Wi-Fi network: anyone nearby can see your traffic.' }] : [],
      { Network: kv.S ?? '(unnamed)', Security: kv.T || 'none' });
  }
  if (scheme === 'otpauth') return base(input, 'otp', 'warn', [{ level: 'warn', text: 'This adds a two-factor login code to an authenticator. Only scan it on the website of the account you are setting up.' }]);
  if (['bitcoin', 'ethereum', 'litecoin', 'monero', 'solana', 'dogecoin'].includes(scheme))
    return base(input, 'crypto', 'warn', [{ level: 'warn', text: 'Cryptocurrency payment request. Payments cannot be reversed; check the full address with the person you are paying.' }],
      { Address: input.slice(scheme.length + 1).split('?')[0] });
  if (scheme === 'tel') return base(input, 'phone', 'info', [{ level: 'note', text: 'Calls a phone number. Check it matches the business.' }], { Number: input.slice(4) });
  if (scheme === 'sms' || scheme === 'smsto') return base(input, 'sms', 'info', [{ level: 'note', text: 'Opens a text message to this number.' }], { Number: input.split(':')[1] ?? '' });
  if (scheme === 'mailto') return base(input, 'email', 'info', [], { To: input.slice(7).split('?')[0] });
  if (scheme === 'geo') return base(input, 'geo', 'info', [], { Location: input.slice(4) });
  if (lower.startsWith('begin:vcard') || lower.startsWith('mecard:')) return base(input, 'contact', 'info', [{ level: 'note', text: 'Adds a contact card.' }]);
  if (BLOCKED_SCHEMES.includes(scheme)) return base(input, 'app_link', 'block', [{ level: 'block', text: `Blocked: "${scheme}:" links can run code or open local files.` }]);
  if (scheme && scheme !== 'http' && scheme !== 'https' && input.includes('://'))
    return base(input, 'app_link', 'block', [{ level: 'block', text: `Blocked: this code opens another app ("${scheme}://"), which this scanner cannot check.` }]);
  if (!/^https?:\/\//i.test(input) && !/^[^\s/]+\.[a-z]{2,}([/:?#]|$)/i.test(input))
    return base(input, 'text', 'info', [{ level: 'note', text: 'Plain text, not a link.' }]);

  // 2. Links: blocklist and redirect services first, then rules on the full link (query included)
  //    and the model on host + path only.
  const parts = splitParts(input);
  const hp = splitUrl(input);
  if (!parts || !hp) return base(input, 'url', 'block', [{ level: 'block', text: 'The link is malformed and cannot be checked.', source: 'rule' }]);
  const [host, path] = hp;
  const reg = registeredDomain(host);
  const openUrl = /^https?:\/\//i.test(input) ? input : 'https://' + input;
  const link = linkParts(input) ?? undefined;
  const common = { displayHost: host, regDomain: reg, link, openUrl };

  if (isBlocklisted(host + path, parts.query)) {
    return { ...base(input, 'url', 'block', [{ level: 'block', source: 'blocklist',
      text: `This exact link was reported as phishing to PhishTank or OpenPhish (list of ${String(BLOCKLIST_INFO.count).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} links, ${BLOCKLIST_INFO.created}).` }]), ...common, blocklisted: true };
  }

  const findings: Finding[] = [];
  const rule = (level: Finding['level'], text: string) => findings.push({ level, text, source: 'rule' });
  if (IP_RE.test(host)) rule('warn', 'Uses a raw IP address instead of a website name.');
  if (host.includes('xn--') || /[^\x00-\x7f]/.test(host)) rule('warn', 'The web address uses look-alike or non-English characters.');
  if (parts.userinfo) rule('warn', 'Contains "@" before the web address, a trick to disguise the real site.');
  const q = parts.query;
  if (/https?(:|%3a)(\/\/|%2f%2f)/i.test(q) || REDIRECT_PARAMS.test(q)) rule('warn', 'Forwards you to another web address hidden in the link.');
  if (/[a-z0-9._%+-]+(@|%40)[a-z0-9.-]+\.[a-z]{2,}/i.test(q)) rule('warn', 'The link carries an email address, common in targeted phishing.');
  if (DOWNLOAD_EXT.test(path)) rule('warn', 'Downloads a file or app instead of opening a page.');
  if (parts.scheme === 'http') rule('note', 'Not encrypted (http): others on the network can see the page.');
  if (parts.port && !['80', '443'].includes(parts.port)) rule('note', `Uses an unusual port (${parts.port}).`);

  const service = redirectService(host, reg);
  if (service) {
    // The model is not consulted: the address says nothing about the hidden destination.
    findings.unshift({ level: 'note', source: 'service', text: SERVICE_TEXT[service.kind](service.name) });
    const verdict: Verdict = findings.some(f => f.level === 'warn') ? 'warn' : 'hidden';
    return { ...base(input, 'url', verdict, findings), ...common, service };
  }

  const s = score(extract(host, path, reg));
  if (s > THRESHOLD) findings.unshift({ level: 'warn', source: 'model', text: 'The model rates this address as likely phishing or malicious.' });
  const verdict: Verdict = findings.some(f => f.level === 'warn') ? 'warn' : 'safe';
  return { ...base(input, 'url', verdict, findings), score: s, ...common };
}
