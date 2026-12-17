import { ScreenFullIcon, XIcon } from '@primer/octicons-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fetchWorkSpec, type WorkView } from '../../api'
import type { BtwEntry } from '../../lib/btw'
import { openDraft } from '../../lib/drafts'
import { keyHint, keyPressed } from '../../lib/settings'
import { timeAgo } from '../../lib/time'
import { useBtw } from '../../lib/useBtw'
import { useLockScroll } from '../../lib/useLockScroll'
import { type Block, blocksOfPart, changedRows, DOCS_OF } from '../../work/planBlocks'
import { PART_LABEL, type PartState, type PlanFiles, planReview, REVIEW_PARTS, type ReviewPart, reviewLine, seenRows } from '../../work/planReview'
import { approveProblem, draftsOf, isOpen, markWarning, partCounts, type PlanThread, railLabel, type WorkFacts } from '../../work/planThreads'
import { useLoaded } from '../settings/parts'
import { call } from '../shell/api'
import { Btn, Loading, Pill, Problem, showToast } from '../ui/kit'
import { PlanDoc, rowDraft } from './PlanDoc'
import { closePlanReview, movePlanReview, openPlanReview, type ReviewPlace, reviewPlaceOf, useReviewPlace } from './planReviewUrl'
import { type Act, type ThreadCtx, ThreadPill } from './PlanThreadCard'
import './planReview.css'

type Loaded = { data: PlanFiles | null; error: string | null }
type Review = ReturnType<typeof planReview>

const PILL: Record<PartState, 'done' | 'you' | 'moving' | undefined> = { unread: undefined, good: 'done', asked: 'moving', changed: 'you' }
const MARK: Record<PartState, string> = { unread: '', good: '✓ ', asked: '… ', changed: '• ' }
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const when = (at: string | null) => {
  const ago = timeAgo(at ?? '')
  return ago === 'now' ? 'just now' : ago
}

export const changeReview = (id: string, body: Record<string, unknown>) => call('/item/plan-review', { id, ...body })

export const firstOpenPart = (work: WorkView): ReviewPart => {
  const review = planReview(work)
  return REVIEW_PARTS.find((part) => review.parts[part] !== 'good') ?? 'spec'
}

const factsOf = (work: WorkView): WorkFacts => ({ running: work.running, queued: work.queued ?? [], messages: work.messages })

const ApproveBar = ({ work, review, threads, act }: { work: WorkView; review: Review; threads: PlanThread[]; act: Act }) => {
  const drafts = draftsOf(threads).length
  const allGood = review.reviewed === REVIEW_PARTS.length
  const unsent = approveProblem(threads)
  const busy = work.running && !work.launch
  if (review.state === 'approved')
    return (
      <div className="sf-plan-approve">
        <span className="sf-muted">{work.launch ? 'You approved the plan. New slices start by themselves again.' : 'You approved the plan. The build can start.'}</span>
        {drafts > 0 && <Btn onClick={() => act({ do: 'send' })}>{`Send review (${drafts})`}</Btn>}
      </div>
    )
  return (
    <div className="sf-plan-approve">
      <span className="sf-muted">
        {allGood ? 'Every part looks good.' : `Mark all four parts to approve · ${review.reviewed} of ${REVIEW_PARTS.length} so far`}
        {drafts > 0 && ` · ${plural(drafts, 'comment')} not sent`}
      </span>
      <div className="sf-card-actions">
        {drafts > 0 && (
          <Btn look={allGood ? undefined : 'primary'} title="Sends every pending comment to the lead in one message. It waits in the lead's queue while the lead is busy." onClick={() => act({ do: 'send' })}>
            {`Send review (${drafts})`}
          </Btn>
        )}
        <Btn look="primary" disabled={!allGood || busy || unsent !== null} title={busy ? 'Claude is still working on it' : (unsent ?? undefined)} onClick={() => act({ do: 'approve', build: !work.launch })}>
          {work.launch ? 'Approve' : 'Approve and build'}
        </Btn>
      </div>
    </div>
  )
}

