#!/usr/bin/env bash
# Copies the first saved demo vendor (and its first member) from a test machine into
# playwright-e2e repo secrets, so every dev test signs in with the same standing accounts.
# Values go from the machine straight into gh; they are never printed.
set -euo pipefail
host="${1:-matan@homebox}"
repo="anchor-g/playwright-e2e"
saved="$(ssh "$host" cat .pr-review/demo-accounts.json)"
pick() { python3 -c "import json,sys; v=json.load(sys.stdin)['vendors'][0]; m=(v.get('members') or [{}])[0]; print({'vendor': v, 'member': m}[sys.argv[1]].get(sys.argv[2], ''), end='')" "$1" "$2" <<<"$saved"; }
name="$(python3 -c "import json,sys; print(json.load(sys.stdin)['vendors'][0]['businessName'], end='')" <<<"$saved")"
for who in vendor member; do
  upper="$(tr '[:lower:]' '[:upper:]' <<<"$who")"
  if [ -n "$(pick "$who" email)" ]; then
    pick "$who" email | gh secret set "DEVTEST_${upper}_EMAIL" -R "$repo"
    pick "$who" password | gh secret set "DEVTEST_${upper}_PASSWORD" -R "$repo"
    echo "Set DEVTEST_${upper}_EMAIL and DEVTEST_${upper}_PASSWORD ($who of $name)"
  fi
done
