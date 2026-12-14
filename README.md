# QR Shield (CSS 576 final project)

QR Shield is a phone app that checks a QR code before anything opens. Each code goes through a payload
parser, a hashed blocklist of reported phishing links, fixed rules (including a Destination Hidden rule
for link shorteners and QR generators), and a small neural network that scores the link's host and path.
All of these run on the phone. Two optional checks reach the network only when the user asks:
Reveal destination (a headers-only request) and Safe preview (a locked-down page load that watches
redirects, downloads, app launches, and password forms).

Authors: Alex Banning and Aakanksh Yadav. The full write-up is **[REPORT.pdf](REPORT.pdf)** (data, features, model,
app, real-phone results, failure modes, adversarial testing, limitations, and ethics).

---

## Run it yourself (about 10 minutes)

Anyone can run the app on their own phone from this repository.

**You need:**
- a computer (macOS, Windows, or Linux) with [Node.js](https://nodejs.org) 20 or later (the LTS version is fine) and git;
- optional: [Python](https://www.python.org/downloads/) 3.10 or later, only for the Python scripts and the Safe preview test pages;
- a phone with **Expo Go** ([App Store](https://apps.apple.com/app/expo-go/id982107779), [Google Play](https://play.google.com/store/apps/details?id=host.exp.exponent));
- a free **Expo account** ([sign up](https://expo.dev/signup)). The phone and the computer must be signed in to the
  *same* account. **Graders:** you can use the Expo account given in our submission.

### 1. On the phone
Install Expo Go, open it, tap the person icon (top right), and sign in with the Expo account.

### 2. On the computer: one command
macOS or Linux, in Terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/Abanning/QR-Code-Scanner/main/setup.sh | bash
```

Windows, in PowerShell:

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Abanning/QR-Code-Scanner/main/setup.ps1)))
```

If you downloaded the project folder instead (for example from Google Drive), run this inside it:
`bash setup.sh` (macOS or Linux) or `powershell -ExecutionPolicy Bypass -File .\setup.ps1` (Windows).

The script:
1. clones the repository into `./QR-Code-Scanner` (only when run with the one-line command);
2. checks Node.js and stops with a download link if it is missing or too old;
3. creates a Python virtual environment in `.venv` with the small tools package, if Python 3.10+ is installed
   (add `--python` / `-Python` for the full training pipeline, about 1 GB with TensorFlow);
4. installs the app's packages with `npm ci` in `app/`;
5. runs the app's automated checks (`npm test`, about a minute);
6. asks you to sign in to Expo (`npx expo login`) with the same account as the phone;
7. asks whether the phone is on the same Wi-Fi network, then starts the app server (`npx expo start`,
   or `npx expo start --tunnel` if not) and shows a QR code.

It never uses sudo or administrator rights and never installs system software.

### 3. Open the app
- **iPhone:** scan the QR code in the terminal with the Camera app and tap the Expo Go banner.
- **Android:** in Expo Go, tap *Scan QR code*. The project may also be listed in Expo Go under the account.

Allow camera access when QR Shield asks. The first load takes up to a minute while the app is bundled.

**Phone and computer on different networks** (or a campus network that blocks devices from seeing each
other): run `bash setup.sh --tunnel --skip-tests` (Windows: `.\setup.ps1 -Tunnel -SkipTests`), or
`cd app && npx expo start --tunnel`. The tunnel goes through Expo's servers and needs the Expo sign-in.
It is slower to load but works from any network.

To start the app again later: `cd app && npx expo start`. Stop the server with Ctrl+C.

### 4. Things to try
- **Quick demo, 10 items (about 5 minutes):** the same guided test we ran for the report (69 sheet codes and
  11 Safe preview pages), cut down to one code from each section of the test sheet and one Safe preview page for each
  result. It needs Python (installed by the setup script) and the phone on the same Wi-Fi as the computer.
  From the project folder:

  ```bash
  .venv/bin/python scripts/phone_test.py --quick --device "your phone and OS" --tester "your name"
  ```
  (Windows: `.venv\Scripts\python scripts\phone_test.py --quick ...`.) A browser window shows one QR code at a time.
  Scan it with QR Shield, answer the questions about what the app showed, and the window compares your answer with
  the expected result. The 7 codes are a script link (Blocked), a brand hidden in the subdomain (Be Careful), a UW
  look-alike the model misses (Looks Safe, a known miss), a YouTube channel the model wrongly flags (Be Careful; Safe
  preview clears it), a TinyURL short link (Destination Hidden; try Reveal destination), an open Wi-Fi code (What this
  Code Does), and the UW home page (Looks Safe). The 3 preview pages are an ordinary page (Looks Safe), a password page
  (Be Careful), and a direct download (Blocked before anything downloads). Results are saved to
  `test_qr/phone_results/quick_<time>.jsonl` and `.csv`. Run without `--quick` for the full 80-item test;
  `--resume` continues a stopped run.
- **Test sheet:** `test_qr/QR_Shield_test_codes.pdf` has 69 codes with the expected result printed under each.
  Print it or show it on a second screen. Single images are in `test_qr/codes/`. Every made-up attack uses a
  reserved address (`.example`, `192.0.2.x`) that never loads, so all codes are safe to scan.
- **Paste a link** or **pick a photo** of a QR code from the app's home screen.
- **Safe preview test pages** (needs Python, phone on the same Wi-Fi):
  `.venv/bin/python scripts/preview_test_server.py` (Windows: `.venv\Scripts\python scripts\preview_test_server.py`),
  then open http://localhost:8765 on the computer. It shows 11 harmless local pages, each with a QR code and the
  expected result, and the terminal logs every request the phone makes.
- **Checks only, no phone:** `cd app && npm test` (details in `app/README.md`).

### Troubleshooting
| What you see | What to do |
|---|---|
| Expo Go: "You need to be signed in to Expo Go and Expo CLI" (or "signed in as … but not …") | Sign in to the same Expo account in Expo Go (person icon) and on the computer (`cd app && npx expo login`). Expo Go on iPhone requires this. |
| The phone cannot connect, or loading times out | Use the tunnel (above). On macOS, allow incoming connections for Node if asked; on Windows, allow Node.js on private networks. |
| Expo Go says the project's SDK is not supported | The app uses Expo SDK 58, and the App Store version of Expo Go runs one SDK at a time. Please contact us and we will send an alternative. |
| `npm ci` fails | Check `node -v` is 20 or later, then run `npm install` in `app/`. |
| The Python full pipeline does not install | TensorFlow supports only some Python versions; use Python 3.10 to 3.12. The app does not need it. |

### Manual setup (the same steps without the script)
```bash
git clone https://github.com/Abanning/QR-Code-Scanner.git && cd QR-Code-Scanner
python3 -m venv .venv && .venv/bin/pip install -r requirements-tools.txt   # optional; add -r requirements.txt for the full pipeline
cd app && npm ci && npm test
npx expo login           # same account as Expo Go on the phone
npx expo start           # or: npx expo start --tunnel
```
On Windows use `.venv\Scripts\pip` instead of `.venv/bin/pip`.

---

## Project layout
| Folder | Contents |
|---|---|
| `REPORT.pdf` | The final report. |
| `app/` | The Expo (React Native) app: checks in `src/core/`, screens in `src/ui/`, exported model and blocklist in `src/model/`, test scripts in `scripts/`. See `app/README.md`. |
| `src/` | Python pipeline: source inspection, dataset building, features, training, one-time test, export to the app, blocklist, ART attack. |
| `scripts/` | Test tools: Safe preview test server, real-phone test runner, test-sheet and QR generators, dataset download helper. |
| `models/` | Trained models (`mlp.keras`, logistic regression baseline) and the feature scaler. |
| `reports/` | Every result table used in the report (inspection, checks, training search, test results, ART). |
| `test_qr/` | Test codes, the printable test sheet, and the real-phone results (`phone_results/`). |
| `data/` | Only the hand-collected links (`raw/self_gathered/`). See "Data" below. |
| `config.json` | Every setting, fixed before the dataset was built. |

## Python pipeline (run from this folder, in order)
Needs the full requirements (`bash setup.sh --python`, or `.venv/bin/pip install -r requirements.txt`) and the
datasets in `data/raw/` (not included, see below).

| Step | Command | Output |
|---|---|---|
| Inspect sources | `python src/inspect_sources.py` | reports/inspection/ |
| Build dataset | `python src/build_dataset.py` | data/processed/combined.parquet, removal_log.csv |
| Features | `python src/make_features.py` | data/processed/features.parquet |
| Checks before training | `python src/pretrain_checks.py` | reports/checks/ |
| Train | `python src/train.py` | models/, reports/training/ |
| Test (runs once) | `python src/evaluate.py` | reports/test/ |
| Export to the app | `python src/export_model.py` | app/src/model/ |
| Blocklist for the app | `python src/build_blocklist.py` | app/src/model/blocklist.json, reports/blocklist_summary.json |
| Score hand-collected links | `python src/score_hand_links.py` | reports/test/hand_round2.csv |
| ART FGSM attack (added Dec 13, after testing) | `python src/art_fgsm.py app/src/model/model.json app/src/model/golden.json data/processed/features.parquet reports/art_fgsm.csv` | reports/art_fgsm.csv |

## Data
The training datasets are not in this repository: they are large, several have their own licenses, and the
PhishTank and OpenPhish feeds contain live phishing links. Section 2 of the report lists every source.
`scripts/fetch_phreshphish.py` downloads PhreshPhish (needs `pip install huggingface_hub`). Place each source in
`data/raw/<source>/` and run `shasum -a 256 -c data_checksums.sha256` to confirm the files match ours.
The hand-collected links in `data/raw/self_gathered/` are included because the app's checks use them; they come
from public posters, event booths, and product packaging.
