"""Export the frozen MLP, scaler, and threshold to JSON for the phone, plus golden parity cases.
golden.json holds only harmless links and made-up links on reserved domains (.example, 192.0.2.x)."""
import json, os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from load_sources import ROOT
from urlnorm import split_url, registered_domain
from features import extract, FEATURE_NAMES
from train import prep
import tensorflow as tf
MOD = os.path.join(ROOT, "models"); APPM = os.path.join(ROOT, "app", "src", "model"); os.makedirs(APPM, exist_ok=True)
sc = json.load(open(os.path.join(MOD, "scaler.json"))); frozen = json.load(open(os.path.join(MOD, "frozen.json")))["winner"]
model = tf.keras.models.load_model(os.path.join(MOD, "mlp.keras"))
layers = []
for l in model.layers:
    if isinstance(l, tf.keras.layers.Dense):
        W, b = l.get_weights()
        layers.append({"weights": np.round(W, 7).tolist(), "bias": np.round(b, 7).tolist(), "activation": l.get_config()["activation"]})
out = {"version": "mlp-" + frozen["model"], "features": FEATURE_NAMES, "log1p": sc["log1p"], "mean": sc["mean"],
       "scale": sc["scale"], "layers": layers, "threshold": frozen["threshold"],
       "selection": "validation recall at <=5% false-alarm rate", "validation_recall": frozen["val_recall_at_5pct_fa"]}
json.dump(out, open(os.path.join(APPM, "model.json"), "w"), separators=(",", ":"))

def score_np(X):  # forward pass with the exported (rounded) weights, as the phone will compute it
    h = X
    for L in layers:
        h = h @ np.array(L["weights"]) + np.array(L["bias"])
        h = np.maximum(h, 0) if L["activation"] == "relu" else 1 / (1 + np.exp(-h))
    return h.ravel()

f = pd.read_parquet(os.path.join(ROOT, "data", "processed", "combined.parquet"))
harmless = f[(f.split == "validation") & (f.is_malicious == 0)].sample(300, random_state=576).url.tolist()
hand = f[f.split == "test_hand"].url.tolist()
made_up = ["http://paypal-secure-login.example/verify/account", "https://login.microsoftonline.account-verify.example/signin",
           "http://192.0.2.15/admin/login.php", "https://xn--pple-43d.example/id", "https://free-gift-claim.top.example/prize",
           "https://a8f3k2m9q7z1x4c6v0b5.example/update/billing", "https://docs.example/manual.pdf", "https://shop.example/menu",
           "bit.ly.example/3xYz", "https://www.example.com/", "example.org", "https://sub.domain.example.co.uk/path/to/page.html",
           "https://wallet-recover.example/download/app.apk", "https://coffee.example/order?table=12&utm_source=qr"]
cases = []
for u in harmless + hand + made_up:
    hp = split_url(u)
    if hp is None: continue
    host, path = hp; rd = registered_domain(host); x = extract(host, path, rd)
    cases.append({"url": u, "host": host, "path": path, "reg_domain": rd, "features": x})
X, _, _ = prep(pd.DataFrame([c["features"] for c in cases], columns=FEATURE_NAMES), np.array(sc["mean"]), np.array(sc["scale"]))
keras_s = model.predict(X, verbose=0).ravel(); json_s = score_np(X.astype(np.float64))
print("max |keras - exported| score difference:", float(np.abs(keras_s - json_s).max()))
for c, s in zip(cases, json_s): c["score"] = float(s)
json.dump({"threshold": out["threshold"], "cases": cases}, open(os.path.join(APPM, "golden.json"), "w"), indent=1)
print(len(cases), "golden cases;", os.path.getsize(os.path.join(APPM, "model.json")) // 1024, "KB model.json")
for c in cases[-len(made_up):]: print(f'{c["score"]:.3f}', "FLAG" if c["score"] > out["threshold"] else "ok  ", c["url"])
hs = [c for c in cases if c["url"] in hand]; print("hand links flagged:", [c["url"] for c in hs if c["score"] > out["threshold"]])
