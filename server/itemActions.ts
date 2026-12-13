import path from 'node:path'
import { closeRowsOf, type CloseRun, isOutcome, nextRow, type Outcome, retried, targetState } from '../src/factory/closeSheet.ts'
import type { ItemDetail } from '../src/factory/itemTypes.ts'
import { currentActor } from './actor.ts'
import { currentRun } from './claude.ts'
import { events } from './events.ts'
import { loadBugDetail, linearStates, loadHub, setTicketState } from './hub.ts'
import { changeMarks, currentItems } from './items.ts'
import { closedAgain } from './reopenStore.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { change, loadWork, removeAlert, runKey, runStep, updateWork } from './work.ts'

const CLOSES_FILE = path.join(DATA_DIR, 'item-closes.json')
const KEY = /^[A-Za-z0-9-]{8,64}$/
const KEEP = 200

const readRuns = async (): Promise<CloseRun[]> => ((await readJson(CLOSES_FILE)) as { runs?: CloseRun[] } | null)?.runs ?? []

let writing: Promise<unknown> = Promise.resolve()
const changeRuns = (apply: (runs: CloseRun[]) => CloseRun[]): Promise<CloseRun[]> => {
  const next = writing.then(async () => {
    const runs = apply(await readRuns()).slice(-KEEP)
    await writeJson(CLOSES_FILE, { runs })
    return runs
  })
  writing = next.catch(() => undefined)
  return next
}
const patchRun = (key: string, apply: (run: CloseRun) => CloseRun) => changeRuns((runs) => runs.map((run) => (run.key === key ? apply(run) : run)))

const requireItem = async (id: unknown): Promise<ItemDetail> => {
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

export const loadClose = async (url: URL) => {
  const item = await requireItem(url.searchParams.get('id'))
  const key = url.searchParams.get('key')
  const run = (await readRuns()).find((candidate) => candidate.key === key && candidate.item === item.id) ?? null
  if (run) return { run: { ...run, running: active.has(run.key) } }
  const outcome = url.searchParams.get('outcome')
  const [work, state] = await Promise.all([workOf(item), ticketNow(item.ticket)])
  return { run: null, ticketState: state?.name ?? null, reply: work?.alert?.reply ?? '', rows: closeRowsOf(item, work, state, isOutcome(outcome) ? outcome : 'fixed') }
}

const active = new Set<string>()
const REPLY_POLL_MS = 500

const sendReply = async (id: string): Promise<string> => {
  const before = await loadWork(id)
  if (before.replySentAt) return 'was already sent'
  await runStep(id, { step: 'reply' })
  while (currentRun(runKey(id, false))?.status === 'running') await new Promise((resolve) => setTimeout(resolve, REPLY_POLL_MS))
  // The result is written right after the run ends.
  for (let tries = 0; tries < 20; tries += 1) {
    const after = await loadWork(id)
    if (after.replySentAt) return 'posted'
    if (after.step?.status === 'error') throw new Error(after.step.error ?? 'Claude could not post it')
    await new Promise((resolve) => setTimeout(resolve, REPLY_POLL_MS))
  }
  throw new Error('Could not tell whether it was posted. Look at the thread before you retry')
}

const doRow = async (row: string, item: ItemDetail, outcome: Outcome): Promise<string> => {
  if (row === 'reply' && item.workId) return sendReply(item.workId)
  if (row === 'move' && item.ticket) return setTicketState(item.ticket, targetState(outcome))
  if (row.startsWith('cancel:')) return setTicketState(row.slice('cancel:'.length), 'Canceled')
  if (row.startsWith('flag:') && item.workId) {
    await updateWork(item.workId, { closeTick: { id: row, on: true } })
    return 'ticked'
  }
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
  await changeMarks((marks) => {
    const { [item.id]: _before, ...rest } = marks.archived
    return { ...marks, archived: on ? { ...rest, [item.id]: new Date().toISOString() } : rest }
  })
}

const work = async (key: string, item: ItemDetail) => {
  for (;;) {
    const run = (await readRuns()).find((candidate) => candidate.key === key)
    const row = run ? nextRow(run) : null
    if (!run || !row) break
    await patchRun(key, (current) => ({ ...current, results: { ...current.results, [row]: { state: 'running', note: '' } } }))
    const result = await doRow(row, item, run.outcome).then(
      (note) => ({ state: 'done' as const, note }),
      (error: unknown) => ({ state: 'failed' as const, note: (error instanceof Error ? error.message : String(error)).slice(0, 240) }),
    )
    await patchRun(key, (current) => ({ ...current, results: { ...current.results, [row]: result } }))
  }
  const run = (await readRuns()).find((candidate) => candidate.key === key)
  if (item.ticket && run && Object.values(run.results).every((result) => result.state !== 'failed')) await closedAgain(item.ticket, run.at)
  if (run?.results.archive?.state === 'done') events.note({ type: 'item.closed', by: 'you', item: item.id, ticket: item.ticket ?? undefined, text: `Closed ${item.ticket ?? item.title}` })
  await loadHub(true).catch(() => undefined)
}

// The key belongs to one opening of the sheet: the same click sent twice finds its run instead of writing again.
export const closeItem = async (body: Record<string, unknown>) => {
  const item = await requireItem(body.id)
  const key = String(body.key ?? '')
  const outcome = body.outcome
  if (!KEY.test(key) || !isOutcome(outcome)) throw new HttpError(400, 'Pick how it ended')
  if (active.has(key)) return { started: false }
  active.add(key)
  try {
    const known = (await readRuns()).find((run) => run.key === key)
    if (known && known.item !== item.id) throw new HttpError(409, 'This close belongs to another item')
    if (known) await patchRun(key, retried)
    else {
      const [view, state] = await Promise.all([workOf(item), ticketNow(item.ticket)])
      const offered = new Set(closeRowsOf(item, view, state, outcome).map((row) => row.id))
      const rows = (Array.isArray(body.rows) ? body.rows : []).filter((row): row is string => typeof row === 'string' && offered.has(row))
      if (rows.length === 0) throw new HttpError(400, 'Nothing is picked, or the ticket changed. Open the sheet again')
      if (rows.includes('reply') && item.workId && typeof body.reply === 'string') await updateWork(item.workId, { alertReply: body.reply })
      await changeRuns((runs) => [...runs, { key, item: item.id, outcome, rows, results: {}, running: true, at: new Date().toISOString() }])
    }
  } catch (error) {
    active.delete(key)
    throw error
  }
  void work(key, item)
    .catch((error: unknown) => console.error(`[pr-review] closing ${item.id} stopped`, error))
    .finally(() => active.delete(key))
  return { started: true }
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
  return { ok: true }
}
