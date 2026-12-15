"""Train the logistic-regression baseline and the Keras MLP (random search + EarlyStopping).
Selection metric (declared in config.json): validation recall at a false-alarm rate of at most 5%.
Writes models/frozen.json, models/mlp.keras, models/scaler.json and reports/training/*. Never reads a test split."""
import json, os, sys, random, time
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from features import FEATURE_NAMES
from load_sources import ROOT
CFG = json.load(open(os.path.join(ROOT, "config.json")))
SEED, MAX_FA = CFG["seed"], CFG["max_false_alarm_rate"]
LOG1P = ["host_length", "host_label_count", "host_hyphen_count", "longest_host_label", "domain_name_length",
         "path_length", "path_depth", "path_special_count", "path_dot_count", "path_longest_token", "bait_word_count"]
P, OUT, MOD = (os.path.join(ROOT, d) for d in ("data/processed", "reports/training", "models"))

def prep(df, mean=None, scale=None):
    """Model input: log1p on the count features, then standardize. Fits mean and scale if not given (training data only)."""
    X = df[FEATURE_NAMES].to_numpy(np.float64).copy()
    for j, n in enumerate(FEATURE_NAMES):
        if n in LOG1P: X[:, j] = np.log1p(X[:, j])
    if mean is None:
        mean, scale = X.mean(0), X.std(0); scale[scale == 0] = 1.0
    return ((X - mean) / scale).astype(np.float32), mean, scale

def recall_at_fa(y, s, max_fa=MAX_FA):
    """Recall at the threshold that flags at most max_fa of the harmless links. Returns (recall, threshold)."""
    thr = float(np.quantile(s[y == 0], 1 - max_fa))
    return float((s[y == 1] > thr).mean()), thr

def main():
    """Train the baseline, then run the MLP random search. Resumable; TRAIN_BUDGET_SECONDS limits one run."""
    f = pd.read_parquet(os.path.join(P, "features.parquet"))
    tr, va = f[f.split.eq("train")], f[f.split.eq("validation")]
    Xtr, mean, scale = prep(tr); Xva, _, _ = prep(va, mean, scale)
    ytr, yva = tr.is_malicious.to_numpy(), va.is_malicious.to_numpy()
    json.dump({"features": FEATURE_NAMES, "log1p": LOG1P, "mean": mean.tolist(), "scale": scale.tolist()}, open(os.path.join(MOD, "scaler.json"), "w"))
    state_p = os.path.join(OUT, "search_state.json")
    state = json.load(open(state_p)) if os.path.exists(state_p) else {"rows": [], "hist": {}, "best": None}
    rows, hist = state["rows"], state["hist"]
    budget_end = time.time() + float(os.environ.get("TRAIN_BUDGET_SECONDS", "1e9"))
    if not rows:
      from sklearn.linear_model import LogisticRegression
      lr = LogisticRegression(max_iter=2000).fit(Xtr, ytr)
      r, thr = recall_at_fa(yva, lr.predict_proba(Xva)[:, 1])
      rows.append({"model": "logistic_regression", "val_recall_at_5pct_fa": round(r, 4), "threshold": thr})
      print("logistic regression:", rows[-1], flush=True)
      json.dump({"coef": lr.coef_[0].tolist(), "intercept": float(lr.intercept_[0]), "threshold": thr}, open(os.path.join(MOD, "logreg.json"), "w"))

    import tensorflow as tf
    menu = {"units": [32, 64, 128], "layers": [1, 2], "dropout": [0.0, 0.2, 0.4], "lr": [1e-3, 3e-3], "batch": [256, 1024]}
    random.seed(SEED); trials = []
    while len(trials) < 10:
        t = {k: random.choice(v) for k, v in menu.items()}
        if t not in trials: trials.append(t)
    done = {r["model"] for r in rows}
    for i, t in enumerate(trials, 1):
        if f"mlp_trial_{i}" in done: continue
        if time.time() > budget_end:
            print("time budget reached; run again to continue", flush=True); break
        tf.keras.utils.set_random_seed(SEED)
        m = tf.keras.Sequential([tf.keras.Input((len(FEATURE_NAMES),))])
        for _ in range(t["layers"]):
            m.add(tf.keras.layers.Dense(t["units"], activation="relu"))
            if t["dropout"]: m.add(tf.keras.layers.Dropout(t["dropout"]))
        m.add(tf.keras.layers.Dense(1, activation="sigmoid"))
        m.compile(optimizer=tf.keras.optimizers.Adam(t["lr"]), loss="binary_crossentropy")
        es = tf.keras.callbacks.EarlyStopping(monitor="val_loss", patience=3, restore_best_weights=True)
        t0 = time.time()
        h = m.fit(Xtr, ytr, validation_data=(Xva, yva), epochs=30, batch_size=t["batch"], callbacks=[es], verbose=0)
        s = m.predict(Xva, batch_size=8192, verbose=0).ravel()
        r, thr = recall_at_fa(yva, s)
        row = {"model": f"mlp_trial_{i}", **t, "epochs_run": len(h.history["loss"]),
               "best_epoch": int(np.argmin(h.history["val_loss"]) + 1), "val_recall_at_5pct_fa": round(r, 4),
               "threshold": thr, "seconds": round(time.time() - t0)}
        rows.append(row); hist[row["model"]] = {k: [float(x) for x in v] for k, v in h.history.items()}
        print(row, flush=True)
        if state["best"] is None or r > state["best"]["val_recall_at_5pct_fa"]:  # first trial wins ties
            state["best"] = row; m.save(os.path.join(MOD, "mlp.keras"))
        json.dump(state, open(state_p, "w"))
    pd.DataFrame(rows).to_csv(os.path.join(OUT, "search_table.csv"), index=False)
    if sum(r["model"].startswith("mlp_trial") for r in rows) == len(trials):
        json.dump(hist, open(os.path.join(OUT, "search_histories.json"), "w"))
        json.dump({"winner": state["best"], "selection": CFG["selection_metric"]}, open(os.path.join(MOD, "frozen.json"), "w"), indent=2)
        print("\nSEARCH COMPLETE. WINNER:", state["best"])

if __name__ == "__main__":
    main()
