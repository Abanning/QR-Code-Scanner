"""Feature extraction from a normalized link (host + path only).

This file is the reference implementation. The app's TypeScript port (app/src/core/features.ts) must
produce identical values; app/src/model/golden.json is the parity test between the two.
"""
import math, re
from collections import Counter

IP_RE = re.compile(r"^\d{1,3}(\.\d{1,3}){3}$")
TLD_GENERIC_TRUSTED = {"org", "net", "edu", "gov", "mil", "int"}
TLD_CHEAP = {"top", "xyz", "info", "online", "site", "click", "shop", "live", "icu", "cfd", "lat", "sbs", "cyou",
             "buzz", "store", "rest", "monster", "best", "support", "vip", "win", "bond", "work", "fun", "life", "link",
             "pw", "tk", "ml", "ga", "cf", "gq", "cc", "ws", "su", "ru", "cn"}
PAGE_EXT = (".php", ".html", ".htm", ".asp", ".aspx", ".jsp", ".cgi")
DOWNLOAD_EXT = (".exe", ".apk", ".zip", ".rar", ".msi", ".dmg", ".scr", ".bin", ".sh", ".jar", ".7z", ".iso", ".bat", ".ps1", ".vbs")
BAIT_WORDS = ("login", "signin", "sign-in", "logon", "verify", "verification", "account", "secure", "security", "update",
              "banking", "wallet", "confirm", "password", "billing", "webscr", "recover", "unlock", "suspend", "auth",
              "validate", "invoice", "payment", "refund", "claim", "gift", "bonus", "free", "prize", "support")
BRANDS = ("paypal", "apple", "icloud", "microsoft", "office365", "outlook", "netflix", "amazon", "google", "facebook",
          "instagram", "whatsapp", "chase", "wellsfargo", "bankofamerica", "citi", "usps", "fedex", "dhl", "ups",
          "coinbase", "binance", "metamask", "steam", "ebay", "adobe", "docusign", "dropbox", "linkedin", "irs",
          "allegro", "santander", "hsbc", "att", "verizon", "tmobile", "walmart", "costco", "spotify", "roblox")
FREE_HOST_PLATFORMS = {"vercel.app", "netlify.app", "pages.dev", "workers.dev", "weebly.com", "weeblysite.com",
                       "wixsite.com", "square.site", "webflow.io", "framer.app", "github.io", "firebaseapp.com",
                       "web.app", "glitch.me", "onrender.com", "herokuapp.com", "000webhostapp.com", "godaddysites.com",
                       "blogspot.com", "sites.google.com", "googleapis.com", "lovable.app", "bolt.host", "replit.app",
                       "azurewebsites.net", "cloudfront.net", "r2.dev", "ipfs.io", "scanned.page", "carrd.co"}
TOKEN_SPLIT = re.compile(r"[/\-._~]+")
RANDOM_TOKEN = re.compile(r"(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{16,}")

FEATURE_NAMES = [
    "host_length", "host_label_count", "subdomain_depth", "host_digit_ratio", "host_hyphen_count", "host_entropy",
    "host_is_ip", "host_has_punycode", "host_non_ascii", "longest_host_label", "domain_name_length",
    "tld_com", "tld_generic_trusted", "tld_country", "tld_cheap", "tld_other",
    "path_length", "path_depth", "path_digit_ratio", "path_special_count", "path_dot_count", "path_double_slash",
    "path_longest_token", "path_entropy", "path_ext_page", "path_ext_download",
    "bait_word_count", "brand_outside_domain", "random_token", "free_host_platform", "is_homepage",
]


def entropy(s):
    """Shannon entropy of a string in bits per character (0 for an empty string)."""
    if not s:
        return 0.0
    n = len(s)
    return -sum(c / n * math.log2(c / n) for c in Counter(s).values())


def extract(host, path, reg_domain):
    """host: lowercase, no www.; path: may be '' ; reg_domain: registered domain (or the IP)."""
    is_ip = bool(IP_RE.match(host))
    labels = host.split(".")
    reg_labels = reg_domain.split(".")
    tld = labels[-1] if not is_ip else ""
    name = reg_labels[0] if not is_ip else ""
    lower = (host + path).lower()
    outside = host[: max(0, len(host) - len(reg_domain))] + path.lower()
    tokens = [t for t in TOKEN_SPLIT.split(path) if t]
    f = {
        "host_length": len(host),
        "host_label_count": len(labels),
        "subdomain_depth": 0 if is_ip else max(0, len(labels) - len(reg_labels)),
        "host_digit_ratio": sum(ch.isdigit() for ch in host) / len(host),
        "host_hyphen_count": host.count("-"),
        "host_entropy": entropy(host),
        "host_is_ip": int(is_ip),
        "host_has_punycode": int("xn--" in host),
        "host_non_ascii": int(any(ord(ch) > 127 for ch in host)),
        "longest_host_label": max(len(l) for l in labels),
        "domain_name_length": len(name),
        "tld_com": int(tld == "com"),
        "tld_generic_trusted": int(tld in TLD_GENERIC_TRUSTED),
        "tld_country": int(len(tld) == 2 and tld not in TLD_CHEAP),
        "tld_cheap": int(tld in TLD_CHEAP),
        "tld_other": 0,
        "path_length": len(path),
        "path_depth": path.count("/"),
        "path_digit_ratio": (sum(ch.isdigit() for ch in path) / len(path)) if path else 0.0,
        "path_special_count": sum(path.count(ch) for ch in "%~_=@!$&;,+"),
        "path_dot_count": path.count("."),
        "path_double_slash": int("//" in path),
        "path_longest_token": max((len(t) for t in tokens), default=0),
        "path_entropy": entropy(path),
        "path_ext_page": int(path.lower().endswith(PAGE_EXT)),
        "path_ext_download": int(path.lower().endswith(DOWNLOAD_EXT)),
        "bait_word_count": sum(lower.count(w) for w in BAIT_WORDS),
        "brand_outside_domain": int(any(b in outside for b in BRANDS) and not any(b in name for b in BRANDS)),
        "random_token": int(bool(RANDOM_TOKEN.search(lower))),
        "free_host_platform": int(reg_domain in FREE_HOST_PLATFORMS or any(host.endswith("." + p) or host == p for p in FREE_HOST_PLATFORMS)),
        "is_homepage": int(path == ""),
    }
    if not is_ip and not (f["tld_com"] or f["tld_generic_trusted"] or f["tld_country"] or f["tld_cheap"]):
        f["tld_other"] = 1
    return [float(f[k]) for k in FEATURE_NAMES]
