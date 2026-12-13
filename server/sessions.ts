import { allMachines, machineLoads } from './machines.ts'
import { githubToken } from './store.ts'
import { COMMON, runRemoteNode } from './vm.ts'
import type { MachineLoad } from '../src/hub/machinePick.ts'
import { machinesText, type OpenedSession, placeSession, type SessionRequest } from '../src/work/sessions.ts'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const LOADS_WAIT_MS = 8_000
const OPEN_TIMEOUT_MS = 240_000
const SESSION_MEMORY = 4 * 1024 ** 3

const OPEN_SCRIPT = String.raw`${COMMON}
const herdrPath = (() => { try { return execFileSync('bash', ['-lc', 'command -v herdr'], { encoding: 'utf8' }).trim() } catch { return '' } })()
if (!herdrPath) { finish({ error: 'herdr is not installed' }); process.exit(0) }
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
  if (git(root, 'fetch', 'origin', INPUT.base) === null) { finish({ error: 'the branch ' + INPUT.base + ' is not on GitHub; push it first' }); process.exit(0) }
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const created = herdr('worktree', 'create', '--cwd', root, '--branch', INPUT.branch, '--base', 'origin/' + INPUT.base, '--path', target, '--label', INPUT.name, '--no-focus')
  const workspace = created.workspace.workspace_id
  const pane = (herdr('pane', 'list', '--workspace', workspace).panes || [])[0]
  if (!pane) { finish({ error: 'herdr opened no pane for the worktree' }); process.exit(0) }
  herdr('agent', 'start', INPUT.name, '--kind', 'claude', '--pane', pane.pane_id, '--timeout', '90000', '--', '--permission-mode', 'auto')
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

export const machinesPrompt = async (opened: readonly OpenedSession[], here: string): Promise<string> => {
  const [loads, machines] = await Promise.all([currentLoads(), allMachines()])
  return machinesText(loads, machines, opened, here)
}

export const openSessions = async (requests: readonly SessionRequest[]): Promise<OpenedSession[]> => {
  if (requests.length === 0) return []
  const machines = await allMachines()
  const loads = await machineLoads(REPO, true).then((found) => found.loads)
  const opened: OpenedSession[] = []
  for (const request of requests) {
    const at = new Date().toISOString()
    const place = placeSession(request.machine, loads, machines)
    const machine = machines.find((known) => known.id === place.machine)
    if (!machine) {
      opened.push({ name: request.name, machine: request.machine, branch: request.branch, at, error: 'no machine has herdr running and room for a new session' })
      continue
    }
    const result = await runRemoteNode<{ path?: string; error?: string }>(OPEN_SCRIPT, { repo: REPO, ...request }, machine.host, OPEN_TIMEOUT_MS).catch((error: unknown) => ({ error: error instanceof Error ? error.message.split('\n')[0].slice(0, 200) : 'ssh failed' }))
    opened.push({ name: request.name, machine: machine.id, branch: request.branch, at, ...(result.error ? { error: result.error } : {}), ...(place.moved ? { moved: place.moved } : {}) })
    const load = loads.find((known) => known.id === machine.id)
    if (load && !result.error) Object.assign(load, { sessions: load.sessions + 1, freeMemBytes: Math.max(0, load.freeMemBytes - SESSION_MEMORY) })
  }
  return opened
}

export const branchPr = async (branch: string): Promise<number | null> => {
  const [owner] = REPO.split('/')
  const response = await fetch(`https://api.github.com/repos/${REPO}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`, {
    headers: { Authorization: `Bearer ${await githubToken()}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'pr-review-local' },
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for the pull requests of ${branch}`)
  const pulls = (await response.json()) as { number?: unknown }[]
  return typeof pulls[0]?.number === 'number' ? pulls[0].number : null
}
