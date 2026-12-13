#!/bin/bash
# Puts the app on https://<this machine>.<tailnet>.ts.net with `tailscale serve`, in front of the port it already uses.
# Run it on the machine that runs the app:  ssh -t matan@homebox 'cd ~/pr-review && scripts/https.sh'
#   scripts/https.sh          say what it will do, ask, then do it
#   scripts/https.sh off      undo it (also asks first)
#   scripts/https.sh status   only look
set -euo pipefail
port="${PR_REVIEW_PORT:-5199}"
app="http://127.0.0.1:$port"
what="${1:-on}"
case "$what" in on|off|status) ;; *) sed -n '2,6p' "$0"; exit 1;; esac

stop() { printf '%s\n' "$@" >&2; exit 1; }
ask() { printf '%s [type yes] ' "$1"; local answer=''; read -r answer || true; [ "$answer" = yes ] || stop 'Nothing was changed.'; }
pick() { node -e "const v=JSON.parse(require('fs').readFileSync(0,'utf8')||'{}');console.log(($1)??'')"; }
tell_app() { curl -fsS -m 10 -X PUT -H 'Content-Type: application/json' -d "$1" "$app/api/https-address" >/dev/null; }

command -v tailscale >/dev/null || stop 'tailscale is not installed here. Run this on the machine that runs the app.'
node_status="$(tailscale status --json)"
name="$(pick "(v.Self?.DNSName??'').replace(/\\.$/,'')" <<<"$node_status")"
certs="$(pick "(v.CertDomains??[]).join(' ')" <<<"$node_status")"
[ -n "$name" ] || stop 'This machine has no name on the tailnet. Turn on MagicDNS: https://login.tailscale.com/admin/dns'
url="https://$name"
serving="$(tailscale serve status --json)"
taken="$(pick "Object.entries(v.Web??{}).filter(([at])=>at.endsWith(':443')).flatMap(([,web])=>Object.entries(web.Handlers??{}).map(([path,to])=>path+' -> '+(to.Proxy??to.Path??to.Text??'?'))).join(', ')" <<<"$serving")"

if [ "$what" = status ]; then
  echo "Address:          $url"
  echo "Certificates on:  $([ -n "$certs" ] && echo yes || echo 'no (https://login.tailscale.com/admin/dns, HTTPS Certificates)')"
  echo "Served on 443:    ${taken:-nothing}"
  exit 0
fi

if [ "$what" = off ]; then
  [ -n "$taken" ] || stop 'Nothing is served on port 443, so there is nothing to undo.'
  [ "$taken" = "/ -> $app" ] || stop "Port 443 serves something else ($taken). Not touching it."
  printf '%s\n' 'This will:' "  1. run: tailscale serve --https=443 off    ($url stops answering)" '  2. tell the app to stop offering that address' \
    "The old address keeps working. Settings and drafts made at $url stay in that browser and are not carried back."
  ask 'Go on?'
  tailscale serve --https=443 off
  tell_app '{"url":null}' || echo "Could not tell the app. Old pages may still offer $url."
  echo 'Done.'
  exit 0
fi

[ -n "$certs" ] || stop 'HTTPS certificates are off for this tailnet. Turn them on once: https://login.tailscale.com/admin/dns, "HTTPS Certificates", then run this again.' \
  'Good to know: certificates are public, so the names of this machine and the tailnet appear in a public log. The app itself stays reachable only from the tailnet.'
[ -z "$taken" ] || [ "$taken" = "/ -> $app" ] || stop "Port 443 already serves something else here: $taken. Not touching it."
curl -fsS -m 10 "$app/api/https-address" >/dev/null 2>&1 || stop "The app does not answer on $app. Deploy a version that has server/loopback.ts first (scripts/deploy.sh)."
curl -fsS -m 10 -o /dev/null -H "Host: $name" "$app/" 2>/dev/null || stop "The app refuses the name $name. Add .ts.net to PR_REVIEW_ALLOWED_HOSTS in the pr-review service and restart it."

printf '%s\n' 'This will:' "  1. run: tailscale serve --bg --https=443 $app" "     The app answers at $url, only inside the tailnet. It stays on after a reboot." \
  "  2. open $url once, which makes the certificate (up to a minute)" '  3. tell the app its new address, so pages at the old address offer to move there with their settings' \
  'The old address keeps working. The app is not restarted. Undo: scripts/https.sh off'
ask 'Go on?'
tailscale serve --bg --https=443 "$app" || stop 'tailscale refused. If it asks for rights, run once: sudo tailscale set --operator=$USER, then run this again.'
curl -fsS -m 90 "$url/api/https-address" >/dev/null || stop "$url does not answer yet. Look at: tailscale serve status. Undo: scripts/https.sh off"
tell_app "{\"url\":\"$url\"}"
echo "Done: $url"
echo "The Mac app: PR_REVIEW_SERVER_URL=$url ./macos/install-app.sh on the Mac."
