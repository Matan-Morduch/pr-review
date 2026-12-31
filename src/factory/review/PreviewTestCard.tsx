import { useCallback, useEffect, useState } from 'react'
import type { JobView } from '../../api'
import { AskAboutBug } from '../../hub/AskAboutBug'
import { bugContext } from '../../hub/devtest'
import type { JobRequest } from '../../hub/jobs'
import { bugsOf, isOldTest } from '../../hub/autoPreview'
import { MediaStrip } from '../../hub/MediaViewer'
import { blockedByConflict, cardActionsOf, CHECK_LABEL, type Check, type ConflictFixShown, galleryOf, type Line, type MergeStage, mergeNoteOf, notGreenOf, phaseWords, type PreviewTest, reviewCommentOf, untestedMergeOf } from '../../hub/previewTest'
import { closeDraft, draftId, draftText, openDraft, writeDraft } from '../../lib/drafts'
import { useTopic } from '../../lib/stream/useTopic'
import type { Notice } from '../../components/pr/StateBar'
import { call } from '../shell/api'
import { SecretEntry } from '../signin/SecretEntry'
import { Btn, Mark } from '../ui/kit'
import type { VideosShown } from '../../hub/previewVideos'
import type { FixProgress } from '../../hub/fixProgress'
import { ConflictFix } from './ConflictFix'
import { FixProgressBar } from './FixProgressBar'
import { PreviewPictures } from './PreviewPictures'
import { PreviewVideos } from './PreviewVideos'
import './previewTest.css'

export interface PreviewView {
  offered: boolean
  url: string | null
  // It starts by itself: what it waits for.
  soon: string | null
  test: PreviewTest | null
  lines: Line[]
  removed: { id: string; title: string }[]
  working: boolean
  mergeEnabled: boolean
  score: string
  runs: { id: string; state: string; sha: string; retest: boolean; runUrl: string; failure: string }[]
  conflictFix: ConflictFixShown | null
  videos: VideosShown | null
  progress: FixProgress | null
}

export interface PreviewControl {
  view: PreviewView | null
  start: () => Promise<unknown>
  post: (path: string, body: Record<string, unknown>) => Promise<unknown>
}

export const usePreviewTest = (refKey: string | null): PreviewControl => {
  const [held, setHeld] = useState<{ ref: string; view: PreviewView } | null>(null)
  const path = refKey ? `/preview-test?ref=${encodeURIComponent(refKey)}` : null
  const load = useCallback(async () => {
    if (!path || !refKey) return
    const view = await call<PreviewView>(path)
    setHeld({ ref: refKey, view })
  }, [path, refKey])
  useEffect(() => void load().catch(() => undefined), [load])
  const view = held?.ref === refKey ? held.view : null
  // While it works the case lines arrive with the run's own text, so its activity is followed too.
  useTopic(refKey ? ['preview-tests', 'jobs', 'runs', ...(view?.working || view?.videos?.state === 'making' ? ['activity'] : [])] : null, load, { downMs: 30_000 })
  const post = useCallback(
    async (to: string, body: Record<string, unknown>) => {
      const next = await call<PreviewView>(`/preview-test${to}?ref=${encodeURIComponent(refKey ?? '')}`, body)
      if (refKey) setHeld({ ref: refKey, view: next })
    },
    [refKey],
  )
  return { view, start: () => post('/start', {}), post }
}

const STATE_WORDS: Record<Line['state'], string> = { grey: 'not tested yet', green: 'passed', red: 'bug', yellow: 'retesting', setup: 'setup problem', 'not-a-bug': 'not a bug' }

