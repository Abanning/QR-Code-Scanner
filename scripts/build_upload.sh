#!/usr/bin/env bash
# Rebuild the GitHub / Google Drive snapshot (QR-Code-Scanner-Upload) from this living project folder.
#
# QR-Code-Scanner is the living project: make every change here. When the work is ready to publish, run
#     bash scripts/build_upload.sh            (from the project folder)
#     bash scripts/build_upload.sh --dry-run  (show what would change, change nothing)
# The snapshot folder sits next to this one. It is made to match this folder exactly, minus everything
# below that must not be published, so never edit files in the snapshot: they are replaced on the next build.
# A .git folder at the top of the snapshot is never touched (excluded files are not deleted), so you can
# commit and push from there.
set -eu -o pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="$(dirname "$SRC")/QR-Code-Scanner-Upload"
DRY=""; [ "${1:-}" = "--dry-run" ] && DRY="--dry-run"

[ -f "$SRC/app/package.json" ] && [ -f "$SRC/setup.sh" ] || { echo "Stopped: $SRC is not the QR Shield project folder."; exit 1; }
[ "$(basename "$DEST")" = "QR-Code-Scanner-Upload" ] || { echo "Stopped: unexpected snapshot folder $DEST."; exit 1; }
command -v rsync >/dev/null 2>&1 || { echo "Stopped: rsync is not installed."; exit 1; }
mkdir -p "$DEST"

# Left out of the snapshot (and why):
#   .venv*, .qrshield, node_modules, app/.expo   local environments and caches, rebuilt by setup.sh
#   __pycache__, .DS_Store, app/.git              generated or machine-specific
#   /package-lock.json                            stray empty lockfile at the top level (the app's is in app/)
#   data/processed, data/raw/* except self_gathered   large datasets with their own licenses; the feeds hold
#                                                 live phishing links (README, "Data")
#   test_qr/phone_results/quick_*                 quick-demo runs made while testing setup
rsync -a --delete $DRY --itemize-changes \
  --exclude '/.git' \
  --exclude '.DS_Store' --exclude '__pycache__' --exclude '/.venv' --exclude '/.venv-*' --exclude '/.qrshield' \
  --exclude 'node_modules' --exclude '/app/.expo' --exclude '/app/.git' --exclude '/package-lock.json' \
  --exclude '/data/processed' --include '/data/raw/self_gathered/***' --exclude '/data/raw/*' \
  --exclude '/test_qr/phone_results/quick_*' \
  "$SRC/" "$DEST/" | { grep -v '^\.d' || true; }

if [ -z "$DRY" ]; then
  # Last check before publishing: no private links or personal email addresses in the snapshot's text files
  if grep -rIl --exclude-dir=.git --exclude=build_upload.sh -e 'claude.ai/artifact' -e '@gmail.com' "$DEST" 2>/dev/null; then
    echo "Check the files listed above before publishing: they contain a private link or an email address."
  fi
  echo "Snapshot rebuilt: $DEST ($(du -sh "$DEST" | cut -f1), $(find "$DEST" -type f -not -path '*/.git/*' | wc -l | tr -d ' ') files)"
else
  echo "Dry run only: nothing was changed. Lines above starting with > would be copied, *deleting would be removed."
fi
