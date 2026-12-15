// Port of src/features.py. data/model golden.json checks that both give identical values.
import { IP_RE } from './normalize';

const TLD_GENERIC_TRUSTED = new Set(['org', 'net', 'edu', 'gov', 'mil', 'int']);
const TLD_CHEAP = new Set(['top', 'xyz', 'info', 'online', 'site', 'click', 'shop', 'live', 'icu', 'cfd', 'lat', 'sbs', 'cyou',
  'buzz', 'store', 'rest', 'monster', 'best', 'support', 'vip', 'win', 'bond', 'work', 'fun', 'life', 'link',
  'pw', 'tk', 'ml', 'ga', 'cf', 'gq', 'cc', 'ws', 'su', 'ru', 'cn']);
const PAGE_EXT = ['.php', '.html', '.htm', '.asp', '.aspx', '.jsp', '.cgi'];
const DOWNLOAD_EXT = ['.exe', '.apk', '.zip', '.rar', '.msi', '.dmg', '.scr', '.bin', '.sh', '.jar', '.7z', '.iso', '.bat', '.ps1', '.vbs'];
const BAIT_WORDS = ['login', 'signin', 'sign-in', 'logon', 'verify', 'verification', 'account', 'secure', 'security', 'update',
  'banking', 'wallet', 'confirm', 'password', 'billing', 'webscr', 'recover', 'unlock', 'suspend', 'auth',
  'validate', 'invoice', 'payment', 'refund', 'claim', 'gift', 'bonus', 'free', 'prize', 'support'];
const BRANDS = ['paypal', 'apple', 'icloud', 'microsoft', 'office365', 'outlook', 'netflix', 'amazon', 'google', 'facebook',
  'instagram', 'whatsapp', 'chase', 'wellsfargo', 'bankofamerica', 'citi', 'usps', 'fedex', 'dhl', 'ups',
  'coinbase', 'binance', 'metamask', 'steam', 'ebay', 'adobe', 'docusign', 'dropbox', 'linkedin', 'irs',
  'allegro', 'santander', 'hsbc', 'att', 'verizon', 'tmobile', 'walmart', 'costco', 'spotify', 'roblox'];
// Free hosting platforms where anyone can publish a page (same list as src/features.py).
export const FREE_HOST_PLATFORMS = new Set(['vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'weebly.com', 'weeblysite.com',
  'wixsite.com', 'square.site', 'webflow.io', 'framer.app', 'github.io', 'firebaseapp.com',
  'web.app', 'glitch.me', 'onrender.com', 'herokuapp.com', '000webhostapp.com', 'godaddysites.com',
  'blogspot.com', 'sites.google.com', 'googleapis.com', 'lovable.app', 'bolt.host', 'replit.app',
  'azurewebsites.net', 'cloudfront.net', 'r2.dev', 'ipfs.io', 'scanned.page', 'carrd.co']);
const TOKEN_SPLIT = /[/\-._~]+/;
const RANDOM_TOKEN = /(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{16,}/;

// The order of the model's 31 inputs (same order as src/features.py).
export const FEATURE_NAMES = [
  'host_length', 'host_label_count', 'subdomain_depth', 'host_digit_ratio', 'host_hyphen_count', 'host_entropy',
  'host_is_ip', 'host_has_punycode', 'host_non_ascii', 'longest_host_label', 'domain_name_length',
  'tld_com', 'tld_generic_trusted', 'tld_country', 'tld_cheap', 'tld_other',
  'path_length', 'path_depth', 'path_digit_ratio', 'path_special_count', 'path_dot_count', 'path_double_slash',
  'path_longest_token', 'path_entropy', 'path_ext_page', 'path_ext_download',
  'bait_word_count', 'brand_outside_domain', 'random_token', 'free_host_platform', 'is_homepage',
];

const len = (s: string) => Array.from(s).length;           // Python len() counts code points
const slice = (s: string, a: number, b?: number) => Array.from(s).slice(a, b).join('');
function countSub(s: string, sub: string): number {          // Python str.count (non-overlapping)
  let n = 0, i = 0;
  while ((i = s.indexOf(sub, i)) !== -1) { n++; i += sub.length; }
  return n;
}
const digits = (s: string) => Array.from(s).filter(c => c >= '0' && c <= '9').length;

// Shannon entropy in bits per character (0 for an empty string), as in src/features.py.
export function entropy(s: string): number {
  const chars = Array.from(s);
  if (!chars.length) return 0;
  const counts = new Map<string, number>();
  for (const c of chars) counts.set(c, (counts.get(c) ?? 0) + 1);
  let h = 0;
  for (const c of counts.values()) { const p = c / chars.length; h -= p * Math.log2(p); }
  return h;
}

// The 31 features of one link, computed exactly as extract() in src/features.py.
export function extract(host: string, path: string, regDomain: string): number[] {
  const isIp = IP_RE.test(host);
  const labels = host.split('.');
  const regLabels = regDomain.split('.');
  const tld = isIp ? '' : labels[labels.length - 1];
  const name = isIp ? '' : regLabels[0];
  const lower = (host + path).toLowerCase();
  const pathLower = path.toLowerCase();
  const outside = slice(host, 0, Math.max(0, len(host) - len(regDomain))) + pathLower;
  const tokens = path.split(TOKEN_SPLIT).filter(t => t);
  const f: Record<string, number> = {
    host_length: len(host),
    host_label_count: labels.length,
    subdomain_depth: isIp ? 0 : Math.max(0, labels.length - regLabels.length),
    host_digit_ratio: digits(host) / len(host),
    host_hyphen_count: countSub(host, '-'),
    host_entropy: entropy(host),
    host_is_ip: +isIp,
    host_has_punycode: +host.includes('xn--'),
    host_non_ascii: +Array.from(host).some(c => c.codePointAt(0)! > 127),
    longest_host_label: Math.max(...labels.map(len)),
    domain_name_length: len(name),
    tld_com: +(tld === 'com'),
    tld_generic_trusted: +TLD_GENERIC_TRUSTED.has(tld),
    tld_country: +(len(tld) === 2 && !TLD_CHEAP.has(tld)),
    tld_cheap: +TLD_CHEAP.has(tld),
    tld_other: 0,
    path_length: len(path),
    path_depth: countSub(path, '/'),
    path_digit_ratio: path ? digits(path) / len(path) : 0,
    path_special_count: Array.from('%~_=@!$&;,+').reduce((n, ch) => n + countSub(path, ch), 0),
    path_dot_count: countSub(path, '.'),
    path_double_slash: +path.includes('//'),
    path_longest_token: tokens.length ? Math.max(...tokens.map(len)) : 0,
    path_entropy: entropy(path),
    path_ext_page: +PAGE_EXT.some(e => pathLower.endsWith(e)),
    path_ext_download: +DOWNLOAD_EXT.some(e => pathLower.endsWith(e)),
    bait_word_count: BAIT_WORDS.reduce((n, w) => n + countSub(lower, w), 0),
    brand_outside_domain: +(BRANDS.some(b => outside.includes(b)) && !BRANDS.some(b => name.includes(b))),
    random_token: +RANDOM_TOKEN.test(lower),
    free_host_platform: +(FREE_HOST_PLATFORMS.has(regDomain) || [...FREE_HOST_PLATFORMS].some(p => host.endsWith('.' + p) || host === p)),
    is_homepage: +(path === ''),
  };
  if (!isIp && !(f.tld_com || f.tld_generic_trusted || f.tld_country || f.tld_cheap)) f.tld_other = 1;
  return FEATURE_NAMES.map(k => f[k]);
}