const CheckRow = ({ check, machine, onToken, anyway, conflictFix }: { check: Check; machine: string; onToken?: () => unknown; anyway?: () => unknown; conflictFix?: { shown: ConflictFixShown; fix: () => unknown } }) => (
  <li className={check.skipped ? 'pt-check skipped' : check.ok ? 'pt-check ok' : 'pt-check'}>
    <span aria-hidden="true">{check.skipped ? '⤼' : check.ok ? '✓' : '✗'}</span> <b>{CHECK_LABEL[check.name]}</b> <span>{check.text}</span>
    {anyway && (
      <Btn look="ghost" title="Starts the dev test with this backend not merged on demo; the other checks still run" onClick={anyway}>
        Test anyway
      </Btn>
    )}
    {conflictFix && <ConflictFix {...conflictFix} />}
    {check.needsToken && machine && onToken && (
      <SecretEntry kind="demo-backoffice" machine={machine} title={`Demo Backoffice token for ${machine}`} label="Demo Backoffice key" onSaved={onToken}>
        <ol>
          <li>Sign in to demo Backoffice in Chrome.</li>
          <li>Press F12, open Application, then Cookies, and pick the Backoffice address.</li>
          <li>Copy the value of BoAuthToken and paste it here.</li>
        </ol>
      </SecretEntry>
    )}
  </li>
)

interface LineProps {
  line: Line
  test: PreviewTest
  working: boolean
  edit: boolean
  control: PreviewControl
  onAddToReview: (text: string) => unknown
  asked: readonly string[]
}

const LineRow = ({ line, test, working, edit, control, onAddToReview, asked }: LineProps) => {
  const [asking, setAsking] = useState(false)
  const [jobs, setJobs] = useState<JobView[]>([])
  const loadJobs = useCallback(async () => setJobs((await call<{ jobs: JobView[] }>(`/jobs?ticket=${encodeURIComponent(test.ticket)}`)).jobs), [test.ticket])
  useTopic(asking ? ['jobs'] : null, loadJobs)
  const act = (body: Record<string, unknown>) => control.post('/line', { ...body, id: line.id })
  const review = reviewCommentOf(line)
  const bug = line.state === 'red'
  const context = line.bug && line.jobId ? bugContext(line.bug, line.jobId) : `${line.title}: ${line.note}`
  const pictures = line.jobId && line.media.length > 0 && (
    <>
      <b>Pictures ({line.media.length})</b>
      <MediaStrip jobId={line.jobId} media={line.media} />
    </>
  )
  return (
    <details className={`pt-line ${line.state}`} open={bug && line.fix?.stage === 'failed' ? true : undefined}>
      <summary>
        <i aria-hidden="true" />
        <span>{line.title}</span>
        <em>{line.fix && line.state === 'yellow' ? line.note : STATE_WORDS[line.state]}</em>
      </summary>
      <div className="pt-more">
        {bug && (
          <>
            <p>
              <b>What went wrong:</b> {line.bug?.actual || line.note || 'see the pictures'}
              {line.bug?.summary && line.bug.summary !== line.bug.actual ? ` · ${line.bug.summary}` : ''}
            </p>
            {line.bug?.expected && (
              <p>
                <b>Expected:</b> {line.bug.expected}
              </p>
            )}
            {pictures}
            {line.fix?.stage === 'failed' && <p className="pt-warn">{line.note}</p>}
            <div className="pt-buttons">
              <Btn look="ghost" onClick={() => setAsking((open) => !open)}>
                Ask…
              </Btn>
              {edit && <Btn onClick={() => act({ act: 'not-a-bug' })}>Not a bug</Btn>}
              {!edit ? null : test.mine ? (
                <Btn look="primary" disabled={working} title={working ? 'Wait until the test has finished' : 'One commit on this PR’s branch, then it is tested again by itself'} onClick={() => control.post('/fix', { id: line.id })}>
                  Fix it in this PR
                </Btn>
              ) : (
                <Btn look="primary" disabled={asked.includes(review)} onClick={() => onAddToReview(review)}>
                  {asked.includes(review) ? 'Change requested' : 'Request a change'}
                </Btn>
              )}
            </div>
            {asking && <AskAboutBug bug={`${test.pr} ${line.id}`} context={context} jobs={jobs} ask={(request: JobRequest) => call(`/jobs?ticket=${encodeURIComponent(test.ticket)}`, request).then(loadJobs)} />}
          </>
        )}
        {line.state === 'setup' && (
          <>
            <p>
              <b>Setup problem:</b> {line.note}
            </p>
            <p className="sf-muted">Not a bug in this PR: fix what is missing on the machine, then retest this line.</p>
            {edit && (
              <div className="pt-buttons">
                <Btn onClick={() => act({ act: 'not-a-bug' })}>Not a bug</Btn>
                <Btn look="primary" disabled={working} title={working ? 'Wait until the test has finished' : 'Runs only this line again, on the same commit'} onClick={() => control.post('/retest-line', { id: line.id })}>
                  Retest this line
                </Btn>
              </div>
            )}
          </>
        )}
        {line.state === 'yellow' && line.fix && (
          <p>
            {line.fix.stage === 'fixing'
              ? 'Claude is committing the fix to this PR’s branch.'
              : line.fix.stage === 'retesting'
                ? 'Claude is testing this case again now.'
                : test.retest?.stuck
                  ? `The fix is in commit ${line.fix.commit.slice(0, 7)}. It is not tested again yet: the box at the top says why.`
                  : `The fix is in commit ${line.fix.commit.slice(0, 7)}. GitHub builds a new preview, then this case runs again by itself.`}
          </p>
        )}
        {line.state === 'green' && line.note && <p>{line.note}</p>}
        {edit && line.state === 'not-a-bug' && (
          <div className="pt-buttons">
            <Btn look="ghost" onClick={() => act({ act: 'bug-again' })}>
              It is a bug
            </Btn>
          </div>
        )}
        {line.state === 'grey' && line.note && <p>{line.note}</p>}
        {!bug && pictures}
        {edit && (
          <div className="pt-buttons">
            <Btn look="ghost" onClick={() => act({ act: 'remove' })} title="It is left out of the next run">
              Remove this line
            </Btn>
          </div>
        )}
      </div>
    </details>
  )
}

