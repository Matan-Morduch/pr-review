"""Prints CLEAR when a restart of the app loses no Claude run, else one line per run it would lose.

A run on a machine (dev-vm) is detached from the app: it keeps working through a restart and the app
follows it again afterwards. Only a run on the app server itself is lost.

The app runs on homebox; set PR_REVIEW_URL to ask another server."""
import json, os, sys, urllib.request

url = os.environ.get('PR_REVIEW_URL', 'http://homebox:5199')
try:
    runs = json.load(urllib.request.urlopen(url + '/api/runs/active', timeout=15))['runs']
except Exception as error:
    print(f'UNKNOWN: could not ask {url}: {error}')
    sys.exit(1)
lost = [run for run in runs if not run['survivesRestart']]
for run in runs:
    if run['survivesRestart']:
        print(run['key'], run['kind'], 'running since', run['startedAt'], '(keeps working through a restart)', file=sys.stderr)
if not lost:
    print('CLEAR')
for run in lost:
    print(run['key'], run['kind'], 'running since', run['startedAt'], '(lost by a restart)')
