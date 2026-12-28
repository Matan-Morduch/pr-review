import { plainTool } from '../lib/plainRun'
import { useCallback, useEffect, useRef } from 'react'
import { explainPageUrl, type PrData } from '../api'
import { keyPressed } from '../lib/settings'
import type { KeyPress } from '../lib/shortcuts'
import { formatDuration, useElapsed } from '../lib/duration'
import { timeAgo } from '../lib/time'
import type { Walkthrough } from '../review/useWalkthrough'
import { linkToOpen, PLUGIN_TEXT, type WalkthroughKind } from '../review/walkthroughKind'
import { Empty, Segmented } from '../factory/ui/kit'
import { ActionButton } from './ActionButton'

interface Props {
  data: PrData
  walkthrough: Walkthrough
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

const NAME: Record<WalkthroughKind, string> = { code: 'From the code', tests: 'From the tests' }
const ABOUT: Record<WalkthroughKind, { question: string; body: string; working: string }> = {
  code: {
    question: 'How does this change work?',
    body: 'Claude explains the change on one page: background, diagrams, a tour of the code and a short quiz. Best for code you do not know.',
    working: 'Claude is writing the walkthrough page',
  },
  tests: {
    question: 'What does it change for users, and what does no test show?',
    body: 'Claude reads the tests and writes one page: before and after, what ships switched off, what the description says checked against the tests, and the changes no test covers. Best for deciding where to look hard.',
    working: 'Claude is reading the tests and writing the page',
  },
}

export const ExplainTab = ({ data, walkthrough, worktreePath, focus, onToggleFocus }: Props) => {
  const { kind, shown: explain, plugin } = walkthrough
  const { view, run, running, starting, error, failure, ref } = explain
  const lacking = kind === 'tests' && plugin && plugin.state !== 'ready' ? PLUGIN_TEXT[plugin.state] : null
  const unknown = kind === 'tests' && plugin === null
  const repo = `${data.ref.owner}/${data.ref.repo}`
  const elapsed = useElapsed(running ? (run?.startedAt ?? null) : null)
  const page = view?.page ?? null
  const stale = page !== null && page.headSha !== data.pr.headSha
  const frame = useRef<HTMLIFrameElement>(null)
  const hasPage = page !== null
  useEffect(() => {
    if (!hasPage) return
    const wantsToggle = (press: KeyPress & { target?: EventTarget | null }) =>
      keyPressed('fullScreen', press) || (focus && keyPressed('leaveFullScreen', press))
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('.menu-backdrop, .dialog-backdrop') || !wantsToggle(event)) return
      event.preventDefault()
      onToggleFocus()
    }
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const said = event.data as { prReviewKey?: unknown; prReviewLink?: unknown } | null
      const link = linkToOpen(said?.prReviewLink, repo)
      if (link) window.open(link, '_blank', 'noopener')
      const press = said?.prReviewKey
      if (isKeyPress(press) && wantsToggle(press)) onToggleFocus()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('message', onMessage)
    }
  }, [hasPage, focus, onToggleFocus, repo])
  // The page is of another origin to the browser, so it is told, also once it has loaded.
  const tellWidth = useCallback(() => frame.current?.contentWindow?.postMessage({ prReviewWide: focus }, '*'), [focus])
  useEffect(() => tellWidth(), [tellWidth])
  const latestTool = running ? run?.events.filter((event) => event.t === 'tool').slice(-1)[0]?.text : undefined

  return (
    <div className="explain">
      <header className="explain-head">
        <Segmented
          label="Walkthrough"
          choices={(['code', 'tests'] as const).map((value) => ({ value, label: value !== kind && walkthrough.newsOf(value) === 'ready' ? `${NAME[value]} · ready` : NAME[value] }))}
          value={kind}
          onChange={walkthrough.choose}
        />
        {page && (
          <span className={stale ? 'hub-text-changed' : 'muted'}>
            Made {timeAgo(page.generatedAt)} at {page.headSha.slice(0, 7)}
            {stale && ` · the PR is now at ${data.pr.headSha.slice(0, 7)}`}
          </span>
        )}
        <span className="file-spacer" />
        {running ? (
          <button className="btn" onClick={explain.stop}>
            Stop
          </button>
        ) : (
          <ActionButton key={kind} className="btn" onClick={() => explain.generate(worktreePath, lacking !== null).then(() => (kind === 'tests' ? walkthrough.lookAgain() : undefined))} disabled={starting || view === null || unknown}>
            {starting ? (lacking?.busy ?? 'Starting…') : (lacking?.button ?? (page ? 'Generate again' : 'Generate'))}
          </ActionButton>
        )}
      </header>
      {unknown && walkthrough.pluginError && (
        <div className="banner banner-error">
          The machine of this pull request did not answer: {walkthrough.pluginError}{' '}
          <ActionButton className="btn" onClick={walkthrough.lookAgain}>
            Try again
          </ActionButton>
        </div>
      )}
      {error && <div className="banner banner-error">{error}</div>}
      {failure && <div className="banner banner-error">Claude could not make the page. Try again. {failure}</div>}
      {running && (
        <div className="review-status review-status-working">
          <div className="review-status-title">
            <span className="spinner" />
            {ABOUT[kind].working} · {formatDuration(elapsed)}
          </div>
          <div className="muted review-status-tool" title={latestTool}>{latestTool ? plainTool(latestTool) : 'This usually takes several minutes. You can leave this page; it keeps going.'}</div>
        </div>
      )}
      {view && !page && !running && (
        <div className="sf">
          <Empty title={lacking && plugin ? lacking.title(plugin.machine) : ABOUT[kind].question}>{lacking?.body ?? ABOUT[kind].body}</Empty>
        </div>
      )}
      {page && ref && <iframe ref={frame} onLoad={tellWidth} key={`${kind} ${page.generatedAt}`} className="explain-frame" title="Explanation of this PR" sandbox="allow-scripts" src={explainPageUrl(ref, kind, page.generatedAt)} />}
    </div>
  )
}
