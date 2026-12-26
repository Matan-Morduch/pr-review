import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { type MoveGroup, type MovePart, type MovePlan, type MoveState } from '../src/factory/move/move.ts'
import { featureId, workItemId } from '../src/factory/ids.ts'
import type { HubPr } from '../src/hub/hub.ts'
import { isFinished } from '../src/hub/hubFold.ts'
import { loadSummary, recommendMachine } from '../src/hub/machinePick.ts'
import { formatPrRef, parsePrRef, type PrRef } from '../src/lib/prRef.ts'
import { emptyReview, type ReviewState } from '../src/review/types.ts'
import { titleOf } from '../src/work/work.ts'
import { activeRuns, currentRun, stopRun, UUID } from './claude.ts'
import { events } from './events.ts'
import { loadHub } from './hub.ts'
import { currentItems } from './items.ts'
import { restartJobs } from './jobs.ts'
import { allMachines, type Machine, machineIdOfPr, machineLoads, placements, placeOn } from './machines.ts'
import { END_SESSIONS_SCRIPT, IS_THERE_SCRIPT, PUSHED_SCRIPT, RESTORE_SCRIPT } from './moveScripts.ts'
import { orchestratorKey, orchestratorSession, stopOrchestrator } from './orchestrator.ts'
import { serialized } from './serialized.ts'
import { DATA_DIR, githubToken, HttpError, readJson, writeJson } from './store.ts'
import { registerTimer } from './timers.ts'
import { bump } from './topics.ts'
import { recentStatus, runRemoteNode, vmStatus } from './vm.ts'
import { listWork, moveWork, runKey, stopWork, type WorkView } from './work.ts'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const RESTORE_MS = 10 * 60_000
const KNOWN_FOR_MS = 60_000

const reviewFile = (ref: PrRef) => path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`)
const keyOf = (ref: PrRef) => formatPrRef(ref).toLowerCase()
const readReview = async (ref: PrRef): Promise<Partial<ReviewState> | null> => (await readJson(reviewFile(ref))) as Partial<ReviewState> | null

/* ---------- what is on the machine ---------- */

interface PrToMove {
  ref: PrRef
  group: string
  title: string
  branch: string
}

interface Scope {
  from: Machine
  title: string
  groups: MoveGroup[]
  prs: PrToMove[]
  // Pull requests with nothing on the machine: only where they belong changes.
  bare: { ref: PrRef; group: string }[]
  work: { item: WorkView; group: string }[]
  sessions: { name: string; branch: string; group: string }[]
  tickets: string[]
}

const branchOnGithub = async (ref: PrRef): Promise<{ branch: string; title: string } | null> => {
  const response = await fetch(`https://api.github.com/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}`, { headers: { Authorization: `Bearer ${await githubToken()}`, Accept: 'application/vnd.github+json' } })
  if (!response.ok) return null
  const pr = (await response.json()) as { title: string; head: { ref: string } }
  return { branch: pr.head.ref, title: pr.title }
}

const refOf = (pr: Pick<HubPr, 'repo' | 'number'>): PrRef => {
  const [owner, repo] = pr.repo.split('/')
  return { owner, repo, number: pr.number }
}

const requireMachine = async (id: string): Promise<Machine> => {
  const machine = (await allMachines()).find((candidate) => candidate.id === id)
  if (!machine) throw new HttpError(404, 'Unknown machine')
  return machine
}

