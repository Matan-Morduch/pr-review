#!/bin/bash
# Runs the app on made-up data with every outward call faked. Safe to click anything in it.
#   scripts/sandbox.sh [--keep] [--built] [--scale | --new]      PR_REVIEW_PORT (5298) and SANDBOX_DIR (/tmp/pr-review-sandbox) can be set
#   --keep   keep the data of the last run instead of seeding again
#   --scale  the large data set (sandbox/scale.mjs): 40 projects, about 450 pull requests
#   --new    a copy the installer just made (sandbox/new.mjs), which opens the setup; PR_REVIEW_MACHINE_NAME=dev-vm makes it a copy on a VM
#   --built  build and serve the built app instead of the dev server
set -euo pipefail
cd "$(dirname "$0")/.."
dir="${SANDBOX_DIR:-${TMPDIR:-/tmp}/pr-review-sandbox}"; dir="${dir//\/\//\/}"
keep=0; mode=dev; seed=seed
for word in "$@"; do case "$word" in --keep) keep=1;; --built) mode=preview;; --scale) seed=scale;; --new) seed=new;; *) echo "unknown option $word" >&2; exit 1;; esac; done
[ $keep = 1 ] && [ -f "$dir/.sandbox" ] || node sandbox/$seed.mjs "$dir"
[ $mode = dev ] || npx vite build
export PR_REVIEW_SANDBOX="$dir" PR_REVIEW_DATA_DIR="$dir/data" PR_REVIEW_PORT="${PR_REVIEW_PORT:-5298}"
[ "$PR_REVIEW_PORT" != 5199 ] || { echo "5199 is the live app's port" >&2; exit 1; }
[ $seed != new ] || export PR_REVIEW_INSTALLED=1 PR_REVIEW_SSH_HOST=local PR_REVIEW_MACHINE_NAME="${PR_REVIEW_MACHINE_NAME:-This Mac}"
if [ $mode = dev ]; then exec npx vite; else exec npx vite preview; fi
