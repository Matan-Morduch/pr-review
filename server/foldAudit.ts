import path from 'node:path'
import { events } from './events.ts'
import { correctStep, onStepsFolded, stopFold } from './reviewSteps.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { registerTimer } from './timers.ts'
import type { FoldAuditFact } from '../src/factory/inboxTypes.ts'
import { FOLD_LABEL } from '../src/factory/mechanical.ts'
import { type Audit, FOLD_AUDIT, type FoldStore, openAudit, WHY_FOLDED, withAuditOfDay, withFolded, withVerdict } from '../src/factory/review/foldAudit.ts'
import { parsePrRef } from '../src/lib/prRef.ts'

const FILE = path.join(DATA_DIR, 'fold-audit.json')
const EVERY_MS = 10 * 60_000

const read = async (): Promise<FoldStore> => {
  const stored = (await readJson(FILE)) as Partial<FoldStore> | null
  return { pool: stored?.pool ?? [], audits: stored?.audits ?? [] }
}
let writing: Promise<unknown> = Promise.resolve()
const change = (apply: (store: FoldStore) => FoldStore): Promise<FoldStore> => {
  const next = writing.then(async () => {
    const before = await read()
    const after = apply(before)
    if (after !== before) await writeJson(FILE, after)
    return after
  })
  writing = next.catch(() => undefined)
  return next
}

const today = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

onStepsFolded((steps) => change((store) => withFolded(store, steps, new Date().toISOString())))
registerTimer({ name: 'fold-audit', label: 'Daily check of a folded step', everyMs: EVERY_MS, safety: 'harmless', run: () => change((store) => withAuditOfDay(store, today(), new Date().toISOString())) })

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

export const foldAuditFact = async (): Promise<FoldAuditFact | null> => {
  const audit = openAudit(await read())
  const [repo, number] = (audit?.step.pr ?? '').split('#')
  return audit ? { repo, number: Number(number), step: lowerFirst(audit.step.note), at: audit.pickedAt, check: { label: 'Check', kind: 'open', href: '?at=inbox&check=fold' } } : null
}

const viewOf = (audit: Audit | null) => ({ audit: audit && { id: audit.id, pickedAt: audit.pickedAt, why: WHY_FOLDED[audit.step.kind], ...audit.step } })

const answer = async (body: Record<string, unknown>) => {
  const { id, verdict } = body
  if (typeof id !== 'string' || (verdict !== 'fine' && verdict !== 'logic')) throw new HttpError(400, 'Was the fold fine, or did it hide logic?')
  const audit = (await read()).audits.find((candidate) => candidate.id === id)
  if (!audit) throw new HttpError(404, 'That check is not there any more')
  if (audit.verdict !== null) return viewOf(openAudit(await read()))
  const { step } = audit
  const kind = FOLD_LABEL[step.kind]
  await change((store) => withVerdict(store, id, verdict, new Date().toISOString()))
  const hidLogic = verdict === 'logic'
  if (hidLogic) {
    await stopFold(step.kind, { pr: step.pr, step: step.title })
    const ref = parsePrRef(step.pr, '')
    if (ref) await correctStep(ref, step.key, { title: step.title, path: step.files[0]?.path ?? '', was: 'mechanical' })
  }
  events.note({ type: FOLD_AUDIT, pr: step.pr, text: hidLogic ? `The folded step "${step.title}" hid logic: no ${kind} folds until you turn it on again` : `You checked the folded step "${step.title}": it was mechanical`, data: { kind: step.kind, hidLogic, step: step.title } })
  return viewOf(openAudit(await read()))
}

export const foldAuditRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  if (url.pathname === '/fold-audit' && method === 'GET') return viewOf(openAudit(await read()))
  if (url.pathname === '/fold-audit' && method === 'POST') return answer(await body())
  throw new HttpError(404, 'Unknown fold audit route')
}