// `of` is machine:<id>, pr:<owner/repo#n> or item:<item id>.
const scopeOf = async (of: string): Promise<Scope> => {
  const [stored, { projects }, { items }] = await Promise.all([placements(), loadHub(false), listWork()])
  const split = of.indexOf(':')
  const [area, name] = [of.slice(0, split), of.slice(split + 1)]
  const machineOfTicket = (ticket: string) => stored.projects[ticket] ?? stored.machines[0].id
  const collect = async (from: Machine, title: string, wants: { ticket?: (ticket: string) => boolean; item?: (item: WorkView) => boolean; pr?: (ref: PrRef) => boolean }): Promise<Scope> => {
    const scope: Scope = { from, title, groups: [], prs: [], bare: [], work: [], sessions: [], tickets: [] }
    const group = (id: string, text: string) => {
      if (!scope.groups.some((known) => known.id === id)) scope.groups.push({ id, title: text })
      return id
    }
    for (const project of projects.filter((candidate) => !isFinished(candidate))) {
      const isOurs = wants.ticket?.(project.ticket) === true && machineOfTicket(project.ticket) === from.id
      const text = `${project.ticket} ${project.title === project.ticket ? '' : project.title}`.trim()
      if (isOurs) scope.tickets.push(group(featureId(project.ticket), text).slice('feature:'.length))
      for (const pr of project.prs.filter((candidate) => candidate.state === 'open')) {
        const ref = refOf(pr)
        if (machineIdOfPr(stored, ref) !== from.id || !(wants.pr?.(ref) || wants.ticket?.(project.ticket))) continue
        if ((await readReview(ref))?.target) scope.prs.push({ ref, group: group(featureId(project.ticket), text), title: pr.title.replace(/\s*\[[A-Z][A-Z0-9]*-\d+\]\s*$/, ''), branch: pr.headRef })
        else if (isOurs || stored.prs[keyOf(ref)]) scope.bare.push({ ref, group: group(featureId(project.ticket), text) })
      }
    }
    const known = new Set([...scope.prs, ...scope.bare].map(({ ref }) => keyOf(ref)))
    const loose = Object.entries(stored.prs).flatMap(([key, machine]) => (machine === from.id && !known.has(key) ? [parsePrRef(key, REPO)] : [])).filter((ref): ref is PrRef => ref !== null)
    const asked = area === 'pr' ? [parsePrRef(name, REPO)].filter((ref): ref is PrRef => ref !== null && !known.has(keyOf(ref)) && machineIdOfPr(stored, ref) === from.id) : []
    for (const ref of new Map([...loose, ...asked].map((entry) => [keyOf(entry), entry])).values()) {
      if (!wants.pr?.(ref) || projects.some((project) => project.prs.some((pr) => pr.number === ref.number && pr.repo.toLowerCase() === `${ref.owner}/${ref.repo}`.toLowerCase()))) continue
      const pr = (await readReview(ref))?.target ? await branchOnGithub(ref).catch(() => null) : null
      if (pr) scope.prs.push({ ref, group: group(`pr:${keyOf(ref)}`, `#${ref.number} ${pr.title}`), title: pr.title, branch: pr.branch })
    }
    const taken = new Set(scope.prs.map((pr) => pr.branch))
    for (const item of items) {
      const isOurs = wants.item?.(item) || (item.ticket !== null && wants.ticket?.(item.ticket))
      if (!isOurs) continue
      const id = item.ticket ? featureId(item.ticket) : workItemId(item.id)
      const text = item.ticket ? `${item.ticket} ${titleOf(item)}` : titleOf(item)
      if (item.machine === from.id) scope.work.push({ item, group: group(id, text) })
      for (const session of item.sessions ?? []) {
        if (session.error || session.machine !== from.id || taken.has(session.branch) || projects.some((project) => project.prs.some((pr) => pr.headRef === session.branch && pr.state !== 'open'))) continue
        taken.add(session.branch)
        scope.sessions.push({ name: session.name, branch: session.branch, group: group(id, text) })
      }
    }
    return scope
  }
  if (area === 'machine') return collect(await requireMachine(name), '', { ticket: () => true, item: () => true, pr: () => true })
  if (area === 'pr') {
    const ref = parsePrRef(name, REPO)
    if (!ref) throw new HttpError(400, 'Which pull request?')
    return collect(await requireMachine(machineIdOfPr(stored, ref)), `#${ref.number}`, { pr: (other) => keyOf(other) === keyOf(ref) })
  }
  if (area === 'item') {
    const item = (await currentItems()).detail(name)
    if (!item) throw new HttpError(404, 'This item does not exist any more')
    const ticket = item.kind === 'feature' ? item.ticket : item.project
    const work = items.find((candidate) => candidate.id === item.workId)
    const from = work?.machine ?? machineOfTicket(ticket ?? '')
    const prs = new Set(item.rows.flatMap((row) => (row.number === null ? [] : [`${row.repo}#${row.number}`.toLowerCase()])))
    // Its pull requests can be on a machine that is down while the item itself is not.
    const places = [from, ...item.rows.flatMap((row) => (row.repo && row.number !== null && row.status !== 'merged' ? [machineIdOfPr(stored, refOf({ repo: row.repo, number: row.number }))] : []))]
    const states = await Promise.all([...new Set(places)].map(async (id) => ({ id, down: await recentStatus((await requireMachine(id)).host, KNOWN_FOR_MS).then((status) => status.state !== 'ok') })))
    return collect(await requireMachine(states.find((state) => state.down)?.id ?? from), ticket ?? item.title, { ticket: (other) => other === ticket, item: (other) => other.id === item.workId, pr: (ref) => prs.has(keyOf(ref)) })
  }
  throw new HttpError(400, 'Move what?')
}

