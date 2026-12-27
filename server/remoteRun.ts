import { shellQuote } from './vm.ts'

const RUNS_FOLDER = '"$HOME/pr-review-runs"'
const KEEP_DAYS = 7
// Linux has a boot id file; macOS (anchor-mac) has no /proc, so its boot time stands in.
export const BOOT_ID_COMMAND = '$(cat /proc/sys/kernel/random/boot_id 2>/dev/null || sysctl -n kern.boottime 2>/dev/null)'

export const KEEP_ALIVE_OPTIONS = ['-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=4']
export const SSH_CONNECTION_FAILED = 255
export const NEVER_STARTED = 3
export const CUT_OFF_BY_RESTART = 4
export const MAX_CONTINUES = 2

export const CONTINUE_TEXT =
  'The machine you run on restarted while you were working on the task below, so your work was cut off. First check what you already did (git status and log, commits already pushed, comments or messages already sent) so that nothing is done or sent twice. Then finish the task and give the final answer in the format the task asks for.\n\n--- The task ---'

const outputOf = (runId: string) => `out=${RUNS_FOLDER}/${runId}`

// GNU tail (Linux) stops by itself when the process ends; BSD tail (macOS) has no --pid, so a loop waits for the process instead.
export const followCommand = (fromLine: number, pid: string) =>
  [
    `following=${pid}`,
    `if tail --version >/dev/null 2>&1; then tail -n +${fromLine} -f --pid=$following "$out.jsonl"`,
    `else tail -n +${fromLine} -f "$out.jsonl" & follower=$!; while kill -0 $following 2>/dev/null; do sleep 1; done; sleep 1; kill $follower 2>/dev/null; wait $follower 2>/dev/null; fi`,
    `cat "$out.err" >&2; exit "$(cat "$out.exit" 2>/dev/null || echo 1)"`,
  ].join('; ')

const follow = followCommand

const inBackground = (command: string, prompt: string, output: string) =>
  `( trap '' HUP; ${command} < "${prompt}" ${output} "$out.jsonl" 2> "$out.err"; echo $? > "$out.exit" ) > /dev/null 2>&1 &`

export const detachedStartCommand = (runId: string, directory: string, claudeCommand: string) =>
  [
    `mkdir -p ${RUNS_FOLDER}`,
    `find ${RUNS_FOLDER} -type f -mtime +${KEEP_DAYS} -delete 2>/dev/null`,
    outputOf(runId),
    'cat > "$out.prompt"',
    ': > "$out.jsonl"',
    `printf '%s\\n' ${shellQuote(`cd ${shellQuote(directory)} || exit 1`)} ${shellQuote(`exec ${claudeCommand}`)} > "$out.run"`,
    `echo "${BOOT_ID_COMMAND}" > "$out.boot"`,
    `cd ${shellQuote(directory)} || exit 1`,
    inBackground(claudeCommand, '$out.prompt', '>'),
    'echo $! > "$out.pid"',
    follow(1, '$!'),
  ].join('\n')

// A run is cut off when the machine restarted under it: no exit code was written and the machine has booted since the run started.
// The process id alone cannot tell, because after a restart another process may have the same id.
export const reattachCommand = (runId: string, linesReceived: number) =>
  [
    outputOf(runId),
    `[ -f "$out.pid" ] || { echo "Claude did not start on the machine: the app was probably restarted while it was starting. Run it again." >&2; exit ${NEVER_STARTED}; }`,
    `if [ ! -f "$out.exit" ] && [ -f "$out.boot" ] && [ "$(cat "$out.boot")" != "${BOOT_ID_COMMAND}" ]; then echo "The machine restarted while Claude was working." >&2; exit ${CUT_OFF_BY_RESTART}; fi`,
    follow(linesReceived + 1, '"$(cat "$out.pid")"'),
  ].join('\n')

// On the machine of the app itself: the shell of the run leads a process group, so what Claude started ends with it. Its process id may belong
// to somebody else by now, so the run's own id must be on its command line.
export const stopHereCommand = (runId: string, sessionId: string) =>
  [
    outputOf(runId),
    'first="$(cat "$out.pid" 2>/dev/null)"',
    `case "$(ps -ww -o command= -p "\${first:-0}" 2>/dev/null)" in *${runId}*) group="$(ps -o pgid= -p "$first" | tr -d ' ')"; [ -z "$group" ] || kill -TERM -- "-$group";; esac`,
    `pkill -f ${shellQuote(sessionId)} || true`,
  ].join('\n')

export const continueCommand = (runId: string, linesReceived: number) =>
  [
    outputOf(runId),
    `[ -f "$out.run" ] && [ -f "$out.prompt" ] || { echo "The machine restarted while Claude was working, and this run cannot be continued by itself. Run it again: Claude still knows what it already did." >&2; exit 1; }`,
    'continued="$(cat "$out.continued" 2>/dev/null || echo 0)"',
    `[ "$continued" -lt ${MAX_CONTINUES} ] || { echo "The machine restarted ${MAX_CONTINUES + 1} times while Claude was working on this, so it was not continued again. Run it again: Claude still knows what it already did." >&2; exit 1; }`,
    'echo $((continued + 1)) > "$out.continued"',
    `{ printf '%s\\n\\n' ${shellQuote(CONTINUE_TEXT)}; cat "$out.prompt"; } > "$out.again"`,
    'echo >> "$out.jsonl"',
    `echo "${BOOT_ID_COMMAND}" > "$out.boot"`,
    inBackground('bash "$out.run"', '$out.again', '>>'),
    'echo $! > "$out.pid"',
    follow(linesReceived + 1, '$!'),
  ].join('\n')
