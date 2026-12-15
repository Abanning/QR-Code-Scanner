"""Checks before training: mutual information with the label, correlated pairs, and source prediction."""
import os, sys
import numpy as np, pandas as pd
from sklearn.feature_selection import mutual_info_classif
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.inspection import permutation_importance
sys.path.insert(0, os.path.dirname(__file__))
from features import FEATURE_NAMES
from load_sources import ROOT
P = os.path.join(ROOT, "data", "processed"); OUT = os.path.join(ROOT, "reports", "checks")
f = pd.read_parquet(os.path.join(P, "features.parquet"))
tr, va = f[f.split.eq("train")], f[f.split.eq("validation")]
s = tr.sample(60000, random_state=576)
mi_label = mutual_info_classif(s[FEATURE_NAMES], s.is_malicious, random_state=576)
mi_source = mutual_info_classif(s[FEATURE_NAMES], s.source.astype("category").cat.codes, random_state=576)
tab = pd.DataFrame({"variance": tr[FEATURE_NAMES].var(), "mi_label": mi_label, "mi_source": mi_source}, index=FEATURE_NAMES).round(4)
tab.sort_values("mi_label", ascending=False).to_csv(os.path.join(OUT, "feature_analysis.csv"))
print(tab.sort_values("mi_label", ascending=False).to_string())
c = tr[FEATURE_NAMES].corr().abs()
pairs = [(a, b, round(c.loc[a, b], 3)) for i, a in enumerate(FEATURE_NAMES) for b in FEATURE_NAMES[i+1:] if c.loc[a, b] > 0.8]
print("\ncorrelated pairs |r|>0.8:", pairs)

# Source prediction, separately within each class so it cannot just learn the label
rows = []
for y in (0, 1):
    a, b = tr[tr.is_malicious.eq(y)], va[va.is_malicious.eq(y)]
    keep = a.source.value_counts(); keep = keep[keep > 500].index
    a, b = a[a.source.isin(keep)], b[b.source.isin(keep)]
    clf = HistGradientBoostingClassifier(random_state=576).fit(a[FEATURE_NAMES], a.source)
    acc = clf.score(b[FEATURE_NAMES], b.source); chance = b.source.value_counts(normalize=True).max()
    bs = b.sample(min(len(b), 8000), random_state=576)
    imp = permutation_importance(clf, bs[FEATURE_NAMES], bs.source, n_repeats=3, random_state=576)
    top = pd.Series(imp.importances_mean, index=FEATURE_NAMES).sort_values(ascending=False).head(5).round(3)
    rows.append({"class": y, "sources": list(keep), "accuracy": round(acc, 3), "majority_baseline": round(chance, 3), "top_features": top.to_dict()})
    print(f"\nsource prediction within class {y}: accuracy {acc:.3f} vs majority {chance:.3f}; top: {top.to_dict()}")
pd.DataFrame(rows).to_csv(os.path.join(OUT, "source_prediction.csv"), index=False)
