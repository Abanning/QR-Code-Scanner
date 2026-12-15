"""Build the combined, cleaned dataset with its splits. Writes data/processed/ and a removal log."""
import json, os, sys
import numpy as np, pandas as pd
from sklearn.model_selection import GroupShuffleSplit
sys.path.insert(0, os.path.dirname(__file__))
from load_sources import load_all, ROOT, RAW
from urlnorm import split_url, registered_domain

CFG = json.load(open(os.path.join(ROOT, "config.json")))
RNG = np.random.default_rng(CFG["seed"])
OUT = os.path.join(ROOT, "data", "processed"); os.makedirs(OUT, exist_ok=True)
log = []

def record(step, df):
    """Log the rows per source and class after a cleaning step (saved to removal_log.csv)."""
    c = df.groupby(["source", "is_malicious"]).size()
    for (s, y), n in c.items():
        log.append({"step": step, "source": s, "is_malicious": y, "rows": int(n)})
    print(f"{step:<40} {len(df):>9,}")

def load_hand():
    """The round-1 hand-collected links (data/raw/self_gathered/links.txt), all labeled harmless."""
    p = os.path.join(RAW, "self_gathered", "links.txt")
    rows = []
    for line in open(p, encoding="utf-8"):
        line = line.strip()
        if not line: continue
        url, _, cat = line.partition(",")
        rows.append({"url": url.strip(), "category": cat.strip() or "uncategorized"})
    d = pd.DataFrame(rows)
    d["source"], d["is_malicious"], d["first_seen"], d["row_order"] = "self_gathered", 0, "2026-12-10", range(len(d))
    return d

def main():
    """Clean, deduplicate, split, cap, and balance the data; write combined.parquet, removal_log.csv, and split_counts.csv."""
    df = load_all()
    df = pd.concat([df, load_hand()], ignore_index=True)
    record("1 loaded", df)

    df = df[~df.url.str.strip().str.endswith("...") & (df.url.str.len() <= 2000)]
    hp = df.url.map(split_url)
    df = df[hp.notna()].copy(); hp = hp[hp.notna()]
    df["host"] = hp.map(lambda t: t[0]); df["path"] = hp.map(lambda t: t[1])
    df["norm"] = df.host + df.path
    record("2 dropped unparseable or cut off", df)

    # Split assignment (test sets keep their natural composition)
    df["split"] = "pool"
    df.loc[df.source.eq("phreshphish") & df.phresh_split.eq("test"), "split"] = "test_later"
    feed = df.source.isin(["phishtank", "openphish"])
    df.loc[feed & (pd.to_datetime(df.first_seen, utc=True, errors="coerce", format="ISO8601") >= pd.Timestamp(CFG["feeds_cutoff"], tz="UTC")), "split"] = "test_feeds"
    df.loc[df.source.eq("self_gathered"), "split"] = "test_hand"

    # Label conflicts across everything, then duplicates within each split
    lab = df.groupby("norm").is_malicious.nunique()
    df = df[~df.norm.isin(lab[lab > 1].index)]
    record("3 dropped links carrying both labels", df)
    df = df.drop_duplicates(["split", "norm"])
    record("4 dropped duplicates within a split", df)
    test_norms = set(df.loc[df.split.str.startswith("test"), "norm"])
    df = df[~(df.split.eq("pool") & df.norm.isin(test_norms))]
    record("5 dropped training links seen in a test", df)

    df["reg_domain"] = df.host.map(registered_domain)
    df["homepage"] = df.path.eq("")

    pool, tests = df[df.split.eq("pool")].copy(), df[~df.split.eq("pool")].copy()
    pool = pool.sample(frac=1, random_state=CFG["seed"])
    pool = pool.groupby(["reg_domain", "is_malicious"], group_keys=False).head(CFG["cap_per_registered_domain_per_class"])
    record("6 capped links per domain (pool)", pd.concat([pool, tests]))
    pool = pool.groupby("source", group_keys=False).head(CFG["cap_per_source"])
    record("7 capped links per source (pool)", pd.concat([pool, tests]))

    t = CFG["homepage_share_target_per_class"]; parts = []
    for y, g in pool.groupby("is_malicious"):
        home, deep = g[g.homepage], g[~g.homepage]
        if len(home) / len(g) > t:
            home = home.head(int(t / (1 - t) * len(deep)))
        else:
            deep = deep.head(int((1 - t) / t * len(home)))
        parts += [home, deep]
    pool = pd.concat(parts)
    record("8 balanced homepage share (pool)", pd.concat([pool, tests]))

    gss = GroupShuffleSplit(n_splits=1, test_size=CFG["validation_fraction_by_domain"], random_state=CFG["seed"])
    tr, va = next(gss.split(pool, groups=pool.reg_domain))
    pool.iloc[tr, pool.columns.get_loc("split")] = "train"
    pool.iloc[va, pool.columns.get_loc("split")] = "validation"
    out = pd.concat([pool, tests], ignore_index=True)
    record("9 final", out)

    trd, vad = set(out.loc[out.split.eq("train"), "reg_domain"]), set(out.loc[out.split.eq("validation"), "reg_domain"])
    assert not (trd & vad), "domain shared between train and validation"
    for name in ["test_later", "test_feeds", "test_hand"]:
        sub = out[out.split.eq(name)]
        out.loc[sub.index, "domain_seen_in_train"] = sub.reg_domain.isin(trd)

    cols = ["source", "split", "url", "norm", "host", "path", "reg_domain", "homepage", "is_malicious", "first_seen", "category", "domain_seen_in_train"]
    out[cols].to_parquet(os.path.join(OUT, "combined.parquet"), index=False)
    pd.DataFrame(log).to_csv(os.path.join(OUT, "removal_log.csv"), index=False)
    sc = out.groupby(["split", "source", "is_malicious"]).size().unstack(fill_value=0)
    sc.to_csv(os.path.join(OUT, "split_counts.csv"))
    print("\n", sc.to_string())
    print("\nhomepage share by split and class\n", out.groupby(["split", "is_malicious"]).homepage.mean().round(3).unstack().to_string())

if __name__ == "__main__":
    main()
