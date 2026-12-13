import { ScreenFullIcon, ScreenNormalIcon } from '@primer/octicons-react'
import { useEffect, useRef } from 'react'
import { explainPageUrl, type PrData } from '../api'
import { keyHint, keyPressed } from '../lib/settings'
import type { KeyPress } from '../lib/shortcuts'
import { formatDuration, useElapsed } from '../lib/duration'
import { timeAgo } from '../lib/time'
import type { Explain } from '../review/useExplain'
import { ActionButton } from './ActionButton'

interface Props {
  data: PrData
  explain: Explain
  worktreePath: () => Promise<string>
  focus: boolean
  onToggleFocus: () => void
}

const isKeyPress = (value: unknown): value is KeyPress => {
  if (typeof value !== 'object' || value === null) return false
  const press = value as Record<string, unknown>
  return (
    typeof press.code === 'string' &&
    typeof press.metaKey === 'boolean' &&
    typeof press.ctrlKey === 'boolean' &&
    typeof press.altKey === 'boolean' &&
    typeof press.shiftKey === 'boolean'
  )
}

export const ExplainTab = ({ data, explain, worktreePath, focus, onToggleFocus }: Props) => {
  const { view, run, running, starting, error, failure, ref } = explain
  const elapsed = useElapsed(running ? (run?.startedAt ?? null) : null)
  const page = view?.page ?? null
  const stale = page !== null && page.headSha !== data.pr.headSha
  const frame = useRef<HTMLIFrameElement>(null)
  const hasPage = page !== null
  useEffect(() => {
    if (!hasPage) return
    const wantsToggle = (press: KeyPress & { target?: EventTarget | null }) =>
      keyPressed('fullScreen', press) || keyPressed('fullScreenAlt', press) || (focus && keyPressed('leaveFullScreen', press))
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('.menu-backdrop, .dialog-backdrop') || !wantsToggle(event)) return
      event.preventDefault()
      onToggleFocus()
    }
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const press = (event.data as { prReviewKey?: unknown } | null)?.prReviewKey
      if (isKeyPress(press) && wantsToggle(press)) onToggleFocus()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('message', onMessage)
    }
  }, [hasPage, focus, onToggleFocus])
  const latestTool = running ? run?.events.filter((event) => event.t === 'tool').slice(-1)[0]?.text : undefined

  return (
    <div className="explain">
      <header className="explain-head">
        <strong>Explain diff</strong>
        {page && (
          <span className={stale ? 'hub-text-changed' : 'muted'}>
            Generated {timeAgo(page.generatedAt)} at {page.headSha.slice(0, 7)}
            {stale && ` · the PR is now at ${data.pr.headSha.slice(0, 7)}`}
          </span>
        )}
        <span className="file-spacer" />
        {running ? (
          <button className="btn" onClick={explain.stop}>
            Stop
          </button>
        ) : (
          <ActionButton className={page && !stale ? 'btn' : 'btn btn-primary'} onClick={() => explain.generate(worktreePath)} disabled={starting || view === null}>
            {starting ? 'Starting…' : page ? 'Generate again' : 'Generate'}
          </ActionButton>
        )}
        {page && (
          <button
            className="icon-button"
            onClick={onToggleFocus}
            title={focus ? `Leave full screen${keyHint('leaveFullScreen', 'fullScreen', 'fullScreenAlt')}` : `Full screen: only the explanation${keyHint('fullScreen', 'fullScreenAlt')}`}
            aria-label={focus ? 'Leave full screen' : 'Full screen'}
            aria-pressed={focus}
          >
            {focus ? <ScreenNormalIcon size={16} /> : <ScreenFullIcon size={16} />}
          </button>
        )}
      </header>
      {error && <div className="banner banner-error">{error}</div>}
      {failure && <div className="banner banner-error">The last run failed: {failure}</div>}
      {running && (
        <div className="review-status review-status-working">
          <div className="review-status-title">
            <span className="spinner" />
            Claude is writing the explanation · {formatDuration(elapsed)}
          </div>
          <div className="muted review-status-tool">{latestTool ?? 'This usually takes several minutes. You can leave this tab; it keeps going.'}</div>
        </div>
      )}
      {view && !page && !running && (
        <div className="empty">
          No explanation yet. Generate runs the explain-diff skill on this PR's machine and shows the page here: background, intuition with diagrams, a
          code walkthrough and a five-question quiz.
        </div>
      )}
      {page && ref && <iframe ref={frame} key={page.generatedAt} className="explain-frame" title="Explanation of this PR" sandbox="allow-scripts" src={explainPageUrl(ref, page.generatedAt)} />}
    </div>
  )
}