const PartHead = ({ work, part, review, threads, changed, act, next }: { work: WorkView; part: ReviewPart; review: Review; threads: PlanThread[]; changed: number; act: Act; next: () => void }) => {
  const [asking, setAsking] = useState<string | null>(null)
  const state = review.parts[part]
  const counts = partCounts(threads, part)
  const total = draftsOf(threads).length
  const mark = () => act({ do: 'mark', part }).then((done) => done && next())
  const markGood = () => {
    const warning = markWarning(threads, part)
    if (!warning) return mark()
    setAsking(warning)
  }
  return (
    <div className="plan-part-head">
      <div className="plan-part-line">
        <h2>{PART_LABEL[part]}</h2>
        <Pill tone={PILL[state]}>{railLabel(state, counts)}</Pill>
        {state === 'asked' && work.running && <span className="sf-muted">the lead is changing it</span>}
        {changed > 0 && <span className="plan-changed-note">{plural(changed, 'row')} changed since you looked</span>}
        <span className="plan-spacer" />
        {counts.drafts > 0 && total > counts.drafts && <Btn onClick={() => act({ do: 'send', part })}>{`Send the ${counts.drafts} on ${PART_LABEL[part].toLowerCase()}`}</Btn>}
        {review.state !== 'approved' && state !== 'good' && (
          <Btn look="primary" disabled={work.running && state === 'asked'} title={work.running && state === 'asked' ? 'The lead is still changing it' : undefined} onClick={markGood}>
            Looks good
          </Btn>
        )}
      </div>
      {asking && (
        <div className="plan-confirm" role="alert">
          <span>{asking}</span>
          <Btn onClick={() => setAsking(null)}>Cancel</Btn>
          <Btn look="primary" onClick={() => mark().then(() => setAsking(null))}>
            Mark anyway
          </Btn>
        </div>
      )}
    </div>
  )
}

const Rail = ({ review, threads, part, choose }: { review: Review; threads: PlanThread[]; part: ReviewPart; choose: (part: ReviewPart) => void }) => (
  <nav className="plan-rail" aria-label="Parts of the plan">
    {REVIEW_PARTS.map((name) => (
      <button key={name} type="button" data-repeat aria-current={name === part ? 'page' : undefined} className={`plan-rail-part state-${review.parts[name]}`} onClick={() => choose(name)}>
        <b>
          {MARK[review.parts[name]]}
          {PART_LABEL[name]}
        </b>
        <span>{railLabel(review.parts[name], partCounts(threads, name))}</span>
      </button>
    ))}
    <div className="plan-rail-progress" aria-label={`${review.reviewed} of ${REVIEW_PARTS.length} reviewed`}>
      <span className="sf-muted">
        {review.reviewed} of {REVIEW_PARTS.length} reviewed
      </span>
      <span className="plan-meter">
        <span style={{ width: `${(review.reviewed / REVIEW_PARTS.length) * 100}%` }} />
      </span>
    </div>
  </nav>
)