const AlsoTest = ({ control, refKey }: { control: PreviewControl; refKey: string }) => {
  const id = draftId('preview-also', refKey)
  const [text, setText] = useState<string | null>(() => draftText(id))
  const keep = (next: string | null) => {
    setText(next)
    if (next === null) closeDraft(id)
    else writeDraft(id, next)
  }
  if (text === null)
    return (
      <Btn
        look="ghost"
        onClick={() => {
          openDraft(id)
          setText('')
        }}
      >
        Also test…
      </Btn>
    )
  const send = () => (text.trim() ? control.post('/line', { act: 'add', text }).then(() => keep(null)) : undefined)
  return (
    <div className="pt-also">
      <input
        autoFocus
        value={text}
        placeholder="What else to test, for example: the layout at mobile width"
        aria-label="Also test"
        onChange={(event) => keep(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') void send()
          if (event.key === 'Escape') keep(null)
        }}
      />
      <Btn look="ghost" onClick={() => keep(null)}>
        Cancel
      </Btn>
      <Btn onClick={send} disabled={!text.trim()}>
        Add
      </Btn>
    </div>
  )
}

interface Props {
  refKey: string
  control: PreviewControl
  mine: boolean
  onMerge: () => unknown
  merge: MergeStage
  headSha: string
  onAddToReview: (text: string) => unknown
  asked: readonly string[]
}

/** The dev test of this PR on its own preview: one line per change it makes, and the merge once none is a bug. */
const MergeState = ({ merge }: { merge: 'merging' | 'merged' }) =>
  merge === 'merging' ? (
    <span className="pt-merging" title="In the merge queue: Stop merging is in the bar above">
      Merging…
    </span>
  ) : (
    <span className="pt-merging done">Merged</span>
  )

const MERGE_ANYWAY_HINT = 'Approves the current commit and puts it in the merge queue like any PR, without the preview dev test'
const MergeAnyway = ({ offer, onMerge }: { offer: { label: string; confirm: string | null }; onMerge: () => unknown }) => {
  const [asking, setAsking] = useState(false)
  if (asking && offer.confirm)
    return (
      <span className="pt-confirm" role="group" aria-label="Merge anyway?">
        <span>{offer.confirm}</span>
        <Btn look="ghost" onClick={() => setAsking(false)}>
          Cancel
        </Btn>
        <Btn look="danger" onClick={() => Promise.resolve(onMerge()).finally(() => setAsking(false))}>
          Merge anyway
        </Btn>
      </span>
    )
  return (
    <Btn look="ghost" title={MERGE_ANYWAY_HINT} onClick={offer.confirm ? () => setAsking(true) : onMerge}>
      {offer.label}
    </Btn>
  )
}

