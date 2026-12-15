"""Open the test splits once with the frozen model and threshold. Refuses to run twice."""
import json, os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from train import prep
from load_sources import ROOT
OUT = os.path.join(ROOT, "reports", "test"); os.makedirs(OUT, exist_ok=True)
GUARD = os.path.join(OUT, "TEST_OPENED.txt")
if os.path.exists(GUARD): sys.exit("Test splits were already opened; see reports/test/.")
import tensorflow as tf
frozen = json.load(open(os.path.join(ROOT, "models", "frozen.json")))["winner"]
sc = json.load(open(os.path.join(ROOT, "models", "scaler.json")))
model = tf.keras.models.load_model(os.path.join(ROOT, "models", "mlp.keras"))
thr = frozen["threshold"]
f = pd.read_parquet(os.path.join(ROOT, "data", "processed", "features.parquet"))
X, _, _ = prep(f, np.array(sc["mean"]), np.array(sc["scale"]))
f["score"] = model.predict(X, batch_size=8192, verbose=0).ravel(); f["flag"] = f.score > thr
open(GUARD, "w").write("test splits opened once with models/mlp.keras and threshold %.6f\n" % thr)

def m(g):
    """Confusion counts, recall, false-alarm rate, and precision for one group of scored rows."""
    tp = int((g.flag & g.is_malicious.eq(1)).sum()); fn = int((~g.flag & g.is_malicious.eq(1)).sum())
    fp = int((g.flag & g.is_malicious.eq(0)).sum()); tn = int((~g.flag & g.is_malicious.eq(0)).sum())
    return {"rows": len(g), "malicious": tp + fn, "harmless": fp + tn, "true_positives": tp, "false_negatives": fn,
            "false_positives": fp, "true_negatives": tn,
            "recall": round(tp / (tp + fn), 4) if tp + fn else None,
            "false_alarm_rate": round(fp / (fp + tn), 4) if fp + tn else None,
            "precision": round(tp / (tp + fp), 4) if tp + fp else None}
res = {}
for name in ["validation", "test_later", "test_feeds", "test_hand"]:
    g = f[f.split.eq(name)]; res[name] = m(g)
    if name.startswith("test_") and name != "test_hand":
        res[name + "_unseen_domains"] = m(g[g.domain_seen_in_train.eq(False)])
for (sp, src), g in f[f.split.isin(["validation", "test_later", "test_feeds"])].groupby(["split", "source"]):
    res[f"{sp}_by_source:{src}"] = m(g)
json.dump(res, open(os.path.join(OUT, "test_results.json"), "w"), indent=2)
print(pd.DataFrame(res).T[["rows", "recall", "false_alarm_rate", "precision"]].to_string())
