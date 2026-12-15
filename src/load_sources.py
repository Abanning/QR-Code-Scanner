"""Load every raw URL source into one common table (read-only on data/raw).

Common columns: source, url, is_malicious (1 = phishing/malicious, 0 = benign),
first_seen (timestamp when the source gives one, else empty), row_order (position in the raw file).
"""
import io, zipfile, glob, os
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")

def load_phiusiil():
    """PhiUSIIL (UCI). Its label 1 means legitimate, so the label is flipped."""
    z = glob.glob(os.path.join(RAW, "phiusiil", "*.zip"))[0]
    with zipfile.ZipFile(z) as zf:
        name = [n for n in zf.namelist() if n.endswith(".csv")][0]
        df = pd.read_csv(zf.open(name), usecols=["URL", "label"], encoding="utf-8-sig")
    # PhiUSIIL convention: label 1 = legitimate, 0 = phishing -> flip
    return pd.DataFrame({"source": "phiusiil", "url": df["URL"].astype(str),
                         "is_malicious": (df["label"] == 0).astype(int),
                         "first_seen": pd.NA, "row_order": range(len(df))})

def load_kaggle_urls():
    """Kaggle balanced URL list (balanced_urls.csv): label 'malicious' or benign."""
    df = pd.read_csv(os.path.join(RAW, "kaggle_urls", "balanced_urls.csv"))
    return pd.DataFrame({"source": "kaggle_urls", "url": df["url"].astype(str),
                         "is_malicious": (df["label"] == "malicious").astype(int),
                         "first_seen": pd.NA, "row_order": range(len(df))})

def load_phishtank():
    """Every PhishTank snapshot in data/raw/feeds/phishtank/. All rows are phishing; first_seen is the submission time."""
    frames = []
    for f in sorted(glob.glob(os.path.join(RAW, "feeds", "phishtank", "*.csv"))):
        df = pd.read_csv(f)
        frames.append(pd.DataFrame({"source": "phishtank", "url": df["url"].astype(str), "is_malicious": 1,
                                    "first_seen": df["submission_time"], "snapshot": os.path.basename(f)}))
    out = pd.concat(frames, ignore_index=True)
    out["row_order"] = range(len(out))
    return out

def load_openphish():
    """Every OpenPhish snapshot (one link per line). All links are phishing; first_seen is the snapshot date."""
    frames = []
    for f in sorted(glob.glob(os.path.join(RAW, "feeds", "openphish", "*.txt"))):
        urls = [l.strip() for l in open(f, encoding="utf-8", errors="replace") if l.strip()]
        date = os.path.basename(f).replace("openphish_", "").replace(".txt", "")
        frames.append(pd.DataFrame({"source": "openphish", "url": urls, "is_malicious": 1,
                                    "first_seen": date, "snapshot": os.path.basename(f)}))
    out = pd.concat(frames, ignore_index=True)
    out["row_order"] = range(len(out))
    return out

def _zip_csv(folder):
    """Read the first CSV inside the ZIP file in data/raw/<folder>/."""
    z = glob.glob(os.path.join(RAW, folder, "*.zip"))[0]
    with zipfile.ZipFile(z) as zf:
        name = [n for n in zf.namelist() if n.endswith(".csv")][0]
        return pd.read_csv(zf.open(name))

def load_legitphish():
    """LegitPhish. Its ClassLabel 1 means legitimate, so the label is flipped; unlabeled rows are dropped."""
    df = _zip_csv("legitphish").dropna(subset=["ClassLabel"])
    # LegitPhish convention: ClassLabel 1 = legitimate, 0 = phishing -> flip
    return pd.DataFrame({"source": "legitphish", "url": df["URL"].astype(str),
                         "is_malicious": (df["ClassLabel"] == 0).astype(int),
                         "first_seen": pd.NA, "row_order": range(len(df))})

def load_urlphish():
    """URL-Phish (label 1 = phishing)."""
    df = _zip_csv("urlphish")
    # URL-Phish convention: label 0 = benign, 1 = phishing
    return pd.DataFrame({"source": "urlphish", "url": df["url"].astype(str),
                         "is_malicious": (df["label"] == 1).astype(int),
                         "first_seen": pd.NA, "row_order": range(len(df))})

def load_phreshphish():
    """PhreshPhish link columns (from scripts/fetch_phreshphish.py), keeping the dataset's own split name."""
    df = pd.read_csv(os.path.join(RAW, "phreshphish", "phreshphish_urls.csv.gz"))
    return pd.DataFrame({"source": "phreshphish", "url": df["url"].astype(str),
                         "is_malicious": (df["label"] == "phish").astype(int),
                         "first_seen": df["date"],
                         "phresh_split": df["hf_file"].str.extract(r"data/(\w+?)-")[0],
                         "row_order": range(len(df))})

def load_all():
    """All seven sources in one table with the common columns."""
    return pd.concat([load_phiusiil(), load_kaggle_urls(), load_legitphish(), load_urlphish(),
                      load_phreshphish(), load_phishtank(), load_openphish()], ignore_index=True)
