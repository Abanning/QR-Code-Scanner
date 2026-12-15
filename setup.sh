#!/usr/bin/env bash
# QR Shield: self-contained setup for macOS and Linux.
#
# Everything this script downloads or creates stays inside the project folder: its own copy of Node.js,
# its own Python, the app's packages, all caches, temporary files, and the Expo sign-in. Nothing is
# installed on the computer, and deleting the folder removes every trace. Nothing needs to be installed
# first: it uses only curl and tar, which macOS and Linux already have.
#
# One line, from any folder (downloads the project into ./QR-Code-Scanner and runs this script):
#   curl -fsSL https://raw.githubusercontent.com/Abanning/QR-Code-Scanner/main/setup.sh | bash
#
# From a downloaded copy of the project, inside its folder:
#   bash setup.sh                 set up, run the checks, start the app, then offer to remove everything
#   bash setup.sh --start         start the app again (after setup)
#   bash setup.sh --cleanup       remove everything setup added (or the whole folder, if setup downloaded it)
#   bash setup.sh --tunnel        start through an Expo tunnel instead of the local network
#   bash setup.sh --python        also install the full Python pipeline (TensorFlow, about 1 GB)
#   bash setup.sh --skip-tests    skip the app checks (npm test)
#   bash setup.sh --no-start      set up only
set -eu

# Download sources. The QRS_* variables exist only so the script can be tested against local copies.
REPO_TARBALL="${QRS_REPO_TARBALL:-https://codeload.github.com/Abanning/QR-Code-Scanner/tar.gz/refs/heads/main}"
NODE_DIST="${QRS_NODE_DIST:-https://nodejs.org/dist/latest-v24.x}"      # Node.js 24 LTS, checked against SHASUMS256.txt
UV_DIST="${QRS_UV_DIST:-https://github.com/astral-sh/uv/releases/latest/download}"   # uv fetches and manages Python
PY_VERSION="3.12"

MODE=setup; FULL_PY=0; RUN_TESTS=1; TUNNEL=0
for arg in ${@+"$@"}; do
  case "$arg" in
    --start) MODE=start ;;
    --cleanup) MODE=cleanup ;;
    --no-start) MODE=setup-only ;;
    --tunnel) TUNNEL=1 ;;
    --python) FULL_PY=1 ;;
    --skip-tests) RUN_TESTS=0 ;;
    -h|--help) sed -n '2,21p' "$0" 2>/dev/null || true; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)"; exit 2 ;;
  esac
done

say()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
ok()   { printf '    \033[32mOK\033[0m %s\n' "$*"; }
warn() { printf '    \033[33mNote:\033[0m %s\n' "$*"; }
fail() { printf '\n\033[31mStopped:\033[0m %s\n' "$*"; exit 1; }
# Questions read from the terminal, so they also work when this script arrives through curl | bash.
ask() {   # ask "question" default(y/n); returns 0 for yes
  local reply=""
  if [ -r /dev/tty ]; then read -r -p "    $1 " reply < /dev/tty || reply=""; fi
  reply="${reply:-$2}"
  case "$reply" in [Yy]*) return 0 ;; *) return 1 ;; esac
}
ask_text() {   # ask_text "question" default -> prints the answer
  local reply=""
  if [ -r /dev/tty ]; then read -r -p "    $1 " reply < /dev/tty || reply=""; fi
  printf '%s' "${reply:-$2}"
}
sha256() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1; else sha256sum "$1" | cut -d' ' -f1; fi; }

# ---------------------------------------------------------------- 0. find or download the project
HERE="$(pwd)"
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; fi
if [ ! -f "$HERE/app/package.json" ]; then
  DEST="$(pwd)/QR-Code-Scanner"
  if [ ! -f "$DEST/app/package.json" ]; then
    say "Downloading the project into $DEST"
    [ -e "$DEST" ] && fail "$DEST already exists but is not the project. Move or rename it, then run the command again."
    mkdir -p "$DEST/.qrshield"
    curl -fsSL "$REPO_TARBALL" | tar xz -C "$DEST" --strip-components 1 || { rm -rf "$DEST"; fail "The download failed. Check the internet connection and try again."; }
    : > "$DEST/.qrshield/downloaded-by-setup"   # lets cleanup offer to delete the whole folder
    ok "Project downloaded"
  fi
  exec bash "$DEST/setup.sh" ${@+"$@"} < /dev/tty
fi
ROOT="$HERE"; cd "$ROOT"
Q="$ROOT/.qrshield"

