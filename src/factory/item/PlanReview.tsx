import { useMemo } from 'react'
import { fetchWorkSpec, type WorkView } from '../../api'
import { MarkdownDoc } from '../../components/Markdown'
import { timeAgo } from '../../lib/time'
import { PART_LABEL, type PartState, planReview, REVIEW_PARTS, type ReviewPart, reviewLine } from '../../work/planReview'
import { useLoaded } from '../settings/parts'
import { call } from '../shell/api'
import { Btn, Loading, Pill, Problem, Segmented } from '../ui/kit'
import { Board } from './ReadingPanel'
import { useKept } from './store'
import './planReview.css'

interface Files {
  spec: string
  plan: string
  tasks: string
  split: string
}
type Loaded = { data: Files | null; error: string | null }

const STATE_PILL: Record<PartState, { text: string; tone?: 'done' | 'you' | 'moving' }> = {
  unread: { text: 'To read' },
  good: { text: 'Looks good', tone: 'done' },
  asked: { text: 'Asked for changes', tone: 'moving' },
  changed: { text: 'Changed since you looked', tone: 'you' },
}
const MARK: Record<PartState, string> = { unread: '', good: '✓ ', asked: '… ', changed: '• ' }

const when = (at: string | null) => {
  const ago = timeAgo(at ?? '')
  return ago === 'now' ? 'just now' : ago
}

export const changeReview = (id: string, body: Record<string, unknown>) => call('/item/plan-review', { id, ...body })

const Doc = ({ files, name, machine }: { files: Loaded; name: keyof Files; machine: string }) => {
  if (files.error) return <Problem>{files.error}</Problem>
  if (!files.data) return <Loading>Reading it from {machine}…</Loading>
  return <MarkdownDoc text={files.data[name] || 'Not written yet.'} />
}

const PartBody = ({ work, part, files }: { work: WorkView; part: ReviewPart; files: Loaded }) => {
  if (part === 'spec') return <Doc files={files} name="spec" machine={work.machineName} />
  if (part === 'design')
    return work.design.length > 0 ? (
      <>
        {work.design.map((board) => (
          <Board key={board.name} work={work} board={board} />
        ))}
      </>
    ) : (
      <p className="sf-muted">Claude read no design for this feature. Mark it when that is right, or ask for changes.</p>
    )
  if (part === 'tasks')
    return (
      <>
        <h4>plan.md</h4>
        <Doc files={files} name="plan" machine={work.machineName} />
        <h4>tasks.md</h4>
        <Doc files={files} name="tasks" machine={work.machineName} />
      </>
    )
  return (
    <>
      <ol className="sf-plan-slices" aria-label="Slices">
        {work.slices.map((slice) => (
          <li key={slice.id}>
            <b>{slice.id}</b> {slice.title}
            <span className="sf-muted"> · {slice.dependsOn.length > 0 ? `needs ${slice.dependsOn.join(', ')}` : 'no dependencies'}</span>
          </li>
        ))}
      </ol>
      <h4>work-split.md</h4>
      <Doc files={files} name="split" machine={work.machineName} />
    </>
  )
}

