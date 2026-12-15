import { closeChecklist, type ClosePr, type ClosingView, flagNamesIn, registeredFlags } from '../src/work/closing.ts'
import { WITH_QA_STATE } from '../src/hub/automation.ts'
import { fixTicketOf } from '../src/work/work.ts'
import { loadFixProgress } from './fixProgress.ts'
import { loadHub, setTicketState } from './hub.ts'
import { machineOfProject } from './machines.ts'
import { HttpError } from './store.ts'
import { repoRoot, runRemoteNode } from './vm.ts'
import { loadWork, markResolved } from './work.ts'

const FLAG_CACHE_MS = 10 * 60_000
const flagCache = new Map<string, { at: number; inCode: boolean }>()

const FLAGS_ON_MASTER = String.raw`
const { execFileSync } = require('child_process')
const git = (...args) => execFileSync('git', ['-C', INPUT.root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
try { git('fetch', '-q', 'origin', 'master') } catch (error) {}
const found = {}
for (const name of INPUT.names) {
  try { found[name] = git('grep', '-l', '-w', '-F', name, 'origin/master', '--', '.', ':!*.md').split('\n').filter(Boolean).map((line) => line.replace(/^origin\/master:/, '')).slice(0, 50) } catch (error) { found[name] = [] }
}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ found }))
`

export const flagsInCode = async (ticket: string, repo: string, names: string[]): Promise<Record<string, boolean>> => {
  const fresh = names.filter((name) => (flagCache.get(name)?.at ?? 0) > Date.now() - FLAG_CACHE_MS)
  const missing = names.filter((name) => !fresh.includes(name))
  if (missing.length > 0) {
    const machine = await machineOfProject(ticket)
    const root = (await repoRoot(repo, machine.host)).root
    if (!root) throw new HttpError(409, `No clone of ${repo} on ${machine.name} to look for the flag`)
    const { found } = await runRemoteNode<{ found: Record<string, string[]> }>(FLAGS_ON_MASTER, { root, names: missing }, machine.host, 120_000)
    const registered = registeredFlags(Object.fromEntries(missing.map((name) => [name, found[name] ?? []])))
    for (const name of missing) flagCache.set(name, { at: Date.now(), inCode: registered[name] === true })
  }
  return Object.fromEntries(names.map((name) => [name, flagCache.get(name)?.inCode === true]))
}

export const loadClosing = async (id: string): Promise<ClosingView> => {
  const item = await loadWork(id)
  const ticket = fixTicketOf(item)
  if (!ticket || !item.fix) throw new HttpError(409, 'This investigation has no fix yet')
  const view = await loadFixProgress(id)
  const rows = view.rows.filter((row) => row.replacedBy === null)
  const prs: ClosePr[] = rows.map((row) => {
    const step = (key: string) => row.progress.steps.find((entry) => entry.id === key)?.status
    const merged = step('pr') === 'done'
    return { number: row.number, title: row.title, merged, open: !merged && step('pr') !== 'problem', devTested: step('devtest') === 'done' }
  })
  const repo = /github\.com\/([^/]+\/[^/]+)\/pull\//.exec(item.fix.pr ?? '')?.[1] ?? 'anchor-g/mono'
  const names = flagNamesIn([item.fix.summary, ...rows.flatMap((row) => [row.title, row.summary])])
  const inCode = names.length > 0 ? await flagsInCode(ticket, repo, names) : {}
  const entry = (await loadHub(false)).projects.flatMap((project) => project.tickets).find((candidate) => candidate.id === ticket) ?? null
  const ticketState = entry ? { name: entry.state, type: entry.stateType ?? '' } : null
  const list = closeChecklist({ ticketState, prs, flags: names.map((name) => ({ name, inCode: inCode[name] === true })), ticked: item.closeTicks ?? [], replySent: item.replySentAt !== null })
  return { ...list, ticket, ticketState, resolvedAt: item.resolvedAt ?? null }
}

export const resolveInvestigation = async (id: string): Promise<ClosingView> => {
  const before = await loadClosing(id)
  if (!before.ready && !before.ticketDone) throw new HttpError(409, 'The checklist is not done yet')
  const state = before.ticketState
  if (state && state.type !== 'completed' && state.type !== 'canceled' && !WITH_QA_STATE(state.name)) await setTicketState(before.ticket, 'Done')
  await markResolved(id)
  await loadHub(true).catch(() => undefined)
  return loadClosing(id)
}
