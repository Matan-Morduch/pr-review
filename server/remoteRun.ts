import { shellQuote } from './vm.ts'

const RUNS_FOLDER = '"$HOME/pr-review-runs"'
const KEEP_DAYS = 7

export const KEEP_ALIVE_OPTIONS = ['-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=4']
export const SSH_CONNECTION_FAILED = 255
export const NEVER_STARTED = 3

const outputOf = (runId: string) => `out=${RUNS_FOLDER}/${runId}`

const follow = (fromLine: number, pid: string) =>
  `tail -n +${fromLine} -f --pid=${pid} "$out.jsonl"; cat "$out.err" >&2; exit "$(cat "$out.exit" 2>/dev/null || echo 1)"`

export const detachedStartCommand = (runId: string, directory: string, claudeCommand: string) =>
  [
    `mkdir -p ${RUNS_FOLDER}`,
    `find ${RUNS_FOLDER} -type f -mtime +${KEEP_DAYS} -delete 2>/dev/null`,
    outputOf(runId),
    'cat > "$out.prompt"',
    ': > "$out.jsonl"',
    `cd ${shellQuote(directory)} || exit 1`,
    `( trap '' HUP; ${claudeCommand} < "$out.prompt" > "$out.jsonl" 2> "$out.err"; echo $? > "$out.exit" ) > /dev/null 2>&1 &`,
    'echo $! > "$out.pid"',
    follow(1, '$!'),
  ].join('\n')

export const reattachCommand = (runId: string, linesReceived: number) =>
  [
    outputOf(runId),
    `[ -f "$out.pid" ] || { echo "Claude was never started on the VM for this run." >&2; exit ${NEVER_STARTED}; }`,
    follow(linesReceived + 1, '"$(cat "$out.pid")"'),
  ].join('\n')