const partId = { pr: (ref: PrRef) => `pr:${keyOf(ref)}`, work: (id: string) => `work:${id}`, session: (name: string) => `session:${name}` }

// Null: no machine could ask GitHub. That is not the same as a branch that was never pushed.
const pushedBranches = async (hosts: readonly Machine[], branches: readonly string[]): Promise<ReadonlySet<string> | null> => {
  if (branches.length === 0) return new Set()
  for (const machine of hosts) {
    const answer = await runRemoteNode<{ pushed?: string[] }>(PUSHED_SCRIPT, { repo: REPO, branches }, machine.host).catch(() => null)
    if (answer?.pushed) return new Set(answer.pushed)
  }
  return null
}

const partsOf = async (scope: Scope, hosts: readonly Machine[]): Promise<MovePart[]> => {
  const started = scope.work.filter(({ item }) => item.worktree && item.branch)
  const pushed = await pushedBranches(hosts, [...new Set([...started.map(({ item }) => item.branch as string), ...scope.sessions.map((session) => session.branch)])])
  const isPushed = (branch: string) => (pushed ? pushed.has(branch) : null)
  return [
    ...scope.prs.map((pr) => ({ id: partId.pr(pr.ref), group: pr.group, what: `#${pr.ref.number} ${pr.title}`, branch: pr.branch, isPushed: true })),
    ...started.map(({ item, group }) => ({ id: partId.work(item.id), group, what: item.slices.length > 0 ? 'Claude on the project' : 'The work itself', branch: item.branch as string, isPushed: isPushed(item.branch as string) })),
    ...scope.sessions.map((session) => ({ id: partId.session(session.name), group: session.group, what: `Claude builds ${session.name}`, branch: session.branch, isPushed: isPushed(session.branch) })),
  ]
}

/* ---------- moving ---------- */

const moving = new Map<string, MoveState>()

const planOf = async (of: string): Promise<MovePlan> => {
  const scope = await scopeOf(of)
  const [status, { loads }, machines] = await Promise.all([recentStatus(scope.from.host, KNOWN_FOR_MS), machineLoads(REPO, false), allMachines()])
  const others = loads.filter((load) => load.id !== scope.from.id)
  const best = recommendMachine(others)
  const up = machines.filter((machine) => others.some((load) => load.id === machine.id && load.reachable)).sort((left, right) => Number(right.id === best) - Number(left.id === best))
  // Whichever looked last: the load is read for the list of machines anyway.
  const down = status.state !== 'ok' || loads.some((load) => load.id === scope.from.id && !load.reachable)
  const hosts = new Set(activeRuns().flatMap((run) => (run.host === scope.from.host ? [run.key] : [])))
  return {
    from: { id: scope.from.id, name: scope.from.name, down, since: loads.find((load) => load.id === scope.from.id)?.downSince ?? status.since ?? null, detail: status.detail },
    title: scope.title,
    targets: machines.flatMap((machine) => {
      const load = others.find((candidate) => candidate.id === machine.id)
      return load ? [{ id: machine.id, name: machine.name, ready: load.reachable && load.problems.length === 0, note: load.problems.length > 0 && load.reachable ? load.problems.join(' ') : loadSummary(load), best: machine.id === best }] : []
    }),
    groups: scope.groups,
    parts: down ? await partsOf(scope, up) : [],
    sessions: scope.sessions.map((session) => session.name),
    running: [...hosts].filter((key) => scope.prs.some((pr) => keyOf(pr.ref) === key) || scope.work.some(({ item }) => runKey(item.id, false) === key) || key.startsWith('job:')).length,
    state: moving.get(of) ?? null,
  }
}

const restore = async (to: Machine, input: { repo: string; branch: string; folder: string; keepLocal?: boolean }) => {
  const answer = await runRemoteNode<{ path?: string; ahead?: boolean; error?: string }>(RESTORE_SCRIPT, input, to.host, RESTORE_MS)
  if (!answer.path) throw new Error(answer.error ?? `${to.name} gave no answer`)
  return { ...answer, path: answer.path }
}

const RESTORED = 'Restored from GitHub. What was not pushed has to be done again'
const CUT_OFF = '. What Claude was doing was cut off: send it again'

