// Offline blocklist of links reported to PhishTank and OpenPhish (src/build_blocklist.py).
// Key = host + path as the model sees it, plus "?" + the raw query when the reported link had one.
// The query must stay in the key, or one reported redirect such as google.com/url?q=... would block
// every google.com/url link. Only truncated SHA-256 fingerprints of keys are shipped, so the app
// carries no readable list of live phishing links. A scanned link matches if its key with its query,
// or its key without the query (reports that had no query), is listed. No network access.
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import data from '../model/blocklist.json';

const DOC = data as unknown as { hash_chars: number; count: number; created: string; sources: string[]; hashes: string };
// Size, creation date, and source snapshots of the bundled blocklist.
export const BLOCKLIST_INFO = { count: DOC.count, created: DOC.created, sources: DOC.sources };

let table: Set<string> | null = null;
let extra: Set<string> = new Set();

function load(): Set<string> {
  if (!table) {
    table = new Set();
    const n = DOC.hash_chars;
    for (let i = 0; i < DOC.hashes.length; i += n) table.add(DOC.hashes.slice(i, i + n));
  }
  return table;
}

/** Fingerprint of a key, identical to norm_hash() in src/build_blocklist.py. */
export function fingerprint(key: string): string {
  return bytesToHex(sha256(utf8ToBytes(key))).slice(0, DOC.hash_chars);
}

const listed = (key: string) => { const f = fingerprint(key); return load().has(f) || extra.has(f); };

/** norm = host + path from splitUrl(); query = the raw query string without '?'. */
export function isBlocklisted(norm: string, query = ''): boolean {
  return (query !== '' && listed(norm + '?' + query)) || listed(norm);
}

/** Tests only: add fingerprints for made-up links, so no real phishing link is needed in a test. */
export function addTestEntries(norms: string[]) { extra = new Set([...extra, ...norms.map(fingerprint)]); }
