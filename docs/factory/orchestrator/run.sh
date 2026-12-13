#!/bin/bash
# Keeps the Software Factory orchestrator running until ~/factory/DONE exists.
cd "$HOME/factory" || exit 1
export PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"
mkdir -p logs
n=$(ls logs/run-*.jsonl 2>/dev/null | wc -l)
fast=0
while [ ! -f DONE ]; do
  n=$((n+1)); start=$(date +%s)
  echo "=== run $n start $(date -Is)" >> logs/runs.log
  ( cd "$HOME/factory/pr-review" && git pull -q --ff-only ) >> logs/runs.log 2>&1
  claude -p "$(cat PROMPT.txt)" --model claude-opus-5-5 --permission-mode auto \
    --output-format stream-json --verbose > "logs/run-$n.jsonl" 2> "logs/run-$n.err"
  rc=$?; dur=$(( $(date +%s) - start ))
  echo "=== run $n end rc=$rc after ${dur}s $(date -Is)" >> logs/runs.log
  if [ "$dur" -lt 180 ]; then fast=$((fast+1)); else fast=0; fi
  if [ "$fast" -ge 3 ]; then echo "three short runs in a row, waiting 30 min" >> logs/runs.log; sleep 1800; fast=0; else sleep 20; fi
done
echo "=== DONE $(date -Is)" >> logs/runs.log
