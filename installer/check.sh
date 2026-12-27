#!/bin/bash
# Checks what the app needs on one machine, and says in plain words how to get what is missing.
#   check.sh all|node <what to call this machine> [ssh name]      The ssh name is given when it runs on another machine.
# Exit 0: all there. Exit 1: something is missing, and it was said.
# Over ssh this file is the input of bash, so all of it is read before a tool here can read from the same input.
main() {
need="${1:-all}"; here="${2:-this computer}"; remote="${3:-}"
repo='anchor-g/mono'
missing=0
on() { if [ -n "$remote" ]; then echo "    ssh -t $remote $1"; else echo "    $1"; fi; }
say() { missing=1; echo "✗ $1"; shift; for line in "$@"; do echo "$line"; done; echo; }
mac() { [ "$(uname -s)" = Darwin ]; }

if [ "$need" = all ]; then
  # On a Mac without the command line tools, git is only a stand-in that opens a window.
  if mac && ! xcode-select -p >/dev/null 2>&1; then
    say "Git is missing on $here." '  Install the Apple command line tools:' "$(on 'xcode-select --install')"
  elif ! command -v git >/dev/null 2>&1; then
    say "Git is missing on $here." '  Install it:' "$(on 'sudo apt install git')"
  fi
fi

version="$(node -p process.versions.node 2>/dev/null || true)"
major="${version%%.*}"; rest="${version#*.}"; minor="${rest%%.*}"
if [ -z "$version" ]; then
  if mac; then
    say "Node is missing on $here." '  Install it:' "$(on 'brew install node')" '  or take the installer from https://nodejs.org'
  else
    say "Node is missing on $here." '  Install version 22.12 or newer: https://nodejs.org/en/download'
  fi
elif [ "$major" -lt 22 ] || { [ "$major" = 22 ] && [ "$minor" -lt 12 ]; }; then
  say "Node on $here is version $version. The app needs 22.12 or newer." '  Get a newer one from https://nodejs.org, or with the tool you installed Node with.'
fi

if [ "$need" = all ]; then
  if [ -n "$version" ] && ! command -v npm >/dev/null 2>&1; then
    say "npm is missing on $here. It normally comes with Node." '  Install Node again from https://nodejs.org'
  fi
  # The app runs on its own, not in your terminal, so a token that only this terminal has does not help it.
  bare() { env -u GH_TOKEN -u GITHUB_TOKEN gh "$@"; }
  if ! command -v gh >/dev/null 2>&1; then
    if mac; then say "The GitHub tool (gh) is missing on $here." '  Install it, then sign in:' "$(on 'brew install gh')" "$(on 'gh auth login')"
    else say "The GitHub tool (gh) is missing on $here." '  Install it from https://cli.github.com, then sign in:' "$(on 'gh auth login')"; fi
  elif ! bare auth token >/dev/null 2>&1; then
    if [ -n "${GH_TOKEN:-}${GITHUB_TOKEN:-}" ]; then
      say "The GitHub login on $here is only a token in your terminal settings. The app cannot see that one." '  Sign in with gh:' "$(on 'env -u GH_TOKEN -u GITHUB_TOKEN gh auth login')"
    else say "You are not signed in to GitHub on $here." '  Sign in:' "$(on 'gh auth login')"; fi
  elif ! answer="$(bare api "repos/$repo" --silent 2>&1)"; then
    case "$answer" in
      *404*|*403*) say "Your GitHub login on $here cannot read $repo." '  Ask for access to it, or sign in with your work account:' "$(on 'gh auth login')";;
      *401*) say "Your GitHub login on $here is not valid any more." '  Sign in again:' "$(on 'gh auth login')";;
      *) say "GitHub does not answer on $here." '  Check the internet connection there.';;
    esac
  fi
fi

if [ $missing = 1 ]; then echo 'Then run the same command again.'; exit 1; fi
if [ "$need" = all ] && [ -z "$remote" ]; then echo "✓ Git, Node $major and the GitHub login are here"; fi
exit 0
}
main "$@" </dev/null
