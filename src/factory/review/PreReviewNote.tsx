import { useCallback, useEffect, useState } from 'react'
import { useTopic } from '../../lib/stream/useTopic'
import { prTopic } from '../../lib/topics'
import { call } from '../shell/api'
import type { Notice } from '../../components/pr/StateBar'
import { Btn } from '../ui/kit'
import { type Finding, type PreReview, requestText } from './preReview'
import './stepTags.css'

export type PreReviewView = Pick<PreReview, 'state' | 'note' | 'findings' | 'sha'>

export interface PreReviewControl {
  view: PreReviewView | null
  running: boolean
  start: () => Promise<void>
  stop: () => Promise<void>
  // You asked for it on this page, so you see how it ended, whatever it found.
  asked: boolean
  forget: () => void
}

export const usePreReview = (refKey: string | null): PreReviewControl => {
  const [held, setHeld] = useState<{ ref: string; view: PreReviewView | null } | null>(null)
  const load = useCallback(async () => {
    if (!refKey) return
    const { preReview } = await call<{ preReview: PreReviewView | null }>(`/pre-review?ref=${encodeURIComponent(refKey)}`)
    setHeld({ ref: refKey, view: preReview })
  }, [refKey])
  useEffect(() => void load().catch(() => undefined), [load])
  const [repo, number] = (refKey ?? '').split('#')
  useTopic(refKey ? [prTopic({ repo, number: Number(number) })] : null, load, { downMs: 60_000 })
  const [askedFor, setAskedFor] = useState<string | null>(null)
  const post = (act: 'run' | 'stop') => async () => {
    await call(`/pre-review/${act}?ref=${encodeURIComponent(refKey ?? '')}`, {})
    await load()
  }
  const view = held?.ref === refKey ? held.view : null
  return {
    view,
    running: view !== null && ['waiting', 'running', 'fixing'].includes(view.state),
    start: () => {
      setAskedFor(refKey)
      return post('run')()
    },
    stop: post('stop'),
    asked: askedFor !== null && askedFor === refKey,
    forget: () => setAskedFor(null),
  }
}

const placeText = ({ path, line }: Finding) => (path ? `${path.slice(path.lastIndexOf('/') + 1)}${line ? `:${line}` : ''}` : 'the whole change')

interface Props {
  control: PreReviewControl
  headSha: string
  started: boolean
  asked: readonly string[]
  onAsk: (finding: Finding, text: string) => void
  // The state of the PR already says that it runs, with a Stop.
  inState: boolean
}

const CLOSED_KEY = 'pr-review.pre-review-closed'
const readClosed = (): string[] => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(CLOSED_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((sha): sha is string => typeof sha === 'string') : []
  } catch {
    return []
  }
}

/** What a fresh session found in the PR before you opened it: a row of the strip, with the findings under it. */
export const usePreReviewNotice = ({ control, headSha, started, asked, onAsk, inState }: Props): Notice | null => {
  const [closed, setClosed] = useState(readClosed)
  const { view } = control
  if (!view || (closed.includes(view.sha) && !control.asked)) return null
  const reading = view.state === 'running'
  const working = reading || view.state === 'fixing'
  const isPlain = view.findings.length === 0
  if (reading && inState) return null
  if (isPlain && !working && ((started && !control.asked) || view.state === 'waiting')) return null
  const close = () => {
    const next = [...closed.slice(-50), view.sha]
    window.localStorage.setItem(CLOSED_KEY, JSON.stringify(next))
    setClosed(next)
    control.forget()
  }
  return {
    id: 'pre-review',
    label: reading ? 'Claude checks it first' : view.note || 'Claude checked it first',
    sub: view.sha !== headSha && !working ? 'before the newest commits' : undefined,
    shape: working ? 'moving' : isPlain ? 'done' : 'needs-you',
    actions: [...(reading ? [{ label: 'Stop', look: 'ghost' as const, run: control.stop }] : []), ...(working ? [] : [{ label: 'Hide', look: 'ghost' as const, run: close }])],
    body: isPlain ? undefined : (
      <ul className="pre-review" aria-label="What Claude found">
        {view.findings.map((finding) => {
          const text = requestText(finding)
          return (
            <li key={text}>
              <span>
                <code title={finding.path ?? undefined}>{placeText(finding)}</code> {finding.text}
              </span>
              {view.state !== 'fixing' && (
                <Btn onClick={() => onAsk(finding, text)} disabled={asked.includes(text)}>
                  {asked.includes(text) ? 'Requested' : 'Request a change'}
                </Btn>
              )}
            </li>
          )
        })}
      </ul>
    ),
  }
}
