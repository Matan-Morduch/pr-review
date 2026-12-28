import path from 'node:path'
import { type CloseFacts, closeRowsOf, type CloseRun, fixedTargetOf, flagFactsOf, isOutcome, type Outcome, outcomeLabel, targetState } from '../src/factory/closeSheet.ts'
import { jobsOfItem } from '../src/factory/items.ts'
import { choiceEvent, skipEvent, skipKeyOf } from '../src/factory/featureCheck.ts'
import { featureId } from '../src/factory/ids.ts'
import type { ItemDetail } from '../src/factory/itemTypes.ts'
import { type ClosePr, flagNamesIn } from '../src/work/closing.ts'
import { currentActor } from './actor.ts'
import { currentRun } from './claude.ts'
import { flagsInCode } from './closing.ts'
import { events } from './events.ts'
import { loadBugDetail, linearStates, loadHub, loadTickets, setTicketState } from './hub.ts'
import { changeMarks, currentItems, loadWorld } from './items.ts'
import { closedAgain, openedByYou } from './reopenStore.ts'
import { createRowRuns, requireKey } from './rowRuns.ts'
import { DATA_DIR, HttpError } from './store.ts'
import { change, loadWork, removeAlert, runKey, runStep, updateWork } from './work.ts'
import { endWait } from './waits.ts'

const runs = createRowRuns<CloseRun>(path.join(DATA_DIR, 'item-closes.json'))

export const requireItem = async (id: unknown): Promise<ItemDetail> => {
  const item = typeof id === 'string' ? (await currentItems()).detail(id) : null
  if (!item) throw new HttpError(404, 'This item does not exist any more')
  return item
}

// Read from Linear now: what the hub knows can be minutes old.
const ticketNow = async (ticket: string | null): Promise<{ name: string; type: string } | null> => {
  if (!ticket) return null
  const detail = await loadBugDetail(ticket)
  if (!detail) return null
  const type = (await linearStates(ticket))?.find((state) => state.name === detail.state)?.type ?? ''
  return { name: detail.state, type }
}

const workOf = async (item: ItemDetail) => (item.workId ? loadWork(item.workId) : null)

const FLAGS_WAIT_MS = 10_000

// Flag names come from everything Claude and the PRs said about the item; only those the code on master registers as feature flags are asked about.
const factsOf = async (item: ItemDetail, work: Awaited<ReturnType<typeof workOf>>) => {
  const world = await loadWorld()
  const numbers = new Set([...item.rows.flatMap((row) => (row.number === null ? [] : [row.number])), ...world.projects.flatMap((project) => project.prs.filter((pr) => item.ticket !== null && pr.tickets.includes(item.ticket)).map((pr) => pr.number))])
  const prs = world.projects
    .flatMap((project) => project.prs)
    .filter((pr, at, every) => numbers.has(pr.number) && every.findIndex((other) => other.number === pr.number && other.repo === pr.repo) === at)
    .map((pr): ClosePr => ({ number: pr.number, title: pr.title, merged: pr.state === 'merged', open: pr.state === 'open', devTested: false }))
  const said = [work?.fix?.summary ?? '', work?.notes ?? '', ...(work?.messages ?? []).filter((message) => message.role === 'claude').map((message) => message.text), ...jobsOfItem(world, item).map((job) => `${JSON.stringify(job.result ?? {})} ${job.answer ?? ''}`), ...prs.map((pr) => pr.title)]
  const names = flagNamesIn(said).slice(0, 20)
  const inCode = names.length === 0 ? {} : await Promise.race([flagsInCode(item.ticket ?? '', world.projects[0]?.prs[0]?.repo ?? 'anchor-g/mono', names).catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), FLAGS_WAIT_MS))])
  return { world, prs, ...flagFactsOf(names, inCode) }
}

export const flagsOfItem = async (item: ItemDetail): Promise<{ flags: string[]; flagNote: string }> => {
  const { flags, flagNote } = await factsOf(item, await workOf(item))
  return { flags, flagNote }
}

