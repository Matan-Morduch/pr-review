import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { recommendMachine } from '../src/hub/machinePick.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import type { ReviewTarget } from '../src/review/types.ts'
import { REMOTE_PATH } from './claude.ts'
import { loadHub } from './hub.ts'
import { allMachines, builtOnOf, hostOfPr, isDown, type Machine, machineLoads, placements, setPrMachine } from './machines.ts'
import { DATA_DIR, HttpError, readJson } from './store.ts'
import { createWorktree, listTargets } from './vm.ts'
import { findLead } from './work.ts'

export interface SessionDeps {
  target: (ref: PrRef) => Promise<ReviewTarget | null>
  builtMachine: (ref: PrRef) => Promise<Machine | null>
  leadMachine: (ref: PrRef) => Promise<Machine | null>
  projectMachine: (ref: PrRef) => Promise<Machine | null>
  isDown: (machine: Machine) => Promise<boolean>
  freest: () => Promise<Machine | null>
  setMachine: (ref: PrRef, machine: string) => Promise<unknown>
  checkout: (ref: PrRef, branch: string) => Promise<string>
  fork: (ref: PrRef) => Promise<{ target: ReviewTarget; run: { id: string } }>
}

export interface SessionPlace {
  machine: { id: string; name: string }
  fork: boolean
}

const named = ({ id, name }: Machine) => ({ id, name })

export const placePrSession = async (ref: PrRef, deps: SessionDeps): Promise<SessionPlace> => {
  // A slice's checkout and session are where it was built; a lead or project machine elsewhere has neither.
  const built = await deps.builtMachine(ref)
  if (built) return { machine: named(built), fork: false }
  const lead = await deps.leadMachine(ref)
  if (lead) return { machine: named(lead), fork: true }
  // A PR picks up its project's machine by itself when its page opens, so only a machine set for the project counts.
  const placed = await deps.projectMachine(ref)
  if (placed && !(await deps.isDown(placed))) return { machine: named(placed), fork: false }
  const best = await deps.freest()
  if (!best) throw new HttpError(503, 'No machine answers or has room right now')
  return { machine: named(best), fork: false }
}

export const startPrSession = async (ref: PrRef, body: Record<string, unknown>, deps: SessionDeps): Promise<{ target: ReviewTarget; run?: { id: string } }> => {
  const branch = typeof body.branch === 'string' ? body.branch.trim() : ''
  if (!branch) throw new HttpError(400, 'Which branch? The PR has no branch name')
  const known = await deps.target(ref)
  if (known) return { target: known }
  const place = await placePrSession(ref, deps)
  if (place.fork) return deps.fork(ref)
  // The machine you were told about is the one it starts on.
  const machine = typeof body.machine === 'string' && body.machine ? body.machine : place.machine.id
  await deps.setMachine(ref, machine)
  const tree = await deps.checkout(ref, branch)
  const target: ReviewTarget = { cwd: tree, worktree: tree, sessionId: randomUUID(), started: false }
  return { target }
}

const projectOf = async (ref: PrRef): Promise<string | null> => {
  const repo = `${ref.owner}/${ref.repo}`
  return (await loadHub(false)).projects.find((project) => project.prs.some((pr) => pr.repo === repo && pr.number === ref.number))?.ticket ?? null
}
const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'

export const sessionDeps = (fork: SessionDeps['fork']): SessionDeps => ({
  target: async (ref) => {
    const review = (await readJson(path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`))) as { target?: ReviewTarget | null } | null
    return review?.target ?? null
  },
  builtMachine: async (ref) => {
    const built = builtOnOf(ref)
    return (built && (await allMachines()).find((machine) => machine.id === built.machine)) || null
  },
  leadMachine: async (ref) => {
    const ticket = await projectOf(ref)
    const lead = ticket ? await findLead(ticket) : null
    return lead?.started ? lead.machine : null
  },
  projectMachine: async (ref) => {
    const ticket = await projectOf(ref)
    const [stored, machines] = await Promise.all([placements(), allMachines()])
    return (ticket && machines.find((machine) => machine.id === stored.projects[ticket])) || null
  },
  isDown,
  freest: async () => {
    const [{ loads }, machines] = await Promise.all([machineLoads(REPO, true), allMachines()])
    const best = recommendMachine(loads)
    return machines.find((machine) => machine.id === best) ?? null
  },
  setMachine: (ref, machine) => setPrMachine(ref, { machine }),
  checkout: async (ref, branch) => {
    const repo = `${ref.owner}/${ref.repo}`
    const host = hostOfPr(ref)
    const known = (await listTargets(repo, branch, host)).worktrees[0]?.path
    const created = known ? null : await createWorktree(repo, branch, ref.number, host)
    const tree = known ?? created?.path
    if (!tree || !REMOTE_PATH.test(tree) || tree.includes('..')) throw new HttpError(502, created?.error ?? `No folder for the branch ${branch} could be made`)
    return tree
  },
  fork,
})
