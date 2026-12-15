"""Inspection before any training: format artifacts per class, ordering effects, overlaps.
Writes aggregate tables only (no raw malicious URLs) to reports/inspection/."""
import os, re, sys
import numpy as np, pandas as pd, tldextract
from urllib.parse import urlsplit
sys.path.insert(0, os.path.dirname(__file__))
from load_sources import load_all, ROOT

OUT = os.path.join(ROOT, "reports", "inspection")
EXTRACT = tldextract.TLDExtract(suffix_list_urls=())  # bundled public-suffix snapshot, no network
IP_RE = re.compile(r"^\d{1,3}(\.\d{1,3}){3}$")

def parts(u):
    """Split a raw link into (scheme, host, path, query) without normalizing it; unparseable links give empty parts."""
    s = u.strip()
    scheme = s.split("://", 1)[0].lower() if "://" in s[:12] else ""
    try:
        sp = urlsplit(s if scheme else "http://" + s)
        host, path, query = (sp.hostname or ""), sp.path, sp.query
    except ValueError:
        host, path, query = "", "", ""
    return scheme, host, path, query

def describe(df):
    """Per-link format flags (scheme, www., homepage, trailing slash, query, IP host), length, and path depth."""
    p = df["url"].map(parts)
    d = pd.DataFrame(p.tolist(), columns=["scheme", "host", "path", "query"], index=df.index)
    return pd.DataFrame({
        "scheme_https": d.scheme.eq("https"), "scheme_http": d.scheme.eq("http"), "scheme_none": d.scheme.eq(""),
        "starts_www": d.host.str.startswith("www."),
        "homepage_only": d.path.isin(["", "/"]) & d["query"].eq(""),
        "trailing_slash": df["url"].str.strip().str.endswith("/"),
        "has_query": d["query"].ne(""), "ip_host": d.host.str.match(IP_RE),
        "length": df["url"].str.len(), "path_depth": d.path.str.count("/"),
    })

def norm(u):
    """Light normalization (lowercase; no scheme, www., or trailing slash), used only to find overlaps."""
    s = u.strip().lower()
    s = re.sub(r"^[a-z]+://", "", s)
    s = re.sub(r"^www\.", "", s)
    return s.rstrip("/")

def main():
    """Write the inspection tables to reports/inspection/ and print a summary of each."""
    df = load_all()
    desc = describe(df)
    g = pd.concat([df[["source", "is_malicious"]], desc], axis=1)
    agg = g.groupby(["source", "is_malicious"]).agg(
        rows=("length", "size"),
        **{c: (c, "mean") for c in ["scheme_https", "scheme_http", "scheme_none", "starts_www",
                                    "homepage_only", "trailing_slash", "has_query", "ip_host"]},
        median_length=("length", "median"), median_path_depth=("path_depth", "median")).round(3)
    df["norm"] = df["url"].map(norm)
    agg["unique_after_normalizing"] = df.groupby(["source", "is_malicious"])["norm"].nunique()
    agg.to_csv(os.path.join(OUT, "format_by_source_and_class.csv"))
    print("== Format by source and class\n", agg.to_string())

    # Kaggle ordering: share of each artifact by position decile within class
    k = g[df.source.eq("kaggle_urls")].copy()
    k["pos_in_class"] = k.groupby("is_malicious").cumcount()
    k["decile"] = k.groupby("is_malicious")["pos_in_class"].transform(lambda s: pd.qcut(s, 10, labels=False))
    order = k.groupby(["is_malicious", "decile"])[["scheme_https", "scheme_none", "starts_www", "homepage_only"]].mean().round(3)
    order.to_csv(os.path.join(OUT, "kaggle_order_deciles.csv"))
    print("\n== Kaggle list: artifact share by position decile within class\n", order.to_string())

    # Overlaps and label conflicts across sources (normalized URL)
    lab = df.groupby("norm")["is_malicious"].nunique()
    conflicts = df[df.norm.isin(lab[lab > 1].index)]
    print("\n== URLs whose normalized form carries both labels:", conflicts.norm.nunique(),
          "| by source:", conflicts.groupby(["source", "is_malicious"]).size().to_dict())
    sets = {s: set(df.loc[df.source.eq(s), "norm"]) for s in df.source.unique()}
    rows = [(a, b, len(sets[a] & sets[b])) for a in sets for b in sets if a < b]
    ov = pd.DataFrame(rows, columns=["source_a", "source_b", "shared_normalized_urls"])
    ov.to_csv(os.path.join(OUT, "overlap_between_sources.csv"), index=False)
    print("\n== Shared normalized URLs between sources\n", ov.to_string(index=False))

    # Registered domains: how concentrated is each class?
    df["reg_domain"] = df["url"].map(lambda u: EXTRACT(parts(u)[1]).top_domain_under_public_suffix if parts(u)[1] else "")
    dom = df.groupby(["source", "is_malicious"]).agg(rows=("url", "size"), unique_domains=("reg_domain", "nunique"))
    dom["urls_per_domain"] = (dom.rows / dom.unique_domains).round(2)
    dom.to_csv(os.path.join(OUT, "domains_by_source_and_class.csv"))
    print("\n== Registered-domain concentration\n", dom.to_string())
    ben = set(df.loc[df.is_malicious.eq(0), "reg_domain"]); mal = set(df.loc[df.is_malicious.eq(1), "reg_domain"])
    print("Registered domains appearing in both classes:", len((ben & mal) - {""}))

    pt = df[df.source.eq("phishtank")]
    print("\n== PhishTank submission_time range:", pt.first_seen.min(), "to", pt.first_seen.max())

if __name__ == "__main__":
    main()
