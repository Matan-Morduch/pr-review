import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { dmPrompt, draftOf, type HandOverRun, handOverRows, withTicket } from '../src/factory/handOver.ts'
import { findingOfAlert } from '../src/factory/itemBug.ts'
import type { Handed } from '../src/factory/itemWorld.ts'
import { parseJobResult } from '../src/hub/jobs.ts'
import { automationFacts, livePr } from './automation.ts'
import { currentRun, startRun } from './claude.ts'
import { events } from './events.ts'
import { assignTicket, linearPeople, loadTickets } from './hub.ts'
import { afterStep, requireItem, whenDone } from './itemActions.ts'
import { changeMarks, readMarks } from './items.ts'
import { createRowRuns, requireKey } from './rowRuns.ts'
import { DATA_DIR, HttpError } from './store.ts'
import { registerTimer } from './timers.ts'
import { listWork, loadWork, runStep, slackRunPlace, updateWork } from './work.ts'

const runs = createRowRuns<HandOverRun>(path.join(DATA_DIR, 'hand-overs.json'))
const markOf = (workId: string) => `work:${workId}`

const requireAlert = async (id: unknown) => {
  const item = await requireItem(id)
  const work = item.workId ? await loadWork(item.workId) : null
  if (!work || work.kind !== 'alert') throw new HttpError(409, 'Only a bug that came from an alert is handed over here')
  return { item, work, ticket: work.ticket ?? item.ticket }
}

const usualOwner = async (people: readonly string[]): Promise<string> => {
  const known = [...Object.values((await readMarks()).handed).map((handed) => handed.to).reverse(), ...Object.values((await automationFacts()).projects).map((project) => project.settings.fullstack)]
  return known.find((person): person is string => person !== null && people.includes(person)) ?? ''
}

export const loadHandOver = async (url: URL) => {
  const { item, work, ticket } = await requireAlert(url.searchParams.get('id'))
  const run = await runs.find(url.searchParams.get('key') ?? '', markOf(work.id))
  if (run) return { run }
  const people = (await linearPeople()) ?? []
  const thread = work.links.find((link) => link.kind === 'slack')?.url ?? null
  return { run: null, people, ticket, draft: draftOf({ title: item.title, ticket }, findingOfAlert(work), thread, await usualOwner(people)), rows: handOverRows(ticket) }
}

const words = (value: unknown, max: number, what: string): string => {
  const text = typeof value === 'string' ? value.trim().slice(0, max) : ''
  if (!text) throw new HttpError(400, `${what} is empty`)
  return text
}

const sendDm = async (workId: string, to: string, text: string): Promise<string> => {
  const key = `hand-over:${workId}`
  if (currentRun(key)?.status === 'running') throw new Error('The message is being sent already')
  const place = await slackRunPlace()
  startRun(key, { kind: 'hand-over-dm', prompt: dmPrompt(to, text), path: place.root, sessionId: randomUUID(), resume: false, host: place.host })
  await whenDone(key)
  const run = currentRun(key)
  const answer = parseJobResult(run?.result ?? '')
  if (run?.status !== 'done' || typeof answer?.sent !== 'string' || !answer.sent) throw new Error(typeof answer?.why === 'string' && answer.why ? answer.why : 'Claude did not say that it was sent. Look in Slack before you try again')
  events.note({ type: 'slack.sent', by: 'you', where: 'slack', text: `Slack message sent to ${to}`, item: markOf(workId), url: /^https:\/\//.test(answer.sent) ? answer.sent : undefined })
  return 'sent'
}

export const handOver = async (body: Record<string, unknown>) => {
  const { item, work, ticket } = await requireAlert(body.id)
  const id = work.id
  return runs.start({
    key: requireKey(body.key),
    item: markOf(id),
    make: async () => ({
      key: requireKey(body.key),
      item: markOf(id),
      to: words(body.to, 120, 'The person'),
      title: ticket ? item.title : words(body.title, 200, 'The title'),
      description: ticket ? '' : words(body.description, 20_000, 'The ticket'),
      message: words(body.message, 4000, 'The message'),
      rows: handOverRows(ticket),
      results: {},
      running: true,
      at: new Date().toISOString(),
      inOrder: true,
    }),
    doRow: async (row, run) => {
      const now = await loadWork(id)
      if (row === 'ticket') {
        if (now.ticket) return `${now.ticket} was there already`
        await updateWork(id, { ticketDraft: { title: run.title, description: run.description } })
        await runStep(id, { step: 'create-ticket' })
        await afterStep(id, (after) => after.ticket !== null, 'create the ticket')
        const created = (await loadWork(id)).ticket ?? ''
        events.note({ type: 'ticket.created', by: 'you', where: 'linear', ticket: created, item: markOf(id), text: `Created ${created}` })
        return created
      }
      const current = now.ticket ?? ticket
      if (!current) throw new Error('There is no ticket yet')
      if (row === 'assign') return assignTicket(current, run.to)
      const url = now.links.find((link) => link.kind === 'linear' && link.url.includes(current))?.url ?? null
      return sendDm(id, run.to, withTicket(run.message, current, url))
    },
    after: async (run) => {
      if (run?.results.assign?.state !== 'done') return
      await changeMarks((marks) => ({ ...marks, handed: { ...marks.handed, [markOf(id)]: { ...marks.handed[markOf(id)], to: run.to, at: marks.handed[markOf(id)]?.at ?? new Date().toISOString() } } }))
    },
  })
}

const MAX_WATCHED = 20

// Reads Linear and GitHub for the bugs a teammate has. It starts no Claude and writes nothing outside.
export const watchHanded = async (): Promise<void> => {
  const [{ handed }, { items }] = await Promise.all([readMarks(), listWork()])
  const open = items.filter((item) => item.ticket !== null && handed[markOf(item.id)] && handed[markOf(item.id)].pr?.state !== 'merged').slice(0, MAX_WATCHED)
  for (const item of open) {
    const ticket = item.ticket ?? ''
    const source = (await loadTickets(ticket).catch(() => null))?.find((candidate) => candidate.id === ticket)
    if (!source) continue
    const prs = await Promise.all(source.links.slice(-5).map(async ({ repo, number }): Promise<Handed['pr'] | null> => livePr(repo, number).then((pr) => ({ repo, number, state: pr.merged_at ? ('merged' as const) : pr.state }), () => null)))
    const pr = prs.find((candidate) => candidate?.state === 'merged') ?? prs.findLast((candidate) => candidate?.state === 'open') ?? undefined
    const before = handed[markOf(item.id)]
    if (pr?.state === 'merged' && before.pr?.state !== 'merged') events.note({ type: 'handed.merged', by: 'app', ticket, item: markOf(item.id), pr: `${pr.repo}#${pr.number}`.toLowerCase(), text: `${before.to}'s fix #${pr.number} merged` })
    await changeMarks((marks) => ({ ...marks, handed: { ...marks.handed, [markOf(item.id)]: { ...marks.handed[markOf(item.id)], ticket: { id: ticket, state: source.state, stateType: source.stateType }, ...(pr ? { pr } : {}) } } }))
  }
}
registerTimer({ name: 'handed-over', label: 'Bugs handed to a teammate', everyMs: 30 * 60_000, safety: 'outward', run: watchHanded })
