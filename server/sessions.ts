import { allMachines, type Machine, machineLoads } from './machines.ts'
import { githubToken } from './store.ts'
import { COMMON, runRemoteNode } from './vm.ts'
import { denyRules, policyIsOn, policyOf } from '../src/lib/runPolicy.ts'
import type { MachineLoad } from '../src/hub/machinePick.ts'
import { type LineFacts, machinesLine, machinesText, type OpenedSession, type SessionRequest } from '../src/work/sessions.ts'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const LOADS_WAIT_MS = 8_000
const OPEN_TIMEOUT_MS = 240_000

export const OPEN_SCRIPT = String.raw`${COMMON}
const herdrPath = (() => { try { return execFileSync('bash', ['-lc', 'command -v herdr'], { encoding: 'utf8' }).trim() } catch { return '' } })()
if (!herdrPath) { finish({ error: 'herdr is not installed' }); process.exit(0) }
const READY_MS = 60000
const herdr = (...args) => {
  try { return JSON.parse(execFileSync(herdrPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 })).result }
  catch (error) { throw new Error(String(error.stderr || error.message).trim().slice(0, 300)) }
}
const root = roots.find(matchesRepo)
if (!root) { finish({ error: 'no clone of ' + INPUT.repo }); process.exit(0) }
try {
  const live = herdr('agent', 'list').agents || []
  if (live.some((agent) => agent.name === INPUT.name)) { finish({ error: 'an agent named ' + INPUT.name + ' already runs there' }); process.exit(0) }
  const target = path.join(home, 'pr-review-work', 'sessions', INPUT.name)
  if (fs.existsSync(target)) { finish({ error: 'the folder for ' + INPUT.name + ' already exists there; use another name' }); process.exit(0) }
  if (git(root, 'fetch', 'origin', '+refs/heads/' + INPUT.base + ':refs/remotes/origin/' + INPUT.base) === null) { finish({ error: 'the branch ' + INPUT.base + ' is not on GitHub; push it first' }); process.exit(0) }
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const created = herdr('worktree', 'create', '--cwd', root, '--branch', INPUT.branch, '--base', 'origin/' + INPUT.base, '--path', target, '--label', INPUT.name, '--no-focus')
  const workspace = created.workspace.workspace_id
  const pane = (herdr('pane', 'list', '--workspace', workspace).panes || [])[0]
  if (!pane) { finish({ error: 'herdr opened no pane for the worktree' }); process.exit(0) }
  const settings = path.join(home, 'pr-review-work', 'policies', INPUT.name + '.json')
  const words = path.join(home, 'pr-review-work', 'first-words', INPUT.name + '.txt')
  fs.rmSync(words, { force: true })
  const giveUp = (why) => {
    try {
      const info = herdr('pane', 'process-info', '--pane', pane.pane_id).process_info
      for (const proc of info.foreground_processes || []) if (proc.pid !== info.shell_pid) try { process.kill(proc.pid, 'SIGKILL') } catch {}
    } catch {}
    try { herdr('workspace', 'close', workspace) } catch {}
    git(root, 'worktree', 'remove', '--force', target)
    git(root, 'branch', '-D', INPUT.branch)
    finish({ error: why })
  }
  // A folder Claude does not know yet: it asks before it takes a task. The session stays open, you answer on the page, and the task follows from this file.
  const waitsForTrust = () => {
    let screen = ''
    try { screen = execFileSync(herdrPath, ['pane', 'read', pane.pane_id], { encoding: 'utf8', timeout: 20000 }) } catch {}
    if (!/trust this folder/i.test(screen)) return false
    fs.mkdirSync(path.dirname(words), { recursive: true })
    fs.writeFileSync(words, INPUT.prompt)
    finish({ path: target })
    return true
  }
  try {
    if (INPUT.deny.length > 0) {
      fs.mkdirSync(path.dirname(settings), { recursive: true })
      fs.writeFileSync(settings, JSON.stringify({ permissions: { deny: INPUT.deny } }, null, 1))
    }
    herdr('agent', 'start', INPUT.name, '--kind', 'claude', '--pane', pane.pane_id, '--timeout', '90000', '--', '--permission-mode', 'auto', ...(INPUT.deny.length > 0 ? ['--settings', settings] : []))
  }
  catch (error) { if (!waitsForTrust()) giveUp('Claude did not start in herdr: ' + String(error.message || error).slice(0, 150)); process.exit(0) }
  let ready = false
  try { herdr('pane', 'wait-output', pane.pane_id, '--match', 'auto mode on', '--timeout', String(READY_MS)); ready = true } catch {}
  if (!ready) {
    if (!waitsForTrust()) giveUp('Claude did not finish starting within ' + READY_MS / 1000 + ' s, so nothing was sent to it and the session was removed. On a Mac this usually means macOS keeps the program that runs Claude (herdr) out of a protected folder such as Desktop: give it Full Disk Access in System Settings, Privacy & Security.')
    process.exit(0)
  }
  herdr('agent', 'prompt', INPUT.name, INPUT.prompt)
  finish({ path: target })
} catch (error) { finish({ error: String(error.message || error).slice(0, 300) }) }
`

