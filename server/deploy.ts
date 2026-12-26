import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { parseDeploy, parseDryRun } from '../src/deploy/changelog.ts'
import {
  afterDeployed,
  afterRemote,
  deployCount,
  type DeployRecord,
  deployRequestFrom,
  type DeploySettings,
  leftAsItWas,
  type DeployStore,
  type DeployView,
  MAX_DEPLOYS,
  readDeployStore,
  sameList,
  withYours,
  yoursOf,
  wouldFail,
  type YoursProject,
} from '../src/deploy/deployState.ts'
import { currentActor } from './actor.ts'
import { type CheckoutState, type RemoteAnswer, type RemoteRun, runDeployScript } from './deployRemote.ts'
import { type SetupHooks, setupRoute } from './deploySetup.ts'
import { shownHub } from './hub.ts'
import { allMachines, type Machine } from './machines.ts'
import { serialized } from './serialized.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { registerTimer } from './timers.ts'
import { bump } from './topics.ts'
import { knownStatus, vmStatus } from './vm.ts'

const FILE = path.join(DATA_DIR, 'deploy.json')
const REPO = (process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono').toLowerCase()
const SANDBOX = process.env.PR_REVIEW_SANDBOX ?? null
const DRY_TIMEOUT_MS = 12 * 60_000
const DEPLOY_TIMEOUT_MS = 40 * 60_000
const EVERY_MS = 15 * 60_000
const KEPT_OUTPUT = 20_000

const read = async (): Promise<DeployStore> => readDeployStore(await readJson(FILE))
const change = (work: (store: DeployStore) => DeployStore): Promise<DeployStore> =>
  serialized(FILE, async () => {
    const next = work(await read())
    await writeJson(FILE, next)
    return next
  })

interface Running {
  kind: 'dry' | 'deploy'
  force: boolean
  startedAt: string
  step: string
  output: string
}

// One dry run or deploy at a time, in this app; the deploy machine holds a lock of its own as well.
let running: Running | null = null

const startRunning = (kind: Running['kind'], force: boolean, step: string): Running => {
  if (running) throw new HttpError(409, running.kind === 'deploy' ? 'A deploy is running. Wait until it is done.' : 'The app is checking what waits for production. Try again in a minute.')
  running = { kind, force, startedAt: new Date().toISOString(), step, output: '' }
  bump('deploy')
  return running
}

const stopRunning = () => {
  running = null
  bump('deploy')
  bump('deploy-output')
}

const projectsNow = async (): Promise<YoursProject[]> => {
  try {
    return (await shownHub()).projects
  } catch {
    return []
  }
}

const machineOf = (machines: readonly Machine[], settings: DeploySettings): Machine | null => machines.find((machine) => machine.name.toLowerCase() === settings.machine.toLowerCase() || machine.id === settings.machine.toLowerCase()) ?? null

const sandboxProblem = (settings: DeploySettings): string | null => (SANDBOX && !settings.path.startsWith(`${path.resolve(SANDBOX)}/`) ? 'In the sandbox the anchor-deployment folder must be inside the sandbox folder' : null)

const targetOf = async (): Promise<{ settings: DeploySettings; machine: Machine }> => {
  const { settings } = await read()
  if (!settings) throw new HttpError(409, 'Deploy is not set up yet')
  const machine = machineOf(await allMachines(), settings)
  if (!machine) throw new HttpError(409, `No machine named ${settings.machine}. Set up Deploy again.`)
  const wrong = sandboxProblem(settings)
  if (wrong) throw new HttpError(409, wrong)
  return { settings, machine }
}

const requireOnline = async (machine: Machine) => {
  const status = await vmStatus(true, machine.host)
  if (status.state !== 'ok') throw new HttpError(503, `${machine.name} is offline. Turn it on and try again. (${status.detail || status.state})`)
}

const notExact = (state: CheckoutState | undefined): string | null => {
  if (!state) return null
  if (state.branch !== 'production') return `After it ran, anchor-deployment was on ${state.branch ?? 'no branch'}, not on production`
  if (state.changed === null || state.changed.length > 0) return `After it ran, anchor-deployment had changes that are not committed: ${(state.changed ?? ['?']).join(', ')}`
  if (state.head !== state.upstream) return 'After it ran, anchor-deployment was not the same as production on GitHub'
  return null
}

const problemOf = (run: RemoteRun): string | null => run.error ?? run.answer?.refused ?? notExact(run.answer?.after)

const SHELL = SANDBOX ? 'none' : 'login-zsh'

const follow = (now: Running) => (output: string) => {
  now.output = output
  bump('deploy-output')
}

const dryRunOn = async (machine: Machine, settings: DeploySettings, by: string, force: boolean, now: Running, before = ''): Promise<DeployStore> => {
  const store = await read()
  const run = await runDeployScript({ dir: settings.path, mode: 'dry', message: '', force, check: store.watched.map((entry) => entry.sha), shell: SHELL }, machine.host, (output) => follow(now)(before + output), DRY_TIMEOUT_MS)
  now.output = before + run.output
  const problem = problemOf(run)
  const projects = await projectsNow()
  const answer: RemoteAnswer = run.answer ?? {}
  return change((current) =>
    afterRemote(current, { at: new Date().toISOString(), by, force, dry: problem === null ? parseDryRun(run.output) : null, problem, freeze: answer.freeze ?? null, checks: answer.checks ?? {}, projects, repo: REPO, ready: answer.ready }),
  )
}

export const refreshNow = async (by: string, force: boolean): Promise<void> => {
  const { settings, machine } = await targetOf()
  const now = startRunning('dry', force, 'Reading the list')
  try {
    await requireOnline(machine)
  } catch (error) {
    stopRunning()
    throw error
  }
  void dryRunOn(machine, settings, by, force, now)
    .catch((error: unknown) => console.error('[pr-review] the deploy dry run failed', error))
    .finally(stopRunning)
}

const finishDeploy = (id: string, patch: Partial<DeployRecord>, output: string) =>
  change((store) => ({ ...store, deploys: store.deploys.map((record) => (record.id === id ? { ...record, ...patch, endedAt: new Date().toISOString(), output: output.slice(-KEPT_OUTPUT) } : record)) }))

const listChanged = (store: DeployStore, force: boolean, commits: readonly string[]): string | null => {
  const last = store.last
  if (!last || last.outcome === 'failed') return `The last check before the deploy failed: ${last?.reason ?? 'no answer'}`
  if (last.outcome === 'frozen') return 'Deploy freeze is on'
  if (last.outcome === 'nothing') return 'There is nothing to deploy any more'
  const list = force ? store.forceList : store.list
  if (!list || list.at !== last.at || !sameList(list.commits, commits)) return `The list changed: it now has ${list?.commits.length ?? 0} commits. Look at it again, then deploy that list.`
  return null
}

const deployOn = async (id: string, machine: Machine, settings: DeploySettings, request: { message: string; force: boolean; commits: string[] }, now: Running) => {
  const checked = await dryRunOn(machine, settings, currentActor(), request.force, now, '— Checking the list again —\n')
  const changed = listChanged(checked, request.force, request.commits) ?? wouldFail(checked)
  if (changed) return finishDeploy(id, { result: 'stopped', reason: changed, untouched: true }, now.output)
  now.step = 'Deploying'
  const before = `${now.output}\n— Deploying —\n`
  const run = await runDeployScript({ dir: settings.path, mode: 'deploy', message: request.message, force: request.force, check: [...checked.watched.map((entry) => entry.sha), ...request.commits], shell: SHELL }, machine.host, (output) => follow(now)(before + output), DEPLOY_TIMEOUT_MS)
  now.output = before + run.output
  if (run.error) return finishDeploy(id, { result: 'failed', reason: `${run.error}. Look at #production-updates and at the anchor-deployment folder on ${machine.name} before you try again.` }, now.output)
  if (run.answer?.refused) return finishDeploy(id, { result: 'stopped', reason: run.answer.refused, untouched: true }, now.output)
  const result = parseDeploy(run.output)
  const after = notExact(run.answer?.after)
  const projects = await projectsNow()
  const at = new Date().toISOString()
  const deployed = (list: DeployStore['list']) => list?.commits.filter((commit) => request.commits.includes(commit.sha)) ?? []
  if (result.kind === 'deployed') await change((store) => afterDeployed(store, { at, commits: deployed(request.force ? store.forceList : store.list), checks: run.answer?.checks ?? {}, projects, repo: REPO }))
  return finishDeploy(
    id,
    {
      result: result.kind,
      reason: result.kind === 'failed' ? result.reason : result.kind === 'frozen' ? 'Deploy freeze is on' : result.kind === 'nothing' ? 'There was nothing to deploy' : null,
      untouched: result.kind !== 'deployed' && leftAsItWas(run.answer ?? {}),
      warnings: [...(result.kind === 'deployed' ? result.warnings : []), ...(after ? [after] : [])],
    },
    now.output,
  )
}

export const startDeploy = async (body: Record<string, unknown>): Promise<{ id: string }> => {
  const request = deployRequestFrom(body)
  if ('problem' in request) throw new HttpError(400, request.problem)
  const { settings, machine } = await targetOf()
  const now = startRunning('deploy', request.force, 'Checking the list again')
  try {
    const store = await read()
    if (store.freeze?.on) throw new HttpError(409, 'Deploy freeze is on')
    const notReady = wouldFail(store)
    if (notReady) throw new HttpError(409, notReady)
    const shown = request.force ? store.forceList : store.list
    if (!shown || shown.outcome !== 'pending' || !sameList(shown.commits, request.commits)) throw new HttpError(409, 'The list changed since you opened it. Look at it again.')
    await requireOnline(machine)
    const id = randomUUID()
    const record: DeployRecord = { id, startedAt: now.startedAt, endedAt: null, by: currentActor(), machine: machine.name, message: request.message, force: request.force, commits: shown.commits, result: 'running', reason: null, untouched: false, warnings: [], output: '' }
    await change((current) => ({ ...current, deploys: [record, ...current.deploys].slice(0, MAX_DEPLOYS) }))
    void deployOn(id, machine, settings, request, now)
      .catch((error: unknown) => finishDeploy(id, { result: 'failed', reason: error instanceof Error ? error.message : String(error) }, now.output))
      .catch((error: unknown) => console.error('[pr-review] the deploy record could not be saved', error))
      .finally(stopRunning)
    return { id }
  } catch (error) {
    stopRunning()
    throw error
  }
}

// A deploy that was running when the app stopped is not followed any more: say so instead of showing it as running for ever.
let closedLost: Promise<unknown> | null = null
const lostClosed = (store: DeployStore): DeployStore => ({
  ...store,
  deploys: store.deploys.map((record) => (record.result === 'running' ? { ...record, result: 'failed', endedAt: new Date().toISOString(), reason: 'The app restarted while this deploy ran. Look at #production-updates and at the anchor-deployment folder before you try again.' } : record)),
})
const closeLostDeploys = () =>
  (closedLost ??= read()
    .then((store) => (store.deploys.some((record) => record.result === 'running') && !running ? change(lostClosed) : null))
    .catch(() => undefined))

const backgroundDryRun = async () => {
  await closeLostDeploys()
  if (running) return
  const { settings } = await read()
  if (!settings) return
  const machine = machineOf(await allMachines(), settings)
  if (!machine || sandboxProblem(settings)) return
  const status = await vmStatus(true, machine.host)
  if (status.state !== 'ok' || running) return
  const now = startRunning('dry', false, 'Reading the list')
  try {
    await dryRunOn(machine, settings, 'app', false, now)
  } finally {
    stopRunning()
  }
}

registerTimer({ name: 'deploy-dry-run', label: 'Look for commits that wait for production', everyMs: EVERY_MS, safety: 'outward', run: backgroundDryRun })

const machineView = (machines: readonly Machine[], settings: DeploySettings | null) => {
  if (!settings) return { name: '', state: 'missing' as const, detail: 'Deploy is not set up yet' }
  const machine = machineOf(machines, settings)
  if (!machine) return { name: settings.machine, state: 'missing' as const, detail: `No machine named ${settings.machine} in your machines` }
  const status = knownStatus(machine.host, 60_000, () => bump('deploy'))
  return { name: machine.name, state: status === null ? ('checking' as const) : status.state === 'ok' ? ('ok' as const) : ('offline' as const), detail: status?.detail ?? '' }
}

const deployView = async (): Promise<DeployView> => {
  const [store, machines, projects] = await Promise.all([read(), allMachines(), projectsNow()])
  const shown = (list: DeployStore['list']) => (list ? { ...list, commits: withYours(list.commits, projects, REPO) } : null)
  return {
    settings: store.settings,
    machine: machineView(machines, store.settings),
    machines: machines.map((machine) => machine.name),
    problem: store.settings && sandboxProblem(store.settings),
    running: running ? { kind: running.kind, force: running.force, startedAt: running.startedAt, step: running.step } : null,
    count: deployCount(store),
    list: shown(store.list),
    forceList: shown(store.forceList),
    last: store.last,
    freeze: store.freeze,
    ready: store.ready,
    shipped: store.shipped.map((entry) => ({ ...entry, yours: yoursOf(entry, projects, REPO) })),
    deploys: store.deploys.slice(0, 10),
    repo: REPO,
  }
}

const setupHooks: SetupHooks = {
  shell: SHELL,
  busy: () => (running ? 'Something runs there now. Wait until it is done.' : null),
  wrongPath: sandboxProblem,
  save: async (settings) => {
    await change((store) => ({ ...store, settings }))
  },
}

export const deployRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  await closeLostDeploys()
  if (url.pathname === '/deploy' && method === 'GET') return deployView()
  if (url.pathname === '/deploy/output' && method === 'GET') return { running: running ? { kind: running.kind, step: running.step, startedAt: running.startedAt, output: running.output } : null }
  if (url.pathname === '/deploy/refresh' && method === 'POST') {
    await refreshNow(currentActor(), (await body()).force === true)
    return deployView()
  }
  if (url.pathname === '/deploy/run' && method === 'POST') return startDeploy(await body())
  if (url.pathname.startsWith('/deploy/setup/')) return setupRoute(method, url, body, setupHooks)
  throw new HttpError(404, 'Unknown deploy route')
}
