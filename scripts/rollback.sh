#!/bin/sh
# Puts an older version of the app on the machine that runs it. Run it from the main checkout.
#   scripts/rollback.sh                      back to the tag pre-software-factory
#   scripts/rollback.sh <tag or commit>      back to that version
#   DATA=<backup file on that machine> scripts/rollback.sh      also puts that data back
# deploy.sh cannot do this: it only ships the newest main. Going forward again is a normal deploy.
set -eu
TARGET="${PR_REVIEW_DEPLOY_TO:-matan@homebox}"
VERSION="${1:-pre-software-factory}"
cd "$(dirname "$0")/.."
COMMIT="$(git rev-parse --verify --quiet "$VERSION^{commit}")" || { echo "Not rolling back: there is no version $VERSION here. Try: git fetch --tags"; exit 1; }
DATA="${DATA:-}"
case "$DATA" in *[!A-Za-z0-9._/~-]*) echo "Not rolling back: odd characters in DATA"; exit 1;; esac
STATE="$(python3 scripts/pending-runs.py || true)"
if [ "$STATE" != "CLEAR" ] && [ "${FORCE:-}" != "1" ]; then
  echo "Not rolling back, a Claude run would be lost (FORCE=1 does it anyway):"
  echo "$STATE"
  exit 1
fi
echo "This puts $VERSION ($(git log -1 --format='%h, %cd' --date=short "$COMMIT")) on $TARGET and restarts the app."
[ -z "$DATA" ] || echo "It also replaces the data by $DATA. What you did since that backup is kept in ~/pr-review-data-before-rollback-… there."
if [ "${YES:-}" != "1" ]; then
  printf "Go on? [y/N] "
  read -r ANSWER
  [ "$ANSWER" = y ] || { echo "Nothing changed."; exit 1; }
fi
STAMP="$(date +%Y%m%d-%H%M%S)"
[ -z "$DATA" ] || ssh "$TARGET" "tar -tzf $DATA data/ >/dev/null 2>&1" || { echo "Not rolling back: $DATA is not a backup with a data folder in it"; exit 1; }
ssh "$TARGET" "cd ~/pr-review && mkdir -p ~/backups/pr-review && tar -czf ~/backups/pr-review/prerollback-$STAMP.tar.gz --exclude=data/typeindex --exclude=data/media data" || { echo "Not rolling back: the backup failed"; exit 1; }
echo "backup: ~/backups/pr-review/prerollback-$STAMP.tar.gz"
# The old version is unpacked and built beside the running app, so a failed build changes nothing.
git archive "$COMMIT" | ssh "$TARGET" "rm -rf ~/pr-review-rollback && mkdir ~/pr-review-rollback && tar -x -C ~/pr-review-rollback"
ssh "$TARGET" 'bash -lc "cd ~/pr-review-rollback && npm ci --no-audit --no-fund >/dev/null 2>&1 && npm run build >/dev/null 2>&1"' || { echo "Not rolled back: the old version did not build. The app still runs as before."; exit 1; }
ssh "$TARGET" "bash -lc 'set -e
systemctl --user stop pr-review
cd ~
if [ -n \"$DATA\" ]; then mv pr-review/data pr-review-data-before-rollback-$STAMP; tar -xzf $DATA -C pr-review data/; fi
mkdir pr-review-replaced-$STAMP
for entry in pr-review/* pr-review/.[!.]*; do
  [ -e \"\$entry\" ] || continue
  case \"\$entry\" in pr-review/data*) ;; *) mv \"\$entry\" pr-review-replaced-$STAMP/;; esac
done
for entry in pr-review-rollback/* pr-review-rollback/.[!.]*; do [ -e \"\$entry\" ] || continue; mv \"\$entry\" pr-review/; done
rmdir pr-review-rollback
systemctl --user start pr-review
echo started'"
echo "Rolled back to $VERSION. The replaced version is in ~/pr-review-replaced-$STAMP on that machine."
echo "To go forward again: git pull --ff-only && ./scripts/deploy.sh"