const SideList = ({ threads, facts, go, onClose }: { threads: PlanThread[]; facts: WorkFacts; go: (thread: PlanThread) => void; onClose: () => void }) => (
  <aside className="plan-side" aria-label="All threads">
    <div className="plan-side-head">
      <b>Threads · {threads.length}</b>
      <button className="icon-button" aria-label="Hide the threads" onClick={onClose}>
        <XIcon size={14} />
      </button>
    </div>
    {threads.length === 0 && <p className="sf-muted">No threads yet. Press + beside a row, or c on the focused row, to ask Claude or add a review comment.</p>}
    {REVIEW_PARTS.map((part) => {
      const mine = threads.filter((thread) => thread.part === part)
      if (mine.length === 0) return null
      return (
        <section key={part}>
          <h4>{PART_LABEL[part]}</h4>
          <ul>
            {mine.map((thread) => (
              <li key={thread.id}>
                <button type="button" onClick={() => go(thread)}>
                  <ThreadPill thread={thread} facts={facts} />
                  <span className="plan-side-quote">{thread.anchor.quote || PART_LABEL[part]}</span>
                  <span className="sf-muted plan-side-text">{thread.messages[0]?.text}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )
    })}
  </aside>
)

const SIDE_KEY = 'pr-review.plan-side'
const readSide = () => {
  try {
    const stored = window.localStorage.getItem(SIDE_KEY)
    return stored === null ? window.innerWidth >= 1280 : stored === '1'
  } catch {
    return false
  }
}

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

const Full = ({ work, review, place, files, threads, side, act }: { work: WorkView; review: Review; place: ReviewPlace; files: Loaded; threads: PlanThread[]; side: ReadonlyMap<string, BtwEntry>; act: Act }) => {
  useLockScroll(true)
  const { part, row } = place
  const facts = factsOf(work)
  const [sideOpen, setSideOpen] = useState(readSide)
  const main = useRef<HTMLElement>(null)
  const goTo = useRef<string | null>(null)
  const needsFiles = DOCS_OF[part].some((doc) => doc !== 'design' && doc !== 'slices')
  const blocks: Block[] = useMemo(() => blocksOfPart(part, files.data ?? { spec: '', plan: '', tasks: '', split: '' }, work), [part, files.data, work.design, work.slices])
  const changed = useMemo(() => (review.parts[part] === 'changed' ? changedRows(blocks, seenRows(work.planReview, part)) : new Set<string>()), [blocks, review.parts[part], work.planReview, part])
  const mine = useMemo(() => threads.filter((thread) => thread.part === part), [threads, part])
  const ctx: ThreadCtx = { workId: work.id, facts, side, act }
  const choose = (next: ReviewPart, at: string | null = null) => {
    if (next !== part) main.current?.scrollTo({ top: 0 })
    movePlanReview({ part: next, row: at })
  }
  const focus = (key: string) => movePlanReview({ part, row: key })
  const showSide = (open: boolean) => {
    setSideOpen(open)
    try {
      window.localStorage.setItem(SIDE_KEY, open ? '1' : '0')
    } catch {
      return
    }
  }
  const goThread = (thread: PlanThread) => {
    goTo.current = thread.id
    if (window.innerWidth < 900) showSide(false)
    if (thread.part !== part) choose(thread.part)
    else document.getElementById(`thread-${thread.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
  useEffect(() => {
    const target = goTo.current ? document.getElementById(`thread-${goTo.current}`) : row ? document.querySelector(`[data-row="${row}"]`) : null
    if (!target) return
    goTo.current = null
    target.scrollIntoView({ block: 'center' })
    // Only on arrival: the page settles first, so a row named in the address is found once its document is read.
  }, [part, files.data !== null])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('.sf-overlay')) return
      if (keyPressed('leaveFullScreen', event, 'never')) {
        if (isTyping(event.target)) return
        event.preventDefault()
        return closePlanReview()
      }
      // Keys pressed fast come before the page shows the last move: the address already has it.
      const live = reviewPlaceOf(window.location.search) ?? place
      const at = REVIEW_PARTS.indexOf(live.part)
      const rows = blocks.filter((block) => block.commentable)
      const now = rows.findIndex((block) => block.key === live.row)
      const moveRow = (by: number) => {
        const next = rows[Math.max(0, Math.min(rows.length - 1, now < 0 ? 0 : now + by))]
        if (!next) return
        focus(next.key)
        document.querySelector(`[data-row="${next.key}"]`)?.scrollIntoView({ block: 'nearest' })
      }
      const done = (then: () => unknown) => {
        event.preventDefault()
        then()
      }
      if (keyPressed('planNextPart', event)) return done(() => choose(REVIEW_PARTS[(at + 1) % REVIEW_PARTS.length]))
      if (keyPressed('planPrevPart', event)) return done(() => choose(REVIEW_PARTS[(at + REVIEW_PARTS.length - 1) % REVIEW_PARTS.length]))
      if (live.part !== part) return
      if (keyPressed('planNextRow', event)) return done(() => moveRow(1))
      if (keyPressed('planPrevRow', event)) return done(() => moveRow(-1))
      const focused = live.row
      if (keyPressed('planComment', event) && focused) return done(() => openDraft(rowDraft(work.id, focused)))
      if (keyPressed('planNextThread', event)) {
        const open = threads.filter(isOpen).sort((left, right) => REVIEW_PARTS.indexOf(left.part) - REVIEW_PARTS.indexOf(right.part) || left.anchor.index - right.anchor.index)
        const here = now < 0 ? -1 : (rows[now]?.index ?? -1)
        const next = open.find((thread) => REVIEW_PARTS.indexOf(thread.part) > at || (thread.part === part && thread.anchor.index > here)) ?? open[0]
        if (next) done(() => goThread(next))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const nextPart = () => {
    const next = REVIEW_PARTS.find((name) => name !== part && review.parts[name] !== 'good')
    if (next) choose(next)
  }
  return createPortal(
    <div className="sf plan-full" role="dialog" aria-label="Plan review in full screen">
      <header className="plan-full-head">
        <button className="icon-button" aria-label="Close full screen" title={`Back to the page${keyHint('leaveFullScreen')}`} onClick={closePlanReview}>
          <XIcon size={16} />
        </button>
        <div className="plan-full-title">
          <b>Review of the plan</b>
          <span className="sf-muted">
            {work.ticket ? `${work.ticket} · ` : ''}
            {work.title}
          </span>
        </div>
        <span className="sf-muted plan-full-progress">{review.state === 'approved' ? `approved ${when(review.approvedAt)}` : reviewLine(review)}</span>
        <button type="button" className={sideOpen ? 'sf-btn plan-side-toggle on' : 'sf-btn plan-side-toggle'} aria-pressed={sideOpen} onClick={() => showSide(!sideOpen)}>
          Threads · {threads.length}
        </button>
      </header>
      <div className={sideOpen ? 'plan-full-body with-side' : 'plan-full-body'}>
        <Rail review={review} threads={threads} part={part} choose={(next) => choose(next)} />
        <main className="plan-main" ref={main}>
          <div className="plan-page">
            <PartHead work={work} part={part} review={review} threads={threads} changed={changed.size} act={act} next={nextPart} />
            {files.error && needsFiles ? (
              <Problem>{files.error}</Problem>
            ) : !files.data && needsFiles ? (
              <Loading>Reading it from {work.machineName}…</Loading>
            ) : (
              <PlanDoc work={work} part={part} blocks={blocks} threads={mine} changed={changed} focused={row} setFocused={focus} ctx={ctx} />
            )}
            <div className="plan-part-end">
              {REVIEW_PARTS.indexOf(part) < REVIEW_PARTS.length - 1 && (
                <button type="button" className="sf-btn ghost" data-repeat onClick={() => choose(REVIEW_PARTS[REVIEW_PARTS.indexOf(part) + 1])}>
                  Next: {PART_LABEL[REVIEW_PARTS[REVIEW_PARTS.indexOf(part) + 1]]} →
                </button>
              )}
            </div>
          </div>
        </main>
        {sideOpen && <SideList threads={threads} facts={facts} go={goThread} onClose={() => showSide(false)} />}
      </div>
      <footer className="plan-full-bar">
        <ApproveBar work={work} review={review} threads={threads} act={act} />
      </footer>
    </div>,
    document.body,
  )
}

export const PlanReview = ({ work, unbuilt, saved }: { work: WorkView; unbuilt: boolean; saved: () => Promise<void> }) => {
  const review = planReview(work)
  const place = useReviewPlace()
  const printsAt = work.planPrints?.at ?? ''
  const reviewing = review.state === 'reviewing' || review.state === 'approved'
  const load = useMemo(() => () => fetchWorkSpec(work.id), [work.id, printsAt])
  const files = useLoaded(reviewing && place ? load : NO_FILES)
  const btw = useBtw(reviewing && place ? { kind: 'work', id: work.id } : null)
  const side = useMemo(() => new Map(btw.entries.map((entry) => [entry.id, entry])), [btw.entries])
  const threads = work.planThreads ?? []
  const act: Act = (body) =>
    changeReview(work.id, body)
      .then(saved)
      .then(
        () => true,
        (failure: unknown) => {
          showToast(failure instanceof Error ? failure.message : String(failure))
          return false
        },
      )
  if (review.state === 'none') return null
  if (review.state === 'launched')
    return !work.planReview?.approval && unbuilt ? (
      <section className="sf-card sf-plan-offer" aria-label="Plan review">
        <span className="sf-muted">This build started before plans were reviewed. Read the spec, design, tasks and work split now: no new slice starts until you approve; running ones go on.</span>
        <Btn onClick={() => act({ do: 'open' }).then((done) => done && openPlanReview('spec'))}>Review the plan</Btn>
      </section>
    ) : null
  const approved = review.state === 'approved'
  const drafts = draftsOf(threads).length
  const openThreads = threads.filter(isOpen).length
  return (
    <section id="plan-review" className={`sf-card sf-plan-review ${approved ? '' : 'waits'}`.trim()} aria-label="Plan review">
      <div className="sf-plan-head">
        <h3>{approved ? 'Review of the plan · approved' : `Review of the plan · ${reviewLine(review)}`}</h3>
        {approved && <Pill tone="done">Approved {when(review.approvedAt)}</Pill>}
        <span className="plan-spacer" />
        <Btn look={approved ? undefined : 'primary'} onClick={() => openPlanReview(firstOpenPart(work))}>
          <ScreenFullIcon size={14} /> Open full screen
        </Btn>
      </div>
      <p className="sf-muted">
        {approved
          ? work.launch
            ? 'You approved the plan. New slices start by themselves again.'
            : 'You approved the plan. The build can start.'
          : work.launch
            ? 'The build started before this review. Slices that run go on; no new slice starts until you approve the plan.'
            : 'Nothing is built yet. Read each part in full screen: ask Claude about any row, leave review comments and send them to the lead, and mark each part when it looks good.'}
        {(openThreads > 0 || drafts > 0) && ` ${[openThreads > 0 ? plural(openThreads, 'open thread') : '', drafts > 0 ? `${drafts} not sent` : ''].filter(Boolean).join(', ')}.`}
      </p>
      <ul className="plan-card-parts" aria-label="Parts of the plan">
        {REVIEW_PARTS.map((part) => (
          <li key={part}>
            <button type="button" className={`state-${review.parts[part]}`} onClick={() => openPlanReview(part)}>
              <b>
                {MARK[review.parts[part]]}
                {PART_LABEL[part]}
              </b>
              <span className="sf-muted">{railLabel(review.parts[part], partCounts(threads, part))}</span>
            </button>
          </li>
        ))}
      </ul>
      <ApproveBar work={work} review={review} threads={threads} act={act} />
      {place && <Full work={work} review={review} place={place} files={files} threads={threads} side={side} act={act} />}
    </section>
  )
}

const NO_FILES = () => new Promise<PlanFiles>(() => undefined)
