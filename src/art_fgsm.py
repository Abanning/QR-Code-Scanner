"""FGSM (ART) against the frozen QR Shield MLP, rebuilt from app/src/model/model.json.

Added December 13, 2026, after the main one-time test evaluation and after the
first report draft. It attacks the frozen, exported model unchanged; nothing was retrained or re-tuned.

Usage (from the project root):
    python src/art_fgsm.py app/src/model/model.json app/src/model/golden.json \
        data/processed/features.parquet reports/art_fgsm.csv
Requires tensorflow and adversarial-robustness-toolbox (pinned in requirements.txt).
Victim: the exact exported model the app runs (weights, log1p list, scaler, threshold).
Inputs: test_later phishing links that the frozen model catches at threshold 0.586.
Attack: ART FastGradientMethod, targeted toward the harmless class, in the standardized
feature space, (a) on all 31 features and (b) only on the 10 path features (mask), at several eps.
"""
import sys, json, numpy as np, pandas as pd, tensorflow as tf
from art.estimators.classification import TensorFlowV2Classifier
from art.attacks.evasion import FastGradientMethod

mj, gj, fp, out = sys.argv[1:5]
M = json.load(open(mj)); F = M['features']; LOG = set(M['log1p'])
mean, scale, th = np.array(M['mean']), np.array(M['scale']), M['threshold']

def standardize(X):
    X = X.astype('float64').copy()
    for j, n in enumerate(F):
        if n in LOG: X[:, j] = np.log1p(X[:, j])
    return ((X - mean) / scale).astype('float32')

# Rebuild the network; output two softmax-equivalent columns [harmless, phishing] for ART.
inp = tf.keras.Input((len(F),)); h = inp
for L in M['layers']:
    d = tf.keras.layers.Dense(len(L['bias']), activation=L['activation'])
    h = d(h); d.set_weights([np.array(L['weights'], 'float32'), np.array(L['bias'], 'float32')])
two = tf.keras.layers.Concatenate()([1 - h, h])
model = tf.keras.Model(inp, two)

# Parity with the app's golden cases
G = json.load(open(gj))['cases']
gx = standardize(np.array([c['features'] for c in G])); gs = np.array([c['score'] for c in G])
diff = np.abs(model.predict(gx, verbose=0)[:, 1] - gs).max()
print(f'parity: max |score difference| on {len(G)} golden cases = {diff:.2e}')

loss = lambda y, p: tf.keras.losses.categorical_crossentropy(y, tf.clip_by_value(p, 1e-7, 1 - 1e-7))
clf = TensorFlowV2Classifier(model=model, nb_classes=2, input_shape=(len(F),), loss_object=loss,
                             clip_values=None)
df = pd.read_parquet(fp)
t = df[(df.split == 'test_later') & (df.is_malicious == 1)]
X = standardize(t[F].to_numpy())
p0 = model.predict(X, batch_size=4096, verbose=0)[:, 1]
X = X[p0 > th]; print(f'caught phishing links attacked: {len(X)} of {len(t)}')
target = np.tile([[1.0, 0.0]], (len(X), 1)).astype('float32')
path_mask = np.array([1.0 if (n.startswith('path_') or n == 'is_homepage') else 0.0 for n in F], 'float32')
rows = []
for space, mask in [('all 31 features', None), ('path features only', path_mask)]:
    for eps in [0.05, 0.1, 0.25, 0.5, 1.0]:
        atk = FastGradientMethod(clf, norm=np.inf, eps=eps, targeted=True, batch_size=4096)
        Xa = atk.generate(X, y=target, mask=None if mask is None else np.tile(mask, (len(X), 1)))
        p = model.predict(Xa, batch_size=4096, verbose=0)[:, 1]
        # raw-unit change of one example feature to show how far the perturbation is from a real link
        rows.append({'features_attacked': space, 'eps_std_units': eps, 'inputs': len(X),
                     'evaded': int((p <= th).sum()), 'evasion_rate': round(float((p <= th).mean()), 4),
                     'median_score_after': round(float(np.median(p)), 4)})
        print(rows[-1])
pd.DataFrame(rows).to_csv(out, index=False)
