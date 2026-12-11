# QR Shield (CSS 576 final project)

Checks a QR code before it is opened: payload parser, deterministic rules, and a neural network
on the link's host and path, all running on the phone. Review of decisions and results:
https://claude.ai/artifact/LUbc54HRo3PKkYFrefpWkN

## Setup
Python (model pipeline), from this folder:

    python3 -m venv .venv-mac
    .venv-mac/bin/pip install -r requirements.txt

App: see app/README.md (`cd app && npm install && npx expo start`).

Check the datasets match the originals: `shasum -a 256 -c data_checksums.sha256` (every line OK).

## Pipeline (run from this folder, in order)
| Step | Command | Output |
|---|---|---|
| Inspect sources | `python src/inspect_sources.py` | reports/inspection/ |
| Build dataset | `python src/build_dataset.py` | data/processed/combined.parquet, removal_log.csv |
| Features | `python src/make_features.py` | data/processed/features.parquet |
| Checks before training | `python src/pretrain_checks.py` | reports/checks/ |
| Train | `python src/train.py` | models/, reports/training/ |
| Test (runs once) | `python src/evaluate.py` | reports/test/ |
| Export to the app | `python src/export_model.py` | app/src/model/ |

All settings are in config.json. data/raw/ holds the downloaded sources unchanged.
Caution: the PhishTank and OpenPhish files contain live phishing links; open them only as text.
