"""Download only the link columns of PhreshPhish (no HTML) into data/raw/phreshphish/.

Run on your Mac from the QR-Code-Scanner folder:
    python3 -m venv .venv-mac
    .venv-mac/bin/pip install huggingface_hub pyarrow pandas
    .venv-mac/bin/python scripts/fetch_phreshphish.py

Each Parquet file is read column by column over HTTP, so the large html column is never
downloaded. If Hugging Face says the dataset is gated, accept its terms on the dataset page,
run `.venv-mac/bin/huggingface-cli login`, and run this script again.
"""
import os
import sys

import pandas as pd
import pyarrow.parquet as pq
from huggingface_hub import HfFileSystem

REPO = "datasets/phreshphish/phreshphish"
WANTED = ["sha256", "url", "label", "target", "date", "lang"]  # everything except html
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "data", "raw", "phreshphish")
OUT_FILE = os.path.join(OUT_DIR, "phreshphish_urls.csv.gz")


def main():
    """Find every PhreshPhish Parquet file and save its link columns to phreshphish_urls.csv.gz."""
    fs = HfFileSystem()
    files = sorted(fs.glob(f"{REPO}/**/*.parquet"))
    if not files:
        sys.exit("No Parquet files found. Check the dataset page or log in (see the note at the top).")
    print(f"Found {len(files)} Parquet files")

    frames = []
    for i, path in enumerate(files, 1):
        with fs.open(path, "rb") as fh:
            pf = pq.ParquetFile(fh)
            cols = [c for c in WANTED if c in pf.schema_arrow.names]
            table = pf.read(columns=cols)
        df = table.to_pandas()
        df["hf_file"] = path.replace(REPO + "/", "")  # keeps the split name (train/test/benchmark)
        frames.append(df)
        print(f"[{i}/{len(files)}] {df['hf_file'].iloc[0] if len(df) else path}: {len(df):,} rows")

    out = pd.concat(frames, ignore_index=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    out.to_csv(OUT_FILE, index=False, compression="gzip")
    print(f"\nWrote {len(out):,} rows to {OUT_FILE}")
    print(out.groupby(["hf_file", "label"]).size().to_string())


if __name__ == "__main__":
    main()
