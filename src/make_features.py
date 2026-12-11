"""Compute features for every row of combined.parquet -> data/processed/features.parquet"""
import os, sys, time
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from features import extract, FEATURE_NAMES
from load_sources import ROOT
P = os.path.join(ROOT, "data", "processed")
t = time.time()
df = pd.read_parquet(os.path.join(P, "combined.parquet"))
X = np.array([extract(h, p, r) for h, p, r in zip(df.host, df.path, df.reg_domain)], dtype=np.float32)
feat = pd.DataFrame(X, columns=FEATURE_NAMES)
feat = pd.concat([df[["source", "split", "is_malicious", "reg_domain", "domain_seen_in_train"]].reset_index(drop=True), feat], axis=1)
feat.to_parquet(os.path.join(P, "features.parquet"), index=False)
print(feat.shape, f"{time.time()-t:.0f}s")
print(feat.groupby("is_malicious")[FEATURE_NAMES].mean().T.round(3).to_string())
