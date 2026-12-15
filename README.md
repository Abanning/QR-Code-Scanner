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

Anyone can run the app on their own phone from this repository. **Nothing needs to be installed on the
computer first, and nothing is left behind:** the setup script downloads its own copy of Node.js and Python
into the project folder, keeps every package, cache, temporary file, and the Expo sign-in inside that folder,
and when you finish it offers to delete the folder.

**You need:**
- a computer running macOS, Windows 10 or later, or Linux, with an internet connection;
- a phone with **Expo Go** ([App Store](https://apps.apple.com/app/expo-go/id982107779), [Google Play](https://play.google.com/store/apps/details?id=host.exp.exponent));
- a free **Expo account** ([sign up](https://expo.dev/signup)). **Graders:** you can use the Expo account given in our submission.

> **Required: the phone and the computer must be on the same Wi-Fi network.** The phone loads the app from the
> computer over the local network, and the quick demo's test pages are served the same way. If that is not
> possible (for example a campus network that keeps devices apart), see "Different networks" below.

### 1. On the phone
Scan the code for your phone with its camera to open Expo Go in the app store, and install it:

| iPhone (App Store) | Android (Google Play) |
|:---:|:---:|
| <img src="docs/expo_go_app_store.png" alt="QR code linking to Expo Go on the App Store" width="160"> | <img src="docs/expo_go_google_play.png" alt="QR code linking to Expo Go on Google Play" width="160"> |

Then open Expo Go, tap the account or log-in icon (top right), and sign in with the Expo account you created or was provided to you. If you are using a provided account, you may need to tap "Continue with password" to reveal the password field.

### 2. On the computer: one command
macOS or Linux, in Terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/Abanning/QR-Code-Scanner/main/setup.sh | bash
```

Windows, in PowerShell:

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Abanning/QR-Code-Scanner/main/setup.ps1)))
```

The downloads will start immediately, then some verification tests will happen to ensure everything got downloaded correctly.

You may experience some windows pop up in your default browser. First, it will prompt you to sign in to Expo if you are not signed in currently. If you are using a provided account, you may need to click "Continue with password" to reveal the password field, like with the app. After signing in to Expo and clicking Approve on the permissions request, you may safely close the browser window and return to the terminal or PowerShell window.

At this point, the app will be waiting for your response in the terminal, asking you if you would like to begin the automatic test page and which device type you are using (iOS/Android). After you input your response, the app will launch, presenting a QR code in the terminal. After the Expo Go app is installed and signed in on the phone, you can scan this QR code presented in the terminal to open the QR Shield app.

If you answered "y" to running the automatic test, your default browser will launch again, running a locally-hosted webpage with example QR codes to scan and an interactive UI.

If you are prompted by your system to install Python Command Line tools at any point during this process, press Cancel. This app is fully packaged in its download folder and functions fine without installing Python command line tools. The setup script now avoids the step that caused this prompt, so it should no longer appear.

This creates a `QR-Code-Scanner` folder in your home folder (`~/QR-Code-Scanner`; on Windows, your user folder).
macOS asks extra permission questions for Desktop, Documents, and Downloads, so the script stays out of them.
If you downloaded the project yourself
(for example from Google Drive), run this inside it instead: `bash setup.sh` (macOS or Linux) or
`powershell -ExecutionPolicy Bypass -File .\setup.ps1` (Windows).

The script:
1. downloads the project (only with the one-line command; no git needed);
2. downloads Node.js 24 LTS into `.qrshield/node` and checks it against the published checksum;
3. downloads [uv](https://github.com/astral-sh/uv), which fetches Python 3.12 into `.qrshield/python` and creates `.venv`
   with the small tools package (add `--python` / `-Python` for the full training pipeline, about 1 GB with TensorFlow);
4. installs the app's packages (`npm ci`) and runs the app's automated checks (`npm test`, under a minute);
5. asks you to sign in to Expo with the same account as the phone;
6. offers to open the 10-item **quick demo** in your browser (see below);
7. starts the app server and shows a QR code;
8. when you press **Ctrl+C**, offers to delete everything (see "Removing everything").

It never installs anything on the computer and changes nothing outside the project folder. It does not need
Apple's command line developer tools: nothing it runs compiles code, and inside the script the `python3` and `git`
commands are answered by the project's own copies, so macOS never offers to install those tools. While it runs, it
points the home folder, temporary folder, and every cache of the programs it starts at `.qrshield/` inside the
project; your own terminal settings are not changed.

**If macOS says "Possible malware, Paste blocked" when you paste the command:** this is Apple's Terminal paste
protection (macOS 26.4 and later). It appears for any command pasted from a browser on a Mac where Terminal has not
been used in the last 30 days and no developer tools are installed, whatever the command says. If you trust this
repository, choose *Paste Anyway*. To avoid pasting entirely: on GitHub choose **Code → Download ZIP**, open the ZIP,
move the `QR-Code-Scanner-main` folder to your home folder, then in Terminal *type* `bash ` (with a space), drag
`setup.sh` from that folder into the Terminal window, and press Return. When you are done, also delete the ZIP.

**What macOS asks while the script runs** (each is expected, and each is needed for the phone to reach the computer):
- "Terminal would like to find and connect to devices on your local network": **Allow**.
- "Do you want the application node to accept incoming network connections?": **Allow**. This is the app server.
- The same question for `python3.12`, only if you start the quick demo: **Allow**. These are its test pages.
- At cleanup, only if some files are write-protected: your login password for one `sudo rm -rf` of the project folder.

The first three answers apply only to the copies of Node.js and Python inside the project folder, which cleanup deletes.
Windows may similarly ask whether Node.js and Python may use private networks: allow it.

### 3. Open the app
- **iPhone:** scan the QR code in the terminal with the Camera app and tap the Expo Go banner.
- **Android:** in Expo Go, tap *Scan QR code*.

Allow camera access when QR Shield asks. The first load takes up to a minute while the app is bundled.

**Different networks:** if the phone cannot reach the computer, press Ctrl+C (answer *no* to deleting), then run
`bash setup.sh --start --tunnel` (Windows: `.\setup.ps1 -Start -Tunnel`). The tunnel goes through Expo's servers
and needs the Expo sign-in; it is slower but works from any network. The quick demo's Safe preview pages still
need the same network.

To start the app again later: `bash setup.sh --start` (Windows: `.\setup.ps1 -Start`).

### 4. Things to try
- **Quick demo, 10 items (about 5 minutes):** the same guided test we ran for the report (69 sheet codes and
  11 Safe preview pages), cut down to one code from each section of the test sheet and one Safe preview page for each
  result. The setup script offers to open it when it starts the app and asks whether the phone is an iPhone or an Android. A browser window shows one QR code at a time:
  scan it with QR Shield, answer the questions about what the app showed, and the window compares your answer with
  the expected result. The 7 codes are a script link (Blocked), a brand hidden in the subdomain (Be Careful), a UW
  look-alike the model misses (Looks Safe, a known miss), a YouTube channel the model wrongly flags (Be Careful; Safe
  preview clears it), a TinyURL short link (Destination Hidden; try Reveal destination), an open Wi-Fi code (What this
  Code Does), and the UW home page (Looks Safe). The 3 preview pages are an ordinary page (Looks Safe), a password page
  (Be Careful), and a direct download (Blocked before anything downloads). Results are saved to
  `test_qr/phone_results/quick_<time>.jsonl` and `.csv`. To run it by hand, or the full 80-item test without `--quick`:
  `.venv/bin/python scripts/phone_test.py --quick --device "your phone and OS"` (Windows: `.venv\Scripts\python ...`).
- **Test sheet:** `test_qr/QR_Shield_test_codes.pdf` has all 69 codes with the expected result printed under each.
  Single images are in `test_qr/codes/`. Every made-up attack uses a reserved address (`.example`, `192.0.2.x`) that
  never loads, so all codes are safe to scan.
- **Paste a link** or **pick a photo** of a QR code from the app's home screen.

### 5. Removing everything
When you stop the app with Ctrl+C, the script asks whether to remove everything. You can also run
`bash setup.sh --cleanup` (Windows: `.\setup.ps1 -Cleanup`) at any time.
- **Folder created by the one-line command:** it offers to delete the whole `QR-Code-Scanner` folder. That removes
  the project, Node.js, Python, every package and cache, the Expo sign-in on this computer, and any demo results.
- **Folder you downloaded yourself:** it removes what setup added (`.qrshield/`, `.venv/`, `app/node_modules/`,
  `app/.expo/`), then asks whether to delete the folder itself. Also delete the ZIP file you downloaded, if any.

The script signs out of Expo on this computer before deleting. Some downloaded caches are write-protected, so it first
makes them writable again (no password needed). If anything still cannot be deleted, it explains why and asks once for
administrator rights (`sudo` on macOS and Linux, a User Account Control prompt on Windows) to delete only that folder. A few things live outside the folder and are not
the script's to remove: Expo Go and its sign-in on the phone, the browser's history of the demo's local page
(`http://127.0.0.1:8800`), the terminal's command history, and, if your firewall asked whether Node.js or Python
may accept connections, the firewall's remembered answer for those (now deleted) files.

### Troubleshooting
| What you see | What to do |
|---|---|
| Expo Go: "You need to be signed in to Expo Go and Expo CLI" (or "signed in as … but not …") | Sign in to the same Expo account in Expo Go (person icon) and on the computer (the script asks; to switch accounts, delete the folder `.qrshield/home/.expo` and run `bash setup.sh --start` again). Expo Go on iPhone requires this. |
| The phone cannot connect, or loading times out | Check that both are on the same Wi-Fi network, then try the tunnel (above). On macOS, allow incoming connections for Node if asked; on Windows, allow Node.js on private networks. |
| Expo Go says the project's SDK is not supported | The app uses Expo SDK 58, and the App Store version of Expo Go runs one SDK at a time. Please contact us and we will send an alternative. |
| A download fails | Check the internet connection and run the same command again; finished steps are skipped. |
| The full Python pipeline does not install | TensorFlow supports only some Python versions. The app and the quick demo do not need it. |

### Manual setup (if you already have Node.js 20+ and Python 3.10+)
This uses the tools already on your computer, so npm and pip keep their usual caches in your home folder.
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
| `scripts/` | Test tools: the Safe preview test server, the real-phone test runner (it also runs the quick demo), and the PhreshPhish download helper. |
| `models/` | Trained models (`mlp.keras`, logistic regression baseline) and the feature scaler. |
| `reports/` | Every result table used in the report (inspection, checks, training search, test results, ART). |
| `test_qr/` | Test codes, the printable test sheet, and the real-phone results (`phone_results/`). |
| `data/` | Only the hand-collected links (`raw/self_gathered/`), which the app's checks use. See `data/README.md` and "Data" below. |
| `docs/` | Images for this README (QR codes that open Expo Go in the app stores). |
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
from public posters, event booths, and product packaging. `data/README.md` lists what is included where.