# ---------------------------------------------------------------- keep every file inside the project folder
# HOME, the temporary folder, and every cache point inside .qrshield/ for this script and the programs it
# starts (npm, Expo, Metro, uv, pip, Python). Your own terminal and home folder are not changed.
mkdir -p "$Q/home" "$Q/tmp" "$Q/cache"
export HOME="$Q/home" TMPDIR="$Q/tmp" TMP="$Q/tmp" TEMP="$Q/tmp"
export XDG_CACHE_HOME="$Q/cache" XDG_CONFIG_HOME="$Q/home/.config" XDG_DATA_HOME="$Q/home/.local/share" XDG_STATE_HOME="$Q/home/.local/state"
export npm_config_cache="$Q/cache/npm" npm_config_userconfig="$Q/home/.npmrc" npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false
export __UNSAFE_EXPO_HOME_DIRECTORY="$Q/home/.expo" EXPO_NO_TELEMETRY=1
export UV_CACHE_DIR="$Q/cache/uv" UV_PYTHON_INSTALL_DIR="$Q/python" UV_PYTHON_PREFERENCE=only-managed UV_NO_CONFIG=1
export PIP_CACHE_DIR="$Q/cache/pip" PIP_DISABLE_PIP_VERSION_CHECK=1 PYTHONDONTWRITEBYTECODE=1
export PATH="$Q/node/bin:$Q/uv:$PATH"

NODE="$Q/node/bin/node"
expo() { (cd "$ROOT/app" && "$NODE" node_modules/expo/bin/cli "$@"); }

# ---------------------------------------------------------------- cleanup
cleanup() {
  say "Cleaning up"
  [ -n "$ROOT" ] && [ -f "$ROOT/app/package.json" ] && [ "$ROOT" != "/" ] || fail "Refusing to clean up: $ROOT does not look like the project folder."
  if [ -x "$NODE" ] && [ -d "$ROOT/app/node_modules" ]; then expo logout >/dev/null 2>&1 || true; fi
  if [ -f "$Q/downloaded-by-setup" ]; then
    echo "    This folder was downloaded by setup: $ROOT ($(du -sh "$ROOT" 2>/dev/null | cut -f1))"
    echo "    It holds the project, Node.js, Python, the app packages, caches, the Expo sign-in, and any demo results."
    if ask "Delete the whole folder now? [y/N]" n; then
      cd "$ROOT/.."; rm -rf "$ROOT"
      ok "Deleted $ROOT. Nothing from QR Shield is left on this computer."
      return 0
    fi
  else
    echo "    Setup added these to $ROOT: .qrshield/ (Node.js, Python, caches, Expo sign-in), .venv/, app/node_modules/, app/.expo/"
    if ask "Remove them now and keep the project files? [y/N]" n; then
      rm -rf "$Q" "$ROOT/.venv" "$ROOT/app/node_modules" "$ROOT/app/.expo"
      ok "Removed. Only the project files are left."
      if ask "Delete the project folder itself too? Only say yes if it is a downloaded copy you no longer need. [y/N]" n; then
        cd "$ROOT/.."; rm -rf "$ROOT"; ok "Deleted $ROOT."
      else echo "    To remove it later, delete the folder: $ROOT"; fi
      return 0
    fi
  fi
  echo "    Kept everything. To remove it later: bash \"$ROOT/setup.sh\" --cleanup  (or delete the folder)."
}
if [ "$MODE" = cleanup ]; then cleanup; exit 0; fi

# ---------------------------------------------------------------- 1. Node.js (local copy)
install_node() {
  if [ -x "$NODE" ]; then ok "Node.js $("$NODE" -v) (already in .qrshield/node)"; return; fi
  local plat line sum file
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) plat=darwin-arm64 ;;  Darwin-x86_64) plat=darwin-x64 ;;
    Linux-x86_64) plat=linux-x64 ;;     Linux-aarch64|Linux-arm64) plat=linux-arm64 ;;
    *) fail "This computer ($(uname -s) $(uname -m)) is not supported by the script. Use the manual steps in README.md." ;;
  esac
  line="$(curl -fsSL "$NODE_DIST/SHASUMS256.txt" | grep -E "  node-v[0-9.]+-$plat\.tar\.gz$" | head -1)" || true
  [ -n "$line" ] || fail "Could not find Node.js for $plat at $NODE_DIST."
  sum="${line%% *}"; file="${line##* }"
  echo "    Downloading $file into .qrshield/node"
  curl -fL --progress-bar -o "$Q/tmp/$file" "$NODE_DIST/$file"
  [ "$(sha256 "$Q/tmp/$file")" = "$sum" ] || { rm -f "$Q/tmp/$file"; fail "The Node.js download did not match its published checksum."; }
  mkdir -p "$Q/node" && tar xzf "$Q/tmp/$file" -C "$Q/node" --strip-components 1 && rm -f "$Q/tmp/$file"
  ok "Node.js $("$NODE" -v) (checksum verified)"
}