const movePr = async (pr: PrToMove, to: Machine): Promise<{ text: string; sessions: string[] }> => {
  const wasRunning = currentRun(keyOf(pr.ref))?.status === 'running'
  const repo = `${pr.ref.owner}/${pr.ref.repo}`
  const answer = await restore(to, { repo, branch: pr.branch, folder: path.join('pr-review-worktrees', `${pr.ref.repo}-${pr.ref.number}`) })
  if (wasRunning) stopRun(keyOf(pr.ref))
  const old: string[] = []
  await serialized(reviewFile(pr.ref), async () => {
    const before = await readReview(pr.ref)
    if (!before?.target) return
    if (before.target.started) old.push(before.target.sessionId)
    await writeJson(reviewFile(pr.ref), { ...emptyReview(), ...before, target: { cwd: answer.path, worktree: answer.path, sessionId: randomUUID(), started: false }, revision: (before.revision ?? 0) + 1 })
  })
  await placeOn(to.id, { prs: [pr.ref] })
  return { text: `${RESTORED}${wasRunning ? CUT_OFF : ''}`, sessions: old }
}

const moveItem = async (item: WorkView, to: Machine, from: Machine, isPushed: boolean | null): Promise<{ text: string; sessions: string[] }> => {
  if (item.worktree && isPushed === null) throw new Error(`${to.name} could not ask GitHub what was pushed, so nothing was moved. Try again.`)
  const canRestore = item.worktree !== null && item.branch !== null && isPushed
  const answer = canRestore ? await restore(to, { repo: REPO, branch: item.branch as string, folder: path.join('pr-review-work', item.id) }) : null
  const wasRunning = currentRun(runKey(item.id, false))?.status === 'running'
  if (wasRunning) await stopWork(item.id, false)
  await moveWork(item.id, to, answer?.path ?? null, from.id)
  return { text: `${answer ? RESTORED : item.worktree ? 'Nothing was pushed, so Claude starts again from master' : 'It had no files yet'}${wasRunning ? CUT_OFF : ''}`, sessions: item.sessionId && item.started ? [item.sessionId] : [] }
}

const move = async (of: string, body: Record<string, unknown>): Promise<MovePlan> => {
  if (body.seen === true) {
    if (moving.get(of)?.finished) moving.delete(of)
    return planOf(of)
  }
  if (moving.get(of)?.finished === false) return planOf(of)
  const scope = await scopeOf(of)
  const to = await requireMachine(String(body.to ?? ''))
  if (to.id === scope.from.id) throw new HttpError(400, 'Choose another machine')
  if ((await vmStatus(true, scope.from.host)).state === 'ok') throw new HttpError(409, `${scope.from.name} answers again, so nothing has to move`)
  if ((await vmStatus(true, to.host)).state !== 'ok') throw new HttpError(409, `${to.name} does not answer either`)
  const wanted = Array.isArray(body.groups) ? new Set(body.groups.filter((group): group is string => typeof group === 'string')) : null
  const has = ({ group }: { group: string }) => !wanted || wanted.has(group)
  const [prs, bare, work, sessions] = [scope.prs.filter(has), scope.bare.filter(has), scope.work.filter(has), scope.sessions.filter(has)]
  const tickets = scope.tickets.filter((ticket) => has({ group: featureId(ticket) }))
  const total = prs.length + work.length + sessions.length
  if (total + bare.length + tickets.length === 0) throw new HttpError(400, 'Choose what to move')
  const state: MoveState = { to: to.name, finished: false, done: 0, total, results: [] }
  moving.set(of, state)
  const old: string[] = []
  const step = async (id: string, what: string, run: () => Promise<{ text: string; sessions: string[] }>) => {
    const result = await run().then(
      (answer) => (old.push(...answer.sessions), { id, what, ok: true, text: answer.text }),
      (error: unknown) => ({ id, what, ok: false, text: error instanceof Error ? error.message : String(error) }),
    )
    state.results.push(result)
    state.done += 1
    bump('moves')
  }
  const run = async () => {
    const pushed = await pushedBranches([to], [...work.flatMap(({ item }) => (item.worktree && item.branch ? [item.branch] : [])), ...sessions.map((session) => session.branch)])
    if (bare.length > 0) await placeOn(to.id, { prs: bare.map(({ ref }) => ref) })
    for (const ticket of tickets) {
      await placeOn(to.id, { ticket })
      if (currentRun(orchestratorKey(ticket))?.status === 'running') await stopOrchestrator(ticket)
      const lead = await orchestratorSession(ticket).catch(() => null)
      if (lead) old.push(lead.sessionId)
      old.push(...(await restartJobs(ticket, `${scope.from.name}, the machine it ran on, stopped answering, so it starts again on ${to.name}. What was not pushed there has to be done again.`)))
    }
    for (const session of sessions)
      await step(partId.session(session.name), `Claude builds ${session.name}`, async () => {
        if (pushed?.has(session.branch) === false) return { text: 'Nothing was pushed, so Claude has to build this part again', sessions: [] }
        await restore(to, { repo: REPO, branch: session.branch, folder: path.join('pr-review-worktrees', session.name) })
        return { text: RESTORED, sessions: [] }
      })
    for (const { item } of work) await step(partId.work(item.id), titleOf(item), () => moveItem(item, to, scope.from, pushed?.has(item.branch ?? '') ?? null))
    for (const pr of prs) await step(partId.pr(pr.ref), `#${pr.ref.number} ${pr.title}`, () => movePr(pr, to))
    await remember(scope.from, old)
    const failed = state.results.filter((result) => !result.ok).length
    events.note({ type: 'work.moved', by: 'you', where: 'app', ticket: tickets.length === 1 ? tickets[0] : undefined, text: `Moved ${scope.title || (tickets.length > 0 ? tickets.join(', ') : 'the work')} from ${scope.from.name} to ${to.name}${failed > 0 ? `, ${failed} could not be moved` : ''}`, data: { from: scope.from.id, to: to.id } })
  }
  void run()
    .catch((error: unknown) => {
      console.error('[pr-review] a move stopped', error)
      state.results.push({ id: 'move', what: 'The move', ok: false, text: error instanceof Error ? error.message : String(error) })
    })
    .finally(() => {
      state.finished = true
      bump('moves', 'machines')
    })
  return planOf(of)
}

