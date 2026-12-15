"""Link normalization shared by the dataset builder and feature extraction.
The model only ever sees host + path. The query string, fragment, scheme, userinfo, port,
leading www. and trailing slash are removed (see config.json for why)."""
import re
from urllib.parse import urlsplit

import tldextract

EXTRACT = tldextract.TLDExtract(suffix_list_urls=())  # bundled public-suffix snapshot, offline
IP_RE = re.compile(r"^\d{1,3}(\.\d{1,3}){3}$")
SCHEME_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]{0,15}://")


def split_url(url):
    """Return (host, path) or None if the link cannot be parsed into a host."""
    s = str(url).strip()
    if not SCHEME_RE.match(s):
        s = "http://" + s
    try:
        sp = urlsplit(s)
        host = sp.hostname or ""
    except ValueError:
        return None
    host = host.strip(".").lower()
    if host.startswith("www."):
        host = host[4:]
    if not host or " " in host or "." not in host:
        return None
    path = sp.path or ""
    path = re.sub(r"/+$", "", path)
    return host, path


def query_of(url):
    """The raw query string (without '?'), parsed exactly as split_url parses the link. Used only by
    the exact-match blocklist; the model never sees the query."""
    s = str(url).strip()
    if not SCHEME_RE.match(s):
        s = "http://" + s
    try:
        return urlsplit(s).query
    except ValueError:
        return ""


def normalize(url):
    """Return the link as the model sees it (host + path), or None if it cannot be parsed."""
    hp = split_url(url)
    return None if hp is None else hp[0] + hp[1]


def registered_domain(host):
    """Return the registered domain (the part someone had to buy), or the address itself for an IP host."""
    if IP_RE.match(host):
        return host
    ext = EXTRACT(host)
    return ext.top_domain_under_public_suffix or host
