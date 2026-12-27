import { type AutoFacts, autoPreviewCandidates, isSettledGate, isTesting, mayBeTested, nextSeen, type PreviewFact, previewFactOf, type SeenPr, seenKey } from '../src/hub/autoPreview.ts'
import type { Policy } from '../src/factory/autopilot.ts'
import type { Candidate } from '../src/factory/autopilotWork.ts'
import type { PreReviewFact } from '../src/factory/inboxTypes.ts'
import { prId } from '../src/factory/ids.ts'
import type { HubPr, HubProject } from '../src/hub/hub.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import { isPaused, policyOfProject, readAutopilot } from './autopilot.ts'
import { projectSwitch } from './automation.ts'
import { loadHub } from './hub.ts'
import { changeSeen, kindOf, previewStore, startTest, tellSoonWith, testedOf } from './previewTests.ts'

type Gates = (projects: readonly HubProject[], viewer: string) => Promise<Record<string, PreReviewFact>>
let gatesOf: Gates = async () => ({})
/** Given by server/api.ts: importing them here would close a circle. */
export const previewsAfter = (given: Gates): void => {
  gatesOf = given
}

const HOLDS_FOR_MS = 15 * 60_000
const AGAIN_MS = 30 * 60_000
const FIRST_WAIT_S = 30 * 60

// In memory on purpose: after a restart nothing is held back until the app has looked again.
const lookedAt = new Map<string, number>()
const waits = new Map<string, number>()

const refOf = (pr: Pick<HubPr, 'repo' | 'number'>): PrRef => ({ owner: pr.repo.split('/')[0], repo: pr.repo.split('/')[1], number: pr.number })
const nowText = () => new Date().toISOString()

const isReadyHere = (pr: HubPr, viewer: string) => pr.status === 'ready' && mayBeTested(pr, viewer)

// The first time the app looks it must not test every PR that is ready already. The next commit on one is tested as usual.
const leaveOldOnes = async (projects: readonly HubProject[], viewer: string): Promise<boolean> => {
  if ((await previewStore()).autoSince) return true
  if (projects.some((project) => project.error) && process.uptime() < FIRST_WAIT_S) return false
  const old = Object.fromEntries(projects.flatMap((project) => project.prs.filter((pr) => isReadyHere(pr, viewer)).map((pr): [string, SeenPr] => [seenKey(pr), { sha: pr.headSha, offered: 'no', settledAt: null, old: true }])))
  await changeSeen((seen) => ({ ...old, ...seen }), nowText())
  return true
}

/** Finds out which ready PRs of a project have a preview to test. It asks GitHub once per commit, and again only while the preview is not built. */
export const lookAtPreviews = async (ticket: string, policy: Policy): Promise<void> => {
  if (!policy.on || policy.levels['preview-test'] === 'never' || (await isPaused())) {
    lookedAt.delete(ticket)
    return
  }
  const hub = await loadHub(false)
  const project = hub.projects.find((candidate) => candidate.ticket === ticket)
  if (!project || project.error || !(await leaveOldOnes(hub.projects, hub.viewer))) return
  const gates = await gatesOf([project], hub.viewer)
  const { seen } = await previewStore()
  const found: Record<string, SeenPr> = {}
  for (const pr of project.prs.filter((candidate) => isReadyHere(candidate, hub.viewer))) {
    const before = seen[seenKey(pr)]
    const gate = gates[prId(pr.repo, pr.number)]
    const isKnown = before?.sha === pr.headSha && before.offered !== 'later'
    const next = nextSeen(before, { sha: pr.headSha, at: nowText(), gate, kind: isKnown ? null : await kindOf(refOf(pr), isSettledGate(gate)).catch(() => null) })
    if (JSON.stringify(next) !== JSON.stringify(before)) found[seenKey(pr)] = next
  }
  const over = project.prs.filter((pr) => pr.state !== 'open' && seen[seenKey(pr)]).map(seenKey)
  if (Object.keys(found).length + over.length > 0) await changeSeen((all) => Object.fromEntries(Object.entries({ ...all, ...found }).filter(([key]) => !over.includes(key))))
  lookedAt.set(ticket, Date.now())
}

const factsNow = async (viewer: string): Promise<AutoFacts> => {
  const now = Date.now()
  const { seen, tests } = await previewStore()
  return { viewer, now, seen, tested: await testedOf(tests), waits: new Set([...waits].flatMap(([key, until]) => (until > now ? [key] : []))) }
}

export const previewCandidatesOf = async (ticket: string, policy: Policy): Promise<Candidate[]> => {
  if (!policy.on || policy.levels['preview-test'] === 'never') return []
  const hub = await loadHub(false)
  const project = hub.projects.find((candidate) => candidate.ticket === ticket)
  return project && !project.error ? autoPreviewCandidates(project, await factsNow(hub.viewer)) : []
}

// Projects are looked at side by side: the second one must see what the first one started.
let turn: Promise<unknown> = Promise.resolve()
const inTurn = (start: () => Promise<void>): Promise<void> => {
  const mine = turn.then(start)
  turn = mine.catch(() => undefined)
  return mine
}

export const testPreviewNow = (doing: { repo: string; number: number }, by: 'you' | 'app'): Promise<void> => inTurn(() => startPreview(doing, by))

const startPreview = async ({ repo, number }: { repo: string; number: number }, by: 'you' | 'app'): Promise<void> => {
  const pr = { repo, number }
  if (by === 'app' && isTesting(await testedOf((await previewStore()).tests), Date.now())) return
  try {
    await startTest(refOf(pr), { by })
  } catch (error) {
    // What could not start is not asked every minute: each try reads GitHub and the machine.
    waits.set(seenKey(pr), Date.now() + AGAIN_MS)
    throw error
  }
}

/** What the test on its preview says about each PR you have not started to review. */
export const previewFacts = async (projects: readonly HubProject[], viewer: string): Promise<Record<string, PreviewFact>> => {
  const [facts, gates, autopilot, paused] = await Promise.all([factsNow(viewer), gatesOf(projects, viewer), readAutopilot(), isPaused()])
  const found: Record<string, PreviewFact> = {}
  for (const project of projects) {
    const isLookedAt = facts.now - (lookedAt.get(project.ticket) ?? 0) < HOLDS_FOR_MS
    const byItself = isLookedAt && !paused && policyOfProject(autopilot, project.ticket).levels['preview-test'] === 'self' && (await projectSwitch(project.ticket))
    for (const pr of project.prs) {
      if (!isReadyHere(pr, viewer)) continue
      const id = prId(pr.repo, pr.number)
      const fact = previewFactOf({ headSha: pr.headSha, gate: gates[id], entry: facts.seen[seenKey(pr)], tested: facts.tested[seenKey(pr)], byItself, now: facts.now })
      if (fact) found[id] = fact
    }
  }
  return found
}

tellSoonWith(async (ref) => {
  const hub = await loadHub(false)
  const id = prId(`${ref.owner}/${ref.repo}`, ref.number)
  const projects = hub.projects.filter((project) => project.prs.some((pr) => prId(pr.repo, pr.number) === id))
  const fact = (await previewFacts(projects, hub.viewer))[id]
  return fact?.state === 'running' ? fact.note : null
})