/** Before there is a test: one line in the list of the strip that starts it. */
export const previewOffer = ({ control, mine, onMerge, merge, onStart }: Pick<Props, 'control' | 'mine' | 'onMerge' | 'merge'> & { onStart: () => unknown }): Notice | null => {
  const { view } = control
  if (!view?.offered || view.test) return null
  const facts = { stage: merge, tested: false, mergeEnabled: view.mergeEnabled, notGreen: 0 }
  const untested = untestedMergeOf({ ...facts, offered: true, mine })
  return {
    id: 'preview-offer',
    label: 'Preview test',
    sub: mergeNoteOf(facts) ?? (view.soon ? `Starts by itself: ${view.soon}` : null) ?? `${view.url?.replace('https://', '') ?? ''} · checks the backend and the preview first · never merges by itself`,
    shape: 'waiting',
    actions: merge ? [] : [...(untested ? [{ label: untested.label, look: 'ghost' as const, hint: MERGE_ANYWAY_HINT, run: onMerge }] : []), { label: view.soon ? 'Test it now' : 'Test on preview', leaves: true, run: onStart }],
  }
}

/** The bugs it found, for whoever is on another tab. */
export const previewBugs = ({ control, starting, onOpen }: { control: Props['control']; starting: boolean; onOpen: () => unknown }): Notice | null => {
  const bugs = control.view && !control.view.working ? bugsOf(control.view) : null
  if (!bugs) return null
  // Once you review, the next step stays the main button.
  return { id: 'preview-bugs', label: `Not ready: ${bugs}`, sub: 'found by the test on its preview', shape: 'needs-you', ...(starting ? { leadsFrom: 'no-order' as const } : {}), actions: [{ label: 'See the bugs', look: 'primary', leaves: true, run: onOpen }] }
}

/** The tab before there is a test. */
export const NoPreviewTest = ({ control, canStart, onStart }: { control: Props['control']; canStart: boolean; onStart: () => unknown }) => {
  const { view } = control
  if (view?.test) return null
  return (
    <section className="sf sf-card preview-test" aria-label="Preview test">
      <b>{!view ? 'Loading…' : view.offered ? 'Not tested yet' : 'Nothing to test here'}</b>
      {view && (
        <p className="sf-muted pt-none">
          {!view.offered ? 'Only a pull request with frontend code and no backend code has a preview that can be tested.' : view.soon ? `Starts by itself: ${view.soon}.` : 'Claude opens the preview, tries what this pull request changes, and shows each result here with pictures.'}
        </p>
      )}
      {view?.offered && canStart && (
        <div>
          <Btn look="primary" onClick={onStart}>
            {view.soon ? 'Test it now' : 'Test on preview'}
          </Btn>
        </div>
      )}
    </section>
  )
}

