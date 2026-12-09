#!/bin/sh
# Copies the app to the machine that runs it, builds it there and restarts it.
# Never copies data/: the review data lives only on that machine.
set -eu
TARGET="${PR_REVIEW_DEPLOY_TO:-matan@homebox}"
cd "$(dirname "$0")/.."
COMMON="$(cd "$(git rev-parse --git-common-dir)" && pwd)"
if [ "$(git rev-parse --show-toplevel)" != "$(dirname "$COMMON")" ] || [ "$(git branch --show-current)" != "main" ]; then
  echo "Not deploying: deploy only from the main checkout ($(dirname "$COMMON")) on branch main."
  echo "Open a pull request; once Matan merged it, run git pull --ff-only there and deploy. A deploy ships exactly main."
  exit 1
fi
git fetch -q origin main || { echo "Not deploying: could not reach GitHub to check main"; exit 1; }
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  echo "Not deploying: the main checkout is not exactly origin/main. Run: git pull --ff-only (never deploy unmerged or unpushed work)."
  exit 1
fi
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Not deploying: the main checkout has uncommitted changes. A deploy ships exactly main; commit first."
  git status --short --untracked-files=no
  exit 1
fi
LOCK="$COMMON/pr-review-deploy.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  echo "Not deploying: another deploy is running (or one crashed: remove $LOCK if no deploy runs)."
  exit 1
fi
trap 'rmdir "$LOCK"' EXIT
STATE="$(python3 scripts/pending-runs.py || true)"
if [ "$STATE" != "CLEAR" ] && [ "${FORCE:-}" != "1" ]; then
  echo "Not deploying, a Claude run is in progress (FORCE=1 deploys anyway):"
  echo "$STATE"
  exit 1
fi
npx tsc --noEmit -p .
npx vitest run >/dev/null
STAMP="$(date +%Y%m%d-%H%M%S)"
ssh "$TARGET" "cd ~/pr-review && mkdir -p ~/backups/pr-review && tar -czf ~/backups/pr-review/predeploy-$STAMP.tar.gz --exclude=data/typeindex --exclude=data/media data && ls -t ~/backups/pr-review/predeploy-*.tar.gz | tail -n +21 | xargs -r rm --" || { echo "Not deploying: the backup before the deploy failed"; exit 1; }
echo "backup: ~/backups/pr-review/predeploy-$STAMP.tar.gz"
ssh "$TARGET" node - save < scripts/data-check.mjs || { echo "Not deploying: the data check failed"; exit 1; }
rsync -az --delete --exclude node_modules --exclude data --exclude dist --exclude .git --exclude .vitest ./ "$TARGET:pr-review/"
ssh "$TARGET" 'bash -lc "cd ~/pr-review && npm ci --no-audit --no-fund >/dev/null && npm run build >/dev/null && (systemctl --user is-enabled pr-review >/dev/null 2>&1 && systemctl --user restart pr-review && echo restarted || echo built, service not enabled yet)"'
sleep 8
ssh "$TARGET" node - compare < scripts/data-check.mjs