const closeFacts = async (item: ItemDetail, work: Awaited<ReturnType<typeof workOf>>): Promise<CloseFacts & { flagNote: string }> => {
  const { world, prs, flags, flagNote } = await factsOf(item, work)
  const subTickets = item.kind !== 'feature' && item.ticket ? ((await loadTickets(item.ticket).catch(() => null)) ?? []).filter((ticket) => ticket.id !== item.ticket) : []
  const fixedTo = item.kind === 'bug' ? fixedTargetOf(jobsOfItem(world, item), item.ticket) : undefined
  return { flags, flagNote, prs, subTickets, ticks: work?.closeTicks ?? world.marks.ticks[item.id] ?? [], ...(fixedTo ? { fixedTo } : {}) }
}

const offer = async (item: ItemDetail, outcome: Outcome) => {
  const work = await workOf(item)
  const [state, facts] = await Promise.all([ticketNow(item.ticket), closeFacts(item, work)])
  return { state, work, rows: closeRowsOf(item, work, state, outcome, facts), to: targetState(outcome, facts.fixedTo), flagNote: outcome === 'fixed' ? facts.flagNote : '' }
}

export const loadClose = async (url: URL) => {
  const item = await requireItem(url.searchParams.get('id'))
  const run = await runs.find(url.searchParams.get('key') ?? '', item.id)
  if (run) return { run }
  const outcome = url.searchParams.get('outcome')
  const { state, work, rows, flagNote } = await offer(item, isOutcome(outcome) ? outcome : 'fixed')
  return { run: null, ticketState: state?.name ?? null, reply: work?.alert?.reply ?? '', rows, flagNote }
}

const REPLY_POLL_MS = 500

export const whenDone = async (key: string) => {
  while (currentRun(key)?.status === 'running') await new Promise((resolve) => setTimeout(resolve, REPLY_POLL_MS))
}

// The result of a step is written right after its run ends.
export const afterStep = async (id: string, isThere: (work: Awaited<ReturnType<typeof loadWork>>) => boolean, what: string): Promise<void> => {
  await whenDone(runKey(id, false))
  for (let tries = 0; tries < 20; tries += 1) {
    const work = await loadWork(id)
    if (isThere(work)) return
    if (work.step?.status === 'error') throw new Error(work.step.error ?? `Claude could not ${what}`)
    await new Promise((resolve) => setTimeout(resolve, REPLY_POLL_MS))
  }
  throw new Error(`Could not tell whether Claude did ${what}. Look before you try again`)
}

const sendReply = async (id: string): Promise<string> => {
  if ((await loadWork(id)).replySentAt) return 'was already sent'
  await runStep(id, { step: 'reply' })
  await afterStep(id, (work) => work.replySentAt !== null, 'post it')
  return 'posted'
}

export const tick = async (item: ItemDetail, id: string) => {
  if (item.workId) await updateWork(item.workId, { closeTick: { id, on: true } })
  else await changeMarks((marks) => ({ ...marks, ticks: { ...marks.ticks, [item.id]: [...new Set([...(marks.ticks[item.id] ?? []), id])] } }))
  return 'ticked'
}

const doRow = async (row: string, item: ItemDetail, to: string): Promise<string> => {
  if (row === 'reply' && item.workId) return sendReply(item.workId)
  if (row === 'move' && item.ticket) return setTicketState(item.ticket, to)
  if (row.startsWith('cancel:')) return setTicketState(row.slice('cancel:'.length), 'Canceled')
  if (row.startsWith('flag:') || row.startsWith('repair:')) return tick(item, row)
  if (row === 'archive') {
    await archive(item, true)
    return 'archived'
  }
  throw new Error('This row does not exist any more')
}

const archive = async (item: ItemDetail, on: boolean) => {
  if (item.workId) {
    const saved = await change(item.workId, (work) => ({ ...work, archived: on }))
    if (on && saved.kind === 'alert') for (const link of saved.links) if (link.kind === 'slack') await removeAlert({ link: link.url })
  }
  // Nobody waits for an answer on a closed item any more: no ping, no row in the Inbox.
  if (on && item.ticket) await endWait({ ticket: item.ticket })
  await changeMarks((marks) => {
    const { [item.id]: _before, ...rest } = marks.archived
    return { ...marks, archived: on ? { ...rest, [item.id]: new Date().toISOString() } : rest }
  })
}