export const PreviewTestCard = ({ refKey, control, mine, onMerge, merge, headSha, onAddToReview, asked }: Props) => {
  const { view } = control
  if (!view?.test) return null
  const { test } = view
  const stale = merge === null && isOldTest(view, headSha)
  const canMerge = view.mergeEnabled && !stale
  const facts = { stage: merge, tested: true, stale, mergeEnabled: canMerge, notGreen: notGreenOf(view.lines) }
  const untested = untestedMergeOf({ ...facts, offered: view.offered, mine })
  const note = mergeNoteOf(facts)
  const last = view.runs.at(-1)
  const conflict = blockedByConflict(test)
  const tone = view.working ? 'moving' : test.phase === 'blocked' || conflict ? 'stopped' : view.lines.some((line) => line.state === 'red' || line.state === 'setup') ? 'you' : canMerge ? 'done' : 'waiting'
  const phase = phaseWords(test)
  const actions = cardActionsOf({ stage: merge, offered: view.offered, mine, working: view.working, phase: test.phase, conflict, yellow: view.lines.some((line) => line.state === 'yellow') })
  return (
    <section className="sf sf-card preview-test" aria-label="Preview test">
      <header>
        <Mark tone={tone} />
        <b>Preview test{view.score ? ` · ${view.score}` : phase ? ` · ${phase}` : ''}</b>
        <span className="sf-muted">
          {test.url.replace('https://', '')} · commit {test.testedSha.slice(0, 7)} · Playwright on {test.machine || 'the project’s machine'}
        </span>
      </header>
      {test.checks.some((check) => test.phase !== 'testing' || check.skipped) && (
        <ul className="pt-checks" aria-label="Checks before it starts">
          {test.checks
            .filter((check) => test.phase !== 'testing' || check.skipped)
            .map((check) => (
              <CheckRow
                key={check.name}
                check={check}
                machine={test.machine}
                onToken={actions.testAgain ? control.start : undefined}
                anyway={actions.edit && test.phase === 'blocked' && check.name === 'backend' && !check.ok ? () => control.post('/anyway', {}) : undefined}
                conflictFix={actions.edit && check.name === 'preview' && view.conflictFix ? { shown: view.conflictFix, fix: () => control.post('/fix-conflicts', {}) } : undefined}
              />
            ))}
        </ul>
      )}
      {stale && <p className="pt-warn">New commits came after this test. Test again to be sure, or merge anyway.</p>}
      {last?.failure && !view.working && <p className="pt-warn">The test could not finish: {last.failure}</p>}
      {view.progress && <FixProgressBar progress={view.progress} conflictFix={view.conflictFix} onFixConflicts={actions.edit ? () => control.post('/fix-conflicts', {}) : null} />}
      <PreviewVideos shown={view.videos} canMake={actions.edit && !stale && !view.working} onMake={() => control.post('/videos', {})} onStop={() => control.post('/stop-videos', {})} />
      <PreviewPictures pictures={galleryOf(view.lines)} />
      {view.lines.length === 0 && view.working && test.phase === 'testing' && <p className="sf-muted">Claude is writing the list of what it tests…</p>}
      {view.lines.length > 0 && (
        <div className="pt-list" role="list" aria-label="What it tests">
          {view.lines.map((line) => (
            <div role="listitem" key={line.id}>
              <LineRow line={line} test={test} working={view.working} edit={actions.edit} control={control} onAddToReview={onAddToReview} asked={asked} />
            </div>
          ))}
        </div>
      )}
      {view.removed.length > 0 && (
        <p className="sf-muted pt-removed">
          Removed: {view.removed.map((line) => (
            <span key={line.id}>
              {line.title}{' '}
              {actions.edit && (
                <Btn look="ghost" onClick={() => control.post('/line', { act: 'restore', id: line.id })}>
                  Restore
                </Btn>
              )}
            </span>
          ))}
        </p>
      )}
      <footer>
        {actions.edit && <AlsoTest control={control} refKey={refKey} />}
        {note ? (
          <em className="pt-merge-note pt-rule">{note}</em>
        ) : (
          actions.edit && <span className="sf-muted pt-rule">{mine ? 'Merge is enabled once every line is green or marked Not a bug.' : 'Not your PR: bugs go to your review.'} Changes to the list apply to the next run.</span>
        )}
        <div className="sf-right">
          {actions.stopTest && (
            <Btn look="ghost" onClick={() => control.post('/stop', {})}>
              Stop testing
            </Btn>
          )}
          {actions.testAgain && (
            <Btn look="ghost" onClick={control.start}>
              {test.phase === 'blocked' || conflict ? 'Check again' : 'Test again'}
            </Btn>
          )}
          {untested && <MergeAnyway offer={untested} onMerge={onMerge} />}
          {(actions.merge === 'merging' || actions.merge === 'merged') && <MergeState merge={actions.merge} />}
          {actions.merge === 'button' && (
            <Btn look="primary" disabled={!canMerge} title={canMerge ? 'Approves the current commit and merges it when ready' : stale ? 'The test ran on an older commit' : 'Every line must be green or marked Not a bug'} onClick={onMerge}>
              Merge
            </Btn>
          )}
        </div>
      </footer>
    </section>
  )
}
