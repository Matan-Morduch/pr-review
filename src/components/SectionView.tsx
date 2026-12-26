import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon } from '@primer/octicons-react'
import { closeDraft, draftId, draftText, useOpenDrafts } from '../lib/drafts'
import { keyHint } from '../lib/settings'
import { Fragment, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { describeSection } from '../review/sections'
import type { FieldNote, Section } from '../review/types'
import type { Review } from '../review/useReview'
import { CommentThreadCard, EditBox, QuestionThreadCard } from './Comments'
import { CodeName } from './CodeName'
import { Composer } from './Composer'
import { useOffer } from './pr/useOffer'

interface Props {
  review: Review
  section: Section
  ancestors: Section[]
  position: number
  stepsDone: number
  count: number
  progress: { done: number; total: number }
  onStep: (delta: number) => void
  onMarkViewed: () => void
  back: { title: string; onBack: () => void } | null
  fields: FieldsControl | null
  travel: { back: boolean; forward: boolean; go: (delta: -1 | 1) => void }
  // On a merged PR: nothing of this step is in the final diff.
  isLater?: boolean
  // Off while the strip has the button that goes on.
  walkInHead: boolean
  // Full screen hides the strip, so the head says where you are.
  showsCount: boolean
  children: ReactNode
}

export interface FieldsControl {
  notes: FieldNote[] | null
  busy: boolean
  disabled: boolean
  titleOf: (id: string) => string
  onExplain: () => void
  onCancel: () => void
}

const KIND_LABEL: Record<string, string> = { approval: 'approve the shape' }

const DETAILS_KEY = 'pr-review.section-details'

const readDetailsOpen = () => {
  try {
    return window.localStorage.getItem(DETAILS_KEY) === '1'
  } catch {
    return false
  }
}

const rememberDetailsOpen = (open: boolean) => {
  try {
    window.localStorage.setItem(DETAILS_KEY, open ? '1' : '0')
  } catch {
    return
  }
}

const InlineCode = ({ text }: { text: string }) => (
  <>
    {text.split('`').map((part, position) =>
      position % 2 === 1 ? <code key={position}>{part}</code> : <Fragment key={position}>{part}</Fragment>,
    )}
  </>
)

export const SectionView = ({
  review,
  section,
  ancestors,
  position,
  stepsDone,
  count,
  progress,
  onStep,
  onMarkViewed,
  back,
  fields,
  travel,
  isLater = false,
  walkInHead,
  showsCount,
  children,
}: Props) => {
  const offer = useOffer()
  const stepChips = (ids: string[]) =>
    ids.length === 0 ? (
      <span className="muted">—</span>
    ) : (
      ids.map((id) => (
        <button className="chip chip-link" key={id} onClick={() => review.selectSection(id)}>
          {fields?.titleOf(id) ?? id}
        </button>
      ))
    )
  const cycleNumber = review.cycle?.number ?? 0
  const comments = review.threads.filter(
    (thread) => thread.cycle === cycleNumber && thread.sectionId === section.id && thread.path === null,
  )
  const notes = (review.state.toolNotes ?? []).filter((note) => note.cycle === cycleNumber && note.sectionId === section.id)
  const questions = review.state.questions.filter((thread) => thread.sectionId === section.id)
  const draft = draftId('section', section.id, 'comment')
  const noteDraft = draftId('section', section.id, 'tool-note')
  const halfNote = useOpenDrafts().has(noteDraft) ? draftText(noteDraft) : null
  const done = progress.done === progress.total
  const { what, calledBy } = describeSection(section)
  const [detailsOpen, setDetailsOpen] = useState(readDetailsOpen)
  const toggleDetails = () =>
    setDetailsOpen((open) => {
      rememberDetailsOpen(!open)
      return !open
    })
  const view = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLElement>(null)
  // What sticks under the head starts where the head really ends: its details can wrap to any height.
  useLayoutEffect(() => {
    const box = view.current
    const top = head.current
    if (!box || !top || typeof ResizeObserver === 'undefined') return
    const measure = () => box.style.setProperty('--section-head', `${Math.ceil(top.getBoundingClientRect().height)}px`)
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(top)
    return () => watcher.disconnect()
  }, [])
  return (
    <div className="section-view" ref={view}>
      <header ref={head} className={`section-head${detailsOpen ? '' : ' section-compact'}`}>
        <div className="section-nav">
          <button className="btn" data-repeat onClick={() => onStep(-1)} disabled={position === 0} title={`Previous step${keyHint('prevStep')}`} aria-label="Previous step">
            <ArrowUpIcon size={16} />
          </button>
          <button className="btn" data-repeat onClick={() => onStep(1)} disabled={position === count - 1} title={`Next step${keyHint('nextStep')}`} aria-label="Next step">
            <ArrowDownIcon size={16} />
          </button>
          <button className="icon-button" data-repeat onClick={() => travel.go(-1)} disabled={!travel.back} title={`Back to the step you were on before${keyHint('stepBack')}`} aria-label="Step history: back">
            <ChevronLeftIcon size={16} />
          </button>
          <button className="icon-button" data-repeat onClick={() => travel.go(1)} disabled={!travel.forward} title={`Forward again${keyHint('stepForward')}`} aria-label="Step history: forward">
            <ChevronRightIcon size={16} />
          </button>
        </div>

        <div className="section-title">
          <h2 title={section.title}>
            {back && (
              <button className="chip chip-link back-chip" onClick={back.onBack} title={`Back to ${back.title}`}>
                ← {back.title}
              </button>
            )}
            <span className="section-name"><CodeName text={section.title} /></span>
            {section.kind && KIND_LABEL[section.kind] && <span className="pill pill-running">{KIND_LABEL[section.kind]}</span>}
            {offer.review && section.changedSinceLastCycle && <span className="pill pill-pending">changed since the last round</span>}
            {!detailsOpen && (
              <span className="section-inline-what" title={what}>
                <InlineCode text={what} />
              </span>
            )}
          </h2>
          {!detailsOpen && ancestors.length === 0 && calledBy.length > 0 && (
            <div className="section-way-in muted" title={calledBy.join('\n')}>
              ↳ <InlineCode text={calledBy[0]} />
              {calledBy.length > 1 && ` · +${calledBy.length - 1} more`}
            </div>
          )}
          <dl className="section-facts" hidden={!detailsOpen}>
            <dt>What it does</dt>
            <dd className="section-what">
              <InlineCode text={what || '—'} />
            </dd>
            <dt>Reached from</dt>
            <dd className="chip-row" title={ancestors.map((parent) => parent.title).join(' → ')}>
              {ancestors.length === 0 && <span className="chip chip-root">starts here</span>}
              {ancestors.map((parent, index) => (
                <Fragment key={parent.id}>
                  {index > 0 && <span className="muted">›</span>}
                  <button className="chip chip-link" onClick={() => review.selectSection(parent.id)}>
                    {parent.title}
                  </button>
                </Fragment>
              ))}
            </dd>
            <dt>Also called by</dt>
            <dd className="chip-row" title={calledBy.join(', ')}>
              {calledBy.length === 0 && <span className="muted">nothing else</span>}
              {calledBy.map((caller) => (
                <span className="chip" key={caller}>
                  {caller}
                </span>
              ))}
            </dd>
          </dl>
        </div>

        <div className="muted section-facts-right">
          {showsCount && (
            <span className="section-count" title={`Step ${position + 1} of ${count}. ${stepsDone} of ${count} steps are fully viewed.`}>
              {position + 1} / {count}
              {offer.review && stepsDone < count && <span className="section-steps-done">{stepsDone} viewed</span>}
            </span>
          )}
          <span className="section-progress">
            {isLater ? 'changed later' : offer.review ? `${progress.done}/${progress.total} lines` : `${progress.total} line${progress.total === 1 ? '' : 's'}`}
          </span>
        </div>
        {offer.review && walkInHead && (stepsDone < count || !done) && (
          <button className="btn" onClick={onMarkViewed}>
            {done ? 'Next step' : 'Viewed, next step'}
          </button>
        )}
        <button
          className="icon-button section-toggle"
          onClick={toggleDetails}
          title={detailsOpen ? 'Hide details' : 'Show what it does and who calls it'}
          aria-label={detailsOpen ? 'Hide the details of this step' : 'Show the details of this step'}
        >
          {detailsOpen ? <ChevronUpIcon size={16} /> : <ChevronDownIcon size={16} />}
        </button>
      </header>

      {fields && (
        <div className="fields-box">
          <div className="fields-head">
            <strong>Fields of this type</strong>
            <span className="muted">what each one is for, and which steps set and read it</span>
            <span className="file-spacer" />
            <button
              className="btn explain-button"
              onClick={fields.busy ? fields.onCancel : fields.onExplain}
              disabled={fields.disabled && !fields.busy}
              title={fields.busy ? 'Click to stop' : undefined}
            >
              {fields.busy && <span className="spinner" />}
              {fields.busy ? 'Reading the code… Stop' : fields.notes ? 'Refresh' : 'Explain fields'}
            </button>
          </div>
          {fields.notes && (
            <table className="fields-table">
              <thead>
                <tr>
                  <th>Field</th>
                  <th>What it is for</th>
                  <th>Set in</th>
                  <th>Read in</th>
                </tr>
              </thead>
              <tbody>
                {fields.notes.map((note) => (
                  <tr key={note.name}>
                    <td>
                      <code>{note.name}</code>
                    </td>
                    <td>
                      <InlineCode text={note.purpose} />
                    </td>
                    <td className="fields-steps" data-label="Set in">{stepChips(note.setIn)}</td>
                    <td className="fields-steps" data-label="Read in">{stepChips(note.readIn)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {children}
      {isLater && <div className="muted step-later">Later commits changed this code again, so none of its lines are in the final diff. What was said about it is below.</div>}

      <div className="section-comments">
        <h3>Comments on this whole step</h3>
        {comments.map((thread) => (
          <CommentThreadCard
            key={thread.id}
            thread={thread}
            collapsedByDefault={false}
            busy={review.replyingId === thread.id}
            onAskNow={review.askOnComment}
            onQueue={review.queueOnComment}
            onEdit={review.editComment}
            onDelete={review.deleteComment}
          />
        ))}
        {questions.map((thread) => (
          <QuestionThreadCard
            key={thread.id}
            thread={thread}
            busy={review.askingId === thread.id || review.startingAskId === thread.id}
            starting={review.startingAskId === thread.id && (review.startingNote ?? true)}
            onFollowUp={review.followUp}
            onDelete={review.deleteThread}
          />
        ))}
        {notes.map((note) => (
          <ToolNoteCard key={note.id} text={note.text} onEdit={(text) => review.editToolNote(note.id, text)} onDelete={() => review.deleteToolNote(note.id)} />
        ))}
        {halfNote && (
          <EditBox
            initial={halfNote}
            onCancel={() => closeDraft(noteDraft)}
            onSave={(text) => {
              review.addToolNote(section, position + 1, count, text)
              closeDraft(noteDraft)
            }}
          />
        )}
        <Composer
          key={`comment-${section.id}`}
          draft={draft}
          placeholder="Ask about this step, or write what should change in it"
          problem={review.askFailure?.draft === draft ? `Not sent: ${review.askFailure.text}` : undefined}
          onAsk={(text) => review.askAboutStep(section, text, draft)}
          onAdd={(text) =>
            review.addComment({
              sectionId: section.id,
              path: null,
              lineKey: null,
              lineLabel: `Step "${section.title}"`,
              excerpt: '',
              text,
            })
          }
          more={[{ label: 'Note about this app', run: (text) => review.addToolNote(section, position + 1, count, text) }]}
        />
      </div>
    </div>
  )
}

const ToolNoteCard = ({ text, onEdit, onDelete }: { text: string; onEdit: (text: string) => void; onDelete: () => void }) => {
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <EditBox
        initial={text}
        onCancel={() => setEditing(false)}
        onSave={(next) => {
          onEdit(next)
          setEditing(false)
        }}
      />
    )
  }
  return (
    <div className="comment-card tool-note">
      <div className="comment-card-head">
        <span className="pill">Note about this app</span>
        <span className="file-spacer" />
        <button className="link-button" onClick={() => setEditing(true)}>
          Edit
        </button>
        <button className="link-button" onClick={onDelete}>
          Delete
        </button>
      </div>
      <div className="comment-card-text">{text}</div>
    </div>
  )
}
