"""Prints CLEAR when the running app has no Claude run in progress, else one line per run.

The app runs on homebox; set PR_REVIEW_URL to ask another server."""
import json, os, sys, urllib.request

url = os.environ.get('PR_REVIEW_URL', 'http://homebox:5199')
try:
    runs = json.load(urllib.request.urlopen(url + '/api/runs/active', timeout=15))['runs']
except Exception as error:
    print(f'UNKNOWN: could not ask {url}: {error}')
    sys.exit(1)
if not runs:
    print('CLEAR')
for run in runs:
    print(run['key'], run['kind'], 'running since', run['startedAt'], '' if run['survivesRestart'] else '(lost by a restart)')
