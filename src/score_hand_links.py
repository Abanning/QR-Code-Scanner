"""Score a new batch of hand-collected benign links with the frozen model, without touching the
dataset build or the test splits. Reads data/raw/self_gathered/links_round2.txt (one link per line,
optionally followed by ",category") and writes reports/test/hand_round2.csv plus a summary."""
import json, os, re, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from load_sources import ROOT, RAW
from urlnorm import split_url, registered_domain
from features import extract, FEATURE_NAMES
from train import prep
import tensorflow as tf

SRC = os.path.join(RAW, "self_gathered", "links_round2.txt")
OUT = os.path.join(ROOT, "reports", "test")
os.makedirs(OUT, exist_ok=True)


def read_links(path):
    """Read one link per line with an optional trailing ',category'; lines starting with # are skipped."""
    rows = []
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        url, cat = line, "uncategorized"
        head, sep, tail = line.rpartition(",")
        if sep and re.fullmatch(r"\s*[A-Za-z][A-Za-z &_-]*", tail):   # trailing ",category"
            url, cat = head.strip(), tail.strip() or "uncategorized"
        rows.append({"url": url, "category": cat})
    return pd.DataFrame(rows)


def exact_ci(k, n, conf=0.95):
    """Clopper-Pearson (exact) confidence interval for k events in n trials; (None, None) without scipy."""
    try:
        from scipy.stats import beta
    except ImportError:
        return None, None
    a = (1 - conf) / 2
    lo = 0.0 if k == 0 else float(beta.ppf(a, k, n - k + 1))
    hi = 1.0 if k == n else float(beta.ppf(1 - a, k + 1, n - k))
    return lo, hi


def main():
    """Score the round-2 links with the frozen model; write hand_round2.csv and hand_round2_summary.json."""
    df = read_links(SRC)
    hp = df.url.map(split_url)
    bad = df[hp.isna()]
    if len(bad):
        print("could not parse, skipped:", bad.url.tolist())
    df = df[hp.notna()].copy()
    hp = hp[hp.notna()]
    df["host"] = hp.map(lambda t: t[0])
    df["path"] = hp.map(lambda t: t[1])
    df["norm"] = df.host + df.path
    df["reg_domain"] = df.host.map(registered_domain)

    combined = pd.read_parquet(os.path.join(ROOT, "data", "processed", "combined.parquet"))
    seen_norm = set(combined.loc[combined.split.isin(["train", "validation"]), "norm"])
    round1 = set(combined.loc[combined.split.eq("test_hand"), "norm"])
    train_domains = set(combined.loc[combined.split.eq("train"), "reg_domain"])

    n0 = len(df)
    df = df.drop_duplicates("norm")
    df["duplicate_of_round1"] = df.norm.isin(round1)
    df["link_seen_in_training"] = df.norm.isin(seen_norm)
    df["domain_seen_in_train"] = df.reg_domain.isin(train_domains)
    print(f"{n0} links read, {n0 - len(df)} duplicates within the file removed")

    frozen = json.load(open(os.path.join(ROOT, "models", "frozen.json")))["winner"]
    sc = json.load(open(os.path.join(ROOT, "models", "scaler.json")))
    model = tf.keras.models.load_model(os.path.join(ROOT, "models", "mlp.keras"))
    thr = frozen["threshold"]
    feats = pd.DataFrame([extract(h, p, r) for h, p, r in zip(df.host, df.path, df.reg_domain)], columns=FEATURE_NAMES)
    X, _, _ = prep(feats, np.array(sc["mean"]), np.array(sc["scale"]))
    df["score"] = model.predict(X, verbose=0).ravel()
    df["flagged"] = df.score > thr

    cols = ["url", "category", "host", "path", "reg_domain", "score", "flagged",
            "domain_seen_in_train", "link_seen_in_training", "duplicate_of_round1"]
    df[cols].sort_values("score", ascending=False).to_csv(os.path.join(OUT, "hand_round2.csv"), index=False)

    # Headline: new links only (not already in round 1, not present in training/validation)
    ev = df[~df.duplicate_of_round1 & ~df.link_seen_in_training]
    k, n = int(ev.flagged.sum()), len(ev)
    lo, hi = exact_ci(k, n)
    summary = {
        "threshold": thr, "links_evaluated": n, "false_alarms": k,
        "false_alarm_rate": round(k / n, 4) if n else None,
        "ci95": [round(lo, 4), round(hi, 4)] if lo is not None else None,
        "distinct_registered_domains": int(ev.reg_domain.nunique()),
        "max_links_per_domain": int(ev.reg_domain.value_counts().max()) if n else 0,
        "excluded_duplicate_of_round1": int(df.duplicate_of_round1.sum()),
        "excluded_seen_in_training": int((~df.duplicate_of_round1 & df.link_seen_in_training).sum()),
        "by_category": {c: {"links": len(g), "flagged": int(g.flagged.sum())} for c, g in ev.groupby("category")},
        "unseen_domains": {"links": int((~ev.domain_seen_in_train).sum()),
                           "flagged": int((ev.flagged & ~ev.domain_seen_in_train).sum())},
        "flagged_links": ev.loc[ev.flagged].sort_values("score", ascending=False)[["url", "category", "score"]]
                           .round(3).to_dict("records"),
    }
    json.dump(summary, open(os.path.join(OUT, "hand_round2_summary.json"), "w"), indent=2)
    print(json.dumps({k_: v for k_, v in summary.items() if k_ != "flagged_links"}, indent=2))
    print("\nflagged:")
    for r in summary["flagged_links"]:
        print(f'  {r["score"]:.3f}  [{r["category"]}]  {r["url"]}')


if __name__ == "__main__":
    main()