export const closeItem = async (body: Record<string, unknown>) => {
  const item = await requireItem(body.id)
  const key = requireKey(body.key)
  const { outcome } = body
  if (!isOutcome(outcome)) throw new HttpError(400, 'Pick how it ended')
  return runs.start({
    key,
    item: item.id,
    make: async () => {
      const sheet = await offer(item, outcome)
      const offered = new Set(sheet.rows.map((row) => row.id))
      const rows = (Array.isArray(body.rows) ? body.rows : []).filter((row): row is string => typeof row === 'string' && offered.has(row))
      if (rows.length === 0) throw new HttpError(400, 'Nothing is picked, or the ticket changed. Open the sheet again')
      if (rows.includes('reply') && item.workId && typeof body.reply === 'string') await updateWork(item.workId, { alertReply: body.reply })
      return { key, item: item.id, outcome, to: sheet.to, rows, results: {}, running: true, at: new Date().toISOString() }
    },
    doRow: (row, run) => doRow(row, item, run.to ?? targetState(run.outcome)),
    after: async (run) => {
      if (run?.results.archive?.state === 'done') await changeMarks((marks) => ({ ...marks, outcomes: { ...marks.outcomes, [item.id]: outcomeLabel(run.outcome, item.kind) } }))
      if (run?.results.archive?.state === 'done') events.note({ type: 'item.closed', by: 'you', item: item.id, ticket: item.ticket ?? undefined, text: `Closed ${item.ticket ?? item.title}` })
      if (item.ticket && run && Object.values(run.results).every((result) => result.state !== 'failed')) await closedAgain(item.ticket, run.at)
      await loadHub(true)
    },
  })
}

export const markItem = async (body: Record<string, unknown>) => {
  const item = await requireItem(body.id)
  const name = item.ticket ?? item.title
  if (typeof body.archived === 'boolean') {
    const at = new Date().toISOString()
    await archive(item, body.archived)
    if (body.archived && item.ticket) {
      await closedAgain(item.ticket, at)
      await loadHub(true).catch(() => undefined)
    }
    if (!body.archived && item.ticket) await openedByYou(item.ticket)
    events.note({ type: 'item.archived', by: currentActor(), item: item.id, text: body.archived ? `Archived ${name}` : `Brought ${name} back` })
  }
  if (typeof body.hold === 'string' || body.hold === null) {
    const why = typeof body.hold === 'string' ? body.hold.trim().slice(0, 300) : ''
    await changeMarks((marks) => {
      const { [item.id]: _before, ...rest } = marks.holds
      return { ...marks, holds: why ? { ...rest, [item.id]: { why, at: new Date().toISOString() } } : rest }
    })
    events.note({ type: 'item.held', by: currentActor(), item: item.id, text: why ? `On hold: ${why}` : 'The hold ended' })
  }
  if (body.skipCheck === true) {
    const key = skipKeyOf(item)
    const why = typeof body.why === 'string' ? body.why.trim().slice(0, 300) : ''
    await changeMarks((marks) => ({ ...marks, skippedChecks: { ...marks.skippedChecks, [key]: new Date().toISOString() }, ...(item.kind === 'feature' ? { skipNotes: { ...marks.skipNotes, [key]: why } } : {}) }))
    events.note({ type: 'item.check-skipped', by: currentActor(), item: item.id, text: skipEvent(item.kind, why) })
  }
  if ((body.featureCheck === 'on' || body.featureCheck === 'off') && item.kind === 'feature' && item.ticket) {
    const on = body.featureCheck === 'on'
    const why = typeof body.why === 'string' ? body.why.trim().slice(0, 300) : ''
    const key = featureId(item.ticket)
    await changeMarks((marks) => ({ ...marks, featureChecks: { ...marks.featureChecks, [key]: { on, at: new Date().toISOString(), why } } }))
    events.note({ type: 'item.feature-check', by: currentActor(), item: item.id, text: choiceEvent(on, why) })
  }
  return { ok: true }
}
