import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ParsedDiff } from '../../lib/diff'
import { useTopic } from '../../lib/stream/useTopic'
import { prTopic } from '../../lib/topics'
import { type ViewedState, viewedOf } from '../../lib/viewed'
import type { ReviewCycle, Section } from '../../review/types'
import { call } from '../shell/api'
import { countLines, type LineCount, readText, type StepJudgement } from './steps'

interface Answer {
  steps: StepJudgement[]
}

interface Inputs {
  refKey: string | null
  cycle: ReviewCycle | null
  sections: Section[] | null
  parsed: ReadonlyMap<string, ParsedDiff>
  viewed: ViewedState
}

export interface StepsView {
  of: (id: string) => StepJudgement | null
  isFolded: (id: string) => boolean
  folded: { step: Section; judgement: StepJudgement; lines: number }[]
  count: LineCount
  text: string
  sayLogic: (id: string, on: boolean) => Promise<void>
}

const plain = (step: Section): StepJudgement => ({ id: step.id, tag: step.tag ?? null, label: step.tag === 'mechanical' ? 'claimed mechanical' : (step.tag ?? null), folded: false, fold: null, note: null, yours: false })
const changedLines = (step: Section, parsed: ReadonlyMap<string, ParsedDiff>) =>
  Object.entries(step.keys).reduce((sum, [path, keys]) => {
    const own = new Set(keys)
    return sum + (parsed.get(path)?.lines.filter((line) => line.kind !== 'ctx' && own.has(line.key)).length || (own.size > 0 && parsed.get(path)?.lines.length === 0 ? 1 : 0))
  }, 0)

// The server judges the steps. Until it answered, and for an order it has not seen yet, every step is open.
export const useSteps = ({ refKey, cycle, sections, parsed, viewed }: Inputs): StepsView => {
  const order = useMemo(() => (refKey && sections ? `${refKey}|${cycle?.number}|${cycle?.headSha}|${JSON.stringify(sections.map((step) => [step.id, step.title, step.tag]))}` : null), [refKey, cycle?.number, cycle?.headSha, sections])
  const hasClaims = sections?.some((step) => step.tag === 'mechanical') === true
  const [answer, setAnswer] = useState<{ order: string; steps: StepJudgement[] } | null>(null)
  const load = useCallback(async () => {
    if (!refKey || !order) return
    const { steps } = await call<Answer>(`/review-steps?ref=${encodeURIComponent(refKey)}`)
    setAnswer({ order, steps })
  }, [refKey, order])
  useEffect(() => {
    // The order may be saved a moment after it is on screen.
    const timers = [0, ...(hasClaims ? [3000, 15_000] : [])].map((wait) => window.setTimeout(() => void load().catch(() => undefined), wait))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [load, hasClaims])
  const [repo, number] = (refKey ?? '').split('#')
  useTopic(refKey ? [prTopic({ repo, number: Number(number) }), 'settings', 'step-tags'] : null, load, { downMs: 120_000 })

  const byId = useMemo(() => {
    const judged = new Map(answer?.order === order ? answer?.steps.map((step) => [step.id, step]) : [])
    return new Map((sections ?? []).map((step) => [step.id, judged.get(step.id) ?? plain(step)]))
  }, [answer, order, sections])
  const of = useCallback((id: string) => byId.get(id) ?? null, [byId])
  const isFolded = useCallback((id: string) => byId.get(id)?.folded === true, [byId])
  const folded = useMemo(() => (sections ?? []).flatMap((step) => (isFolded(step.id) ? [{ step, judgement: byId.get(step.id) as StepJudgement, lines: changedLines(step, parsed) }] : [])), [sections, byId, isFolded, parsed])
  const count = useMemo(() => countLines(parsed, sections ?? [], [...byId.values()], (path, key) => viewedOf(viewed, path).has(key)), [parsed, sections, byId, viewed])
  const sayLogic = useCallback(
    async (id: string, on: boolean) => {
      const { steps } = await call<Answer>(`/review-steps/logic?ref=${encodeURIComponent(refKey ?? '')}`, { step: id, on })
      if (order) setAnswer({ order, steps })
    },
    [refKey, order],
  )
  return { of, isFolded, folded, count, text: readText(count), sayLogic }
}
