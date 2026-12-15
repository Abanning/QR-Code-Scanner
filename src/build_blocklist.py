"""Build the app's offline blocklist from the PhishTank and OpenPhish snapshots.

Each feed link is reduced to a key: host + path as the model sees it (src/urlnorm.py), plus "?" and
the raw query string when the reported link had one. The query must stay in the key: dropping it
would turn one reported redirect such as google.com/url?q=... into a block on every google.com/url
link. Keys are stored only as the first 16 hex characters of their SHA-256 hash, so the app carries
no readable list of live phishing links. The app (app/src/core/blocklist.ts) checks a scanned link's
key with its query, and its key without the query (which matches reports that had no query).
Query-free keys that also appear with a harmless label in our data, and bare hosts of shared
platforms (where one reported page must not block every user), are left out.

Writes app/src/model/blocklist.json and reports/blocklist_summary.json.
"""
import hashlib, json, os, sys
from datetime import date
import pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from load_sources import load_phishtank, load_openphish, ROOT
from urlnorm import split_url, query_of
from features import FREE_HOST_PLATFORMS

HASH_CHARS = 16
OUT = os.path.join(ROOT, "app", "src", "model", "blocklist.json")


def norm_hash(norm: str) -> str:
    """First HASH_CHARS hex characters of the SHA-256 of a blocklist key."""
    return hashlib.sha256(norm.encode("utf-8")).hexdigest()[:HASH_CHARS]


def main():
    """Build blocklist.json from the feed snapshots and record what was kept and dropped."""
    feeds = pd.concat([load_phishtank(), load_openphish()], ignore_index=True)
    log = {"feed_rows": len(feeds), "by_source": feeds.source.value_counts().to_dict(),
           "snapshots": sorted(feeds.snapshot.dropna().unique().tolist())}
    hp = feeds.url.map(split_url)
    feeds = feeds[hp.notna()].copy(); hp = hp[hp.notna()]
    feeds["host"], feeds["path"] = hp.map(lambda t: t[0]), hp.map(lambda t: t[1])
    feeds["norm"] = feeds.host + feeds.path
    feeds["query"] = feeds.url.map(query_of)
    feeds["key"] = feeds.norm + feeds["query"].map(lambda q: "?" + q if q else "")
    log["unparseable_dropped"] = log["feed_rows"] - len(feeds)
    log["keys_with_query"] = int(feeds["query"].ne("").sum())

    combined = pd.read_parquet(os.path.join(ROOT, "data", "processed", "combined.parquet"), columns=["norm", "is_malicious"])
    harmless = set(combined.loc[combined.is_malicious.eq(0), "norm"])
    conflict = feeds["query"].eq("") & feeds.norm.isin(harmless)
    log["dropped_also_labeled_harmless"] = int(conflict.sum())
    feeds = feeds[~conflict]

    # A bare platform host such as "weebly.com" or "google.com" must never be blocked as a whole;
    # a dedicated subdomain such as "secure-login.weebly.com" is a separate host and stays.
    big_platforms = {"google.com", "microsoft.com", "apple.com", "amazon.com", "dropbox.com", "github.com"}
    shared_bare = feeds.path.eq("") & feeds["query"].eq("") & (feeds.host.isin(FREE_HOST_PLATFORMS) | feeds.host.isin(big_platforms))
    log["dropped_bare_shared_platform_hosts"] = int(shared_bare.sum())
    feeds = feeds[~shared_bare]

    keys = sorted(set(feeds.key))
    hashes = sorted({norm_hash(k) for k in keys})
    log.update({"unique_keys": len(keys), "unique_hashes": len(hashes), "hash_collisions_within_list": len(keys) - len(hashes),
                "query_free_homepage_keys": int(sum(1 for k in keys if "/" not in k and "?" not in k))})
    doc = {"format": "sha256(host + path [+ '?' + query]) first %d hex chars, concatenated, sorted" % HASH_CHARS,
           "hash_chars": HASH_CHARS, "created": date.today().isoformat(),
           "sources": log["snapshots"], "count": len(hashes), "hashes": "".join(hashes)}
    with open(OUT, "w") as f:
        json.dump(doc, f, separators=(",", ":"))
    log["app_file_kb"] = round(os.path.getsize(OUT) / 1024)
    json.dump(log, open(os.path.join(ROOT, "reports", "blocklist_summary.json"), "w"), indent=2)
    print(json.dumps(log, indent=2))


if __name__ == "__main__":
    main()
