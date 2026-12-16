import { approvePlan, askPart, askText, markPart, openReview, planReview, REVIEW_PARTS, type ReviewPart } from '../src/work/planReview.ts'
import { buildSlices } from './nextSlices.ts'
import { HttpError } from './store.ts'
import { change, loadWork, runStep, withFreshPrints } from './work.ts'

const MAX_ASK = 4000

const partOf = (value: unknown): ReviewPart => {
  if (typeof value !== 'string' || !(REVIEW_PARTS as readonly string[]).includes(value)) throw new HttpError(400, 'Name a part of the plan: spec, design, tasks or split')
  return value as ReviewPart
}

const guarded = <T>(work: () => T): T => {
  try {
    return work()
  } catch (error) {
    throw new HttpError(409, error instanceof Error ? error.message : String(error))
  }
}

export const changePlanReview = async (body: Record<string, unknown>) => {
  const item = await loadWork(typeof body.id === 'string' ? body.id : '')
  const at = new Date().toISOString()
  const state = planReview(item).state
  if (state === 'none') throw new HttpError(409, 'There is no plan with slices to review yet')
  if (body.do === 'open') {
    if (state !== 'launched') return { ok: true }
    await change(item.id, (current) => openReview(current, at))
    return { ok: true }
  }
  if (state === 'launched') throw new HttpError(409, 'Open a review of this plan first')
  if (body.do === 'mark') {
    const part = partOf(body.part)
    const fresh = await withFreshPrints(item)
    await change(fresh.id, (current) => markPart(current, part, at))
    return { ok: true }
  }
  if (body.do === 'ask') {
    const part = partOf(body.part)
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_ASK) : ''
    if (!text) throw new HttpError(400, 'Write what should change first')
    const fresh = await withFreshPrints(item)
    await change(fresh.id, (current) => askPart(current, part, text, at))
    await runStep(item.id, { step: 'ask', text: askText(part, text), queue: true })
    return { ok: true }
  }
  if (body.do === 'approve') {
    if (item.running && !item.launch) throw new HttpError(409, 'Claude is still changing the plan. Approve it once it is done.')
    const fresh = await withFreshPrints(item)
    guarded(() => approvePlan(fresh, at))
    await change(fresh.id, (current) => guarded(() => approvePlan(current, at)))
    if (body.build === true && !fresh.launch) await buildSlices({ id: fresh.id })
    return { ok: true }
  }
  throw new HttpError(400, 'Say what to do: open, mark, ask or approve')
}