/* ---------- a machine that comes back ---------- */

const OLD_FILE = path.join(DATA_DIR, 'old-sessions.json')
type OldSessions = Record<string, string[]>
const readOld = async (): Promise<OldSessions> => ((await readJson(OLD_FILE)) as OldSessions | null) ?? {}
const changeOld = (apply: (before: OldSessions) => OldSessions) => serialized(OLD_FILE, async () => writeJson(OLD_FILE, apply(await readOld())))
const remember = (machine: Machine, sessions: readonly string[]) => (sessions.length === 0 ? Promise.resolve() : changeOld((before) => ({ ...before, [machine.id]: [...new Set([...(before[machine.id] ?? []), ...sessions])] })))

registerTimer({
  name: 'old-sessions',
  label: 'Stop old work on a machine that came back',
  everyMs: 2 * 60_000,
  safety: 'outward',
  run: async () => {
    const old = await readOld()
    for (const machine of await allMachines()) {
      const sessions = old[machine.id] ?? []
      if (sessions.length === 0 || (await vmStatus(false, machine.host)).state !== 'ok') continue
      await runRemoteNode(END_SESSIONS_SCRIPT, { sessions }, machine.host)
      await changeOld((before) => ({ ...before, [machine.id]: (before[machine.id] ?? []).filter((id) => !sessions.includes(id)) }))
    }
  },
})

/* ---------- a run that was stopped by a restart ---------- */

// Before Resume: the session can only go on when its worktree is there. When it is gone, it comes back from its branch, in the same place.
export const readyToResume = async (ref: PrRef): Promise<{ text: string | null }> => {
  const target = (await readReview(ref))?.target
  if (!target || !UUID.test(target.sessionId)) throw new HttpError(409, 'Claude has no conversation about this pull request to continue')
  const machine = await requireMachine(machineIdOfPr(await placements(), ref))
  const { there } = await runRemoteNode<{ there: boolean }>(IS_THERE_SCRIPT, { repo: REPO, path: target.worktree }, machine.host)
  if (there) return { text: null }
  const branch = (await branchOnGithub(ref))?.branch
  if (!branch) throw new HttpError(409, 'The folder is gone, and GitHub did not say which branch this pull request has')
  const answer = await restore(machine, { repo: `${ref.owner}/${ref.repo}`, branch, folder: target.worktree, keepLocal: true })
  if (answer.path !== target.worktree) {
    await serialized(reviewFile(ref), async () => {
      const before = await readReview(ref)
      if (before?.target) await writeJson(reviewFile(ref), { ...emptyReview(), ...before, target: { ...before.target, cwd: answer.path, worktree: answer.path }, revision: (before.revision ?? 0) + 1 })
    })
  }
  return { text: `Its folder was gone. It is back with ${answer.ahead ? 'every commit, also those that were not pushed' : 'what was pushed to GitHub'}. Changes that were not committed have to be done again.` }
}

export const movesRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  if (method === 'GET') return planOf(url.searchParams.get('of') ?? '')
  if (method === 'POST') {
    const sent = await body()
    return move(String(sent.of ?? ''), sent)
  }
  throw new HttpError(404, 'Unknown move route')
}