const withTimeout = <T>(work: Promise<T>, ms: number, fallback: T): Promise<T> => Promise.race([work, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))])

const currentLoads = (): Promise<MachineLoad[]> =>
  withTimeout(
    machineLoads(REPO, false).then((found) => found.loads),
    LOADS_WAIT_MS,
    [],
  ).catch(() => [])

export const machinesPrompt = async (opened: readonly OpenedSession[], here: string, line: LineFacts, full = true): Promise<string> => {
  const [loads, machines] = await Promise.all([currentLoads(), allMachines()])
  return full ? machinesText(loads, machines, opened, here, line) : machinesLine(loads, machines, here, line)
}

const whenOpened: ((machine: string) => void)[] = []
export const onSessionOpened = (listener: (machine: string) => void) => void whenOpened.push(listener)

// One at a time on each machine: they share one clone.
const lines = new Map<string, Promise<unknown>>()
const inLineOn = <T>(host: string, work: () => Promise<T>): Promise<T> => {
  const next = (lines.get(host) ?? Promise.resolve()).then(work)
  lines.set(host, next.catch(() => undefined))
  return next
}

// `prepare` brings the files the session needs there. `lost`: the machine did not answer, so nobody knows whether it opened.
export const openOn = (request: SessionRequest, machine: Machine, prepare: () => Promise<unknown>): Promise<{ error?: string; lost?: boolean }> =>
  inLineOn(machine.host, async () => {
    await prepare().catch((error: unknown) => console.error(`[pr-review] could not prepare ${machine.name} for ${request.name}`, error))
    const opened = await runRemoteNode<{ path?: string; error?: string; lost?: boolean }>(OPEN_SCRIPT, { repo: REPO, ...request, deny: policyIsOn(process.env.PR_REVIEW_RUN_POLICY) ? denyRules(policyOf('herdr-session')) : [] }, machine.host, OPEN_TIMEOUT_MS).catch((error: unknown) => ({ error: error instanceof Error ? error.message.split('\n')[0].slice(0, 200) : 'ssh failed', lost: true }))
    // Also when the answer got lost: it may be there.
    if (!opened.error || opened.lost) whenOpened.forEach((listener) => listener(machine.id))
    return opened
  })

export const branchPr = async (branch: string): Promise<number | null> => {
  const [owner] = REPO.split('/')
  const response = await fetch(`https://api.github.com/repos/${REPO}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`, {
    headers: { Authorization: `Bearer ${await githubToken()}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'pr-review-local' },
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for the pull requests of ${branch}`)
  const pulls = (await response.json()) as { number?: unknown }[]
  return typeof pulls[0]?.number === 'number' ? pulls[0].number : null
}
