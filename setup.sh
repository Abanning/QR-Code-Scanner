#!/usr/bin/env bash
# QR Shield: one-step setup for macOS and Linux.
#
# From a downloaded copy of this folder:
#   bash setup.sh                 set up, run the checks, then start the app server
#   bash setup.sh --tunnel        start the server through an Expo tunnel (phone on another network)
#   bash setup.sh --python        also install the full Python pipeline (TensorFlow, about 1 GB)
#   bash setup.sh --skip-tests    skip the app checks (npm test)
#   bash setup.sh --no-start      set everything up but do not start the server
#
# Without a copy (clones the repository into ./QR-Code-Scanner, then runs this script):
#   curl -fsSL https://raw.githubusercontent.com/Abanning/QR-Code-Scanner/main/setup.sh | bash
#
# The script never uses sudo and never installs system software. If Node.js or Python is missing,
# it says where to get it and stops (Node.js) or skips that part (Python).
set -euo pipefail

REPO_URL="${QR_SHIELD_REPO:-https://github.com/Abanning/QR-Code-Scanner.git}"
MIN_NODE=20

TUNNEL=""; FULL_PY=0; RUN_TESTS=1; START=1
for arg in "$@"; do
  case "$arg" in
    --tunnel) TUNNEL=1 ;;
    --lan) TUNNEL=0 ;;
    --python) FULL_PY=1 ;;
    --skip-tests) RUN_TESTS=0 ;;
    --no-start) START=0 ;;
    -h|--help) sed -n '2,15p' "$0" 2>/dev/null || true; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)"; exit 2 ;;
  esac
done

say()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
ok()   { printf '    \033[32mOK\033[0m %s\n' "$*"; }
warn() { printf '    \033[33mNote:\033[0m %s\n' "$*"; }
fail() { printf '\n\033[31mStopped:\033[0m %s\n' "$*"; exit 1; }
# Questions read from the terminal, so they also work when this script arrives through curl | bash.
ask() {  # ask "question" default(y/n) -> returns 0 for yes
  local reply=""
  if [ -r /dev/tty ]; then read -r -p "    $1 " reply < /dev/tty || reply=""; fi
  reply="${reply:-$2}"
  case "$reply" in [Yy]*) return 0 ;; *) return 1 ;; esac
}

# ---------------------------------------------------------------- 0. find or fetch the project
HERE="$(pwd)"
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; fi
if [ ! -f "$HERE/app/package.json" ]; then
  say "Getting the project from GitHub"
  command -v git >/dev/null 2>&1 || fail "git is not installed. Install it (macOS: run 'xcode-select --install'), or download the project as a ZIP from $REPO_URL and run 'bash setup.sh' inside it."
  if [ -d "QR-Code-Scanner/.git" ]; then
    git -C QR-Code-Scanner pull --ff-only
  else
    git clone "$REPO_URL" QR-Code-Scanner
  fi
  ok "Project is in $(pwd)/QR-Code-Scanner"
  exec bash "QR-Code-Scanner/setup.sh" "$@" < /dev/tty
fi
cd "$HERE"
echo "QR Shield setup in: $HERE"

# ---------------------------------------------------------------- 1. Node.js
say "Checking Node.js"
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  fail "Node.js is not installed. Install the LTS version from https://nodejs.org (macOS with Homebrew: 'brew install node'), open a new terminal, and run this script again."
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge "$MIN_NODE" ] || fail "Node.js $(node -v) is too old. Install version $MIN_NODE or later (LTS) from https://nodejs.org and run this script again."
ok "Node.js $(node -v), npm $(npm -v)"

# ---------------------------------------------------------------- 2. Python (optional)
say "Setting up Python (only needed for the Python scripts and the Safe preview test pages)"
PY=""
for c in python3.12 python3.11 python3.13 python3.10 python3; do
  if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' 2>/dev/null; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  warn "Python 3.10 or later was not found, so the Python part is skipped. The app itself does not need it."
  warn "To add it later: install Python from https://www.python.org/downloads/ and run this script again."
else
  if [ ! -x .venv/bin/python ]; then "$PY" -m venv .venv; fi
  .venv/bin/python -m pip install --quiet --upgrade pip
  .venv/bin/python -m pip install --quiet -r requirements-tools.txt
  ok "Virtual environment .venv ($(.venv/bin/python --version)) with the test-page tools"
  if [ "$FULL_PY" = 1 ]; then
    echo "    Installing the full pipeline (TensorFlow and friends). This can take several minutes."
    if .venv/bin/python -m pip install -r requirements.txt; then ok "Full Python pipeline installed"
    else warn "The full pipeline did not install with $(.venv/bin/python --version). TensorFlow supports only some Python versions; try Python 3.10 to 3.12."; fi
  fi
fi

# ---------------------------------------------------------------- 3. App dependencies
say "Installing the app's packages (npm ci in app/)"
cd app
if ! npm ci --no-audit --no-fund; then
  warn "npm ci failed, trying npm install"
  npm install --no-audit --no-fund
fi
ok "App packages installed"

# ---------------------------------------------------------------- 4. Checks
if [ "$RUN_TESTS" = 1 ]; then
  say "Running the app's automated checks (npm test, about a minute)"
  if npm test; then ok "All app checks passed"; else warn "Some checks failed (output above). The app can still be started."; fi
fi

[ "$START" = 1 ] || { say "Done. To start the app later: cd \"$HERE/app\" && npx expo start"; exit 0; }

# ---------------------------------------------------------------- 5. Expo account
say "Signing in to Expo"
echo "    Expo Go on an iPhone opens the app only when Expo Go and this computer are signed in to the"
echo "    SAME Expo account. Use your Expo account (graders: the one given in our submission)."
if WHO="$(npx expo whoami 2>/dev/null)" && [ -n "$WHO" ] && ! printf '%s' "$WHO" | grep -qi 'not logged in'; then
  ok "Already signed in as: $WHO"
else
  npx expo login < /dev/tty
  ok "Signed in as: $(npx expo whoami 2>/dev/null || echo '?')"
fi

# ---------------------------------------------------------------- 6. Network
if [ -z "$TUNNEL" ]; then
  if ask "Is your phone on the same Wi-Fi network as this computer? [Y/n]" y; then TUNNEL=0; else TUNNEL=1; fi
fi

say "Starting the app server"
cat <<'EOF'
    On the phone:
      1. Open Expo Go and sign in (person icon, top right) with the same Expo account.
      2. iPhone: scan the QR code below with the Camera app and tap the Expo Go banner.
         Android: tap "Scan QR code" in Expo Go. The project may also appear in Expo Go's list.
      3. Allow camera access when QR Shield asks.
    If the phone cannot connect, press Ctrl+C here and run:  bash setup.sh --tunnel --skip-tests
    To stop the server: Ctrl+C. To start it again later:   cd app && npx expo start
EOF
if [ "$TUNNEL" = 1 ]; then exec npx expo start --tunnel < /dev/tty; else exec npx expo start < /dev/tty; fi
