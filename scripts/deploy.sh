#!/bin/sh
# Copies the app to the machine that runs it, builds it there and restarts it.
# Never copies data/: the review data lives only on that machine.
set -eu
TARGET="${PR_REVIEW_DEPLOY_TO:-matan@homebox}"
cd "$(dirname "$0")/.."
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