# ---------------------------------------------------------------- 2. Python (local copy, managed by uv)
install_python() {
  local target file sum
  if [ ! -x "$Q/uv/uv" ]; then
    case "$(uname -s)-$(uname -m)" in
      Darwin-arm64) target=aarch64-apple-darwin ;;  Darwin-x86_64) target=x86_64-apple-darwin ;;
      Linux-x86_64) target=x86_64-unknown-linux-gnu ;;  Linux-aarch64|Linux-arm64) target=aarch64-unknown-linux-gnu ;;
      *) return 1 ;;
    esac
    file="uv-$target.tar.gz"
    echo "    Downloading uv (it fetches Python) into .qrshield/uv"
    sum="$(curl -fsSL "$UV_DIST/$file.sha256" | cut -d' ' -f1)" || return 1
    curl -fsSL -o "$Q/tmp/$file" "$UV_DIST/$file" || return 1
    [ "$(sha256 "$Q/tmp/$file")" = "$sum" ] || { rm -f "$Q/tmp/$file"; warn "The uv download did not match its checksum."; return 1; }
    mkdir -p "$Q/uv" && tar xzf "$Q/tmp/$file" -C "$Q/uv" --strip-components 1 && rm -f "$Q/tmp/$file"
  fi
  if [ ! -x "$ROOT/.venv/bin/python" ]; then
    "$Q/uv/uv" venv --quiet --seed --python "$PY_VERSION" "$ROOT/.venv" || return 1
  fi
  "$Q/uv/uv" pip install --quiet --python "$ROOT/.venv/bin/python" -r "$ROOT/requirements-tools.txt" || return 1
  ok "Python $("$ROOT/.venv/bin/python" -c 'import platform; print(platform.python_version())') in .venv (files in .qrshield/python)"
  if [ "$FULL_PY" = 1 ]; then
    echo "    Installing the full pipeline (TensorFlow and friends). This can take several minutes."
    if "$Q/uv/uv" pip install --python "$ROOT/.venv/bin/python" -r "$ROOT/requirements.txt"; then ok "Full Python pipeline installed"
    else warn "The full pipeline did not install. The app does not need it."; fi
  fi
}

# ---------------------------------------------------------------- 3-4. app packages and checks
install_app() {
  say "Installing the app's packages (npm ci in app/)"
  (cd "$ROOT/app" && "$NODE" "$Q/node/lib/node_modules/npm/bin/npm-cli.js" ci) || fail "npm could not install the app packages (output above)."
  ok "App packages installed"
  if [ "$RUN_TESTS" = 1 ]; then
    say "Running the app's automated checks (npm test, under a minute)"
    if (cd "$ROOT/app" && "$NODE" "$Q/node/lib/node_modules/npm/bin/npm-cli.js" test); then ok "All app checks passed"
    else warn "Some checks failed (output above). The app can still be started."; fi
  fi
}

# ---------------------------------------------------------------- 5. start the app (and the quick demo)
start_app() {
  [ -x "$NODE" ] && [ -d "$ROOT/app/node_modules" ] || fail "Setup has not been run yet. Run: bash \"$ROOT/setup.sh\""
  say "Signing in to Expo"
  echo "    Expo Go on an iPhone opens the app only when Expo Go and this computer are signed in to the"
  echo "    SAME Expo account. Use your Expo account (graders: the one given in our submission)."
  local who; who="$(expo whoami 2>/dev/null || true)"
  if [ -n "$who" ] && ! printf '%s' "$who" | grep -qi 'not logged in'; then ok "Signed in as: $who"
  else expo login < /dev/tty; ok "Signed in as: $(expo whoami 2>/dev/null || echo '?')"; fi

  local demo_pid=""
  if [ -x "$ROOT/.venv/bin/python" ] && ask "Also open the 10-item quick demo in your browser? [Y/n]" y; then
    local device; device="$(ask_text "Which phone and OS are you using (for the results file)? [not given]" "not given")"
    "$ROOT/.venv/bin/python" "$ROOT/scripts/phone_test.py" --quick --device "$device" --tester "demo user" > "$Q/tmp/demo.log" 2>&1 &
    demo_pid=$!
    ok "Quick demo started: a browser window shows one code at a time (log: .qrshield/tmp/demo.log)"
  fi

  say "Starting the app server"
  cat <<'EOF'
    The phone and this computer must be on the SAME Wi-Fi network (the quick demo's test pages need it too).
    On the phone:
      1. Open Expo Go and sign in (person icon, top right) with the same Expo account.
      2. iPhone: scan the QR code below with the Camera app and tap the Expo Go banner.
         Android: tap "Scan QR code" in Expo Go.
      3. Allow camera access when QR Shield asks.
    When you are done, press Ctrl+C here. You will then be asked whether to remove everything.
EOF
  trap 'true' INT
  if [ "$TUNNEL" = 1 ]; then expo start --tunnel || true; else expo start || true; fi
  trap - INT
  if [ -n "$demo_pid" ]; then kill -TERM "$demo_pid" 2>/dev/null || true; wait "$demo_pid" 2>/dev/null || true; fi
  cleanup
}

case "$MODE" in
  start) start_app ;;
  setup|setup-only)
    echo "QR Shield setup in: $ROOT  (everything stays in this folder)"
    say "Node.js"; install_node
    say "Python (for the quick demo and the Python scripts; the app does not need it)"
    install_python || warn "Python could not be set up, so the quick demo is skipped. The app still works."
    install_app
    if [ "$MODE" = setup ]; then start_app
    else say "Done. Start the app with: bash \"$ROOT/setup.sh\" --start"; fi ;;
esac