export const PlanReview = ({ work, unbuilt, saved }: { work: WorkView; unbuilt: boolean; saved: () => Promise<void> }) => {
  const review = planReview(work)
  const firstOpen = REVIEW_PARTS.find((name) => review.parts[name] !== 'good') ?? 'spec'
  const [chosen, setChosen] = useKept(`work:${work.id}`, 'plan-part', '')
  const part = (REVIEW_PARTS as readonly string[]).includes(chosen) ? (chosen as ReviewPart) : firstOpen
  const [note, setNote] = useKept(`work:${work.id}`, `plan-ask-${part}`, '')
  const [writing, setWriting] = useKept(`work:${work.id}`, 'plan-asking', '')
  const printsAt = work.planPrints?.at ?? ''
  const load = useMemo(() => () => fetchWorkSpec(work.id), [work.id, printsAt])
  const files = useLoaded(load)
  const act = (body: Record<string, unknown>) => changeReview(work.id, body).then(saved)
  if (review.state === 'none') return null
  if (review.state === 'launched')
    return !work.planReview?.approval && unbuilt ? (
      <section className="sf-card sf-plan-offer" aria-label="Plan review">
        <span className="sf-muted">This build started before plans were reviewed. Read the spec, design, tasks and work split now: no new slice starts until you approve; running ones go on.</span>
        <Btn onClick={() => act({ do: 'open' })}>Review the plan</Btn>
      </section>
    ) : null
  const state = review.parts[part]
  const approved = review.state === 'approved'
  const allGood = review.reviewed === REVIEW_PARTS.length
  const nextOpen = REVIEW_PARTS.find((name) => name !== part && review.parts[name] !== 'good')
  const markGood = () => act({ do: 'mark', part }).then(() => nextOpen && setChosen(nextOpen))
  const sendAsk = () =>
    act({ do: 'ask', part, text: note }).then(() => {
      setNote('')
      setWriting('')
    })
  return (
    <section id="plan-review" className={`sf-card sf-plan-review ${approved ? '' : 'waits'}`.trim()} aria-label="Plan review">
      <div className="sf-plan-head">
        <h3>{approved ? 'Review of the plan · approved' : `Review of the plan · ${reviewLine(review)}`}</h3>
        {approved && <Pill tone="done">Approved {when(review.approvedAt)}</Pill>}
      </div>
      <p className="sf-muted">
        {approved
          ? work.launch
            ? 'You approved the plan. New slices start by themselves again.'
            : 'You approved the plan. The build can start.'
          : work.launch
            ? 'The build started before this review. Slices that run go on; no new slice starts until you approve the plan.'
            : 'Nothing is built yet. Read each part and mark it when it looks good, or ask the lead for changes, until all four look good.'}
      </p>
      <Segmented label="Part of the plan" value={part} onChange={(value) => setChosen(value)} choices={REVIEW_PARTS.map((name) => ({ value: name, label: `${MARK[review.parts[name]]}${PART_LABEL[name]}` }))} />
      <div className="sf-plan-part" role="region" aria-label={`${PART_LABEL[part]} of the plan`}>
        <div className="sf-plan-head">
          <b>{PART_LABEL[part]}</b>
          <Pill tone={STATE_PILL[state].tone}>{STATE_PILL[state].text}</Pill>
          {state === 'asked' && work.running && <span className="sf-muted">the lead is changing it</span>}
        </div>
        <div className="sf-plan-doc">
          <PartBody work={work} part={part} files={files} />
        </div>
        {writing === part ? (
          <div className="sf-plan-ask">
            <textarea value={note} onChange={(event) => setNote(event.target.value)} autoFocus aria-label={`What should change in the ${PART_LABEL[part].toLowerCase()}`} placeholder="What should change. The lead edits the document and the part comes back for you to read." />
            <div className="sf-card-actions">
              <Btn onClick={() => setWriting('')}>Cancel</Btn>
              <Btn look="primary" disabled={!note.trim()} onClick={sendAsk}>
                Send to the lead
              </Btn>
            </div>
          </div>
        ) : (
          !approved && (
            <div className="sf-card-actions">
              <Btn onClick={() => setWriting(part)}>Ask for changes</Btn>
              {state !== 'good' && (
                <Btn look={allGood ? undefined : 'primary'} disabled={work.running && state === 'asked'} onClick={markGood}>
                  Looks good
                </Btn>
              )}
            </div>
          )
        )}
      </div>
      {!approved && (
        <div className="sf-plan-approve">
          <span className="sf-muted">{allGood ? 'Every part looks good.' : `Mark all four parts to approve · ${review.reviewed} of ${REVIEW_PARTS.length} so far`}</span>
          <Btn look="primary" disabled={!allGood || (work.running && !work.launch)} title={work.running && !work.launch ? 'Claude is still working on it' : undefined} onClick={() => act({ do: 'approve', build: !work.launch })}>
            {work.launch ? 'Approve' : 'Approve and build'}
          </Btn>
        </div>
      )}
    </section>
  )
}
