import { Fragment, type ReactNode, useMemo } from 'react'
import type { WorkView } from '../../api'
import { Composer } from '../../components/Composer'
import { InlineMarkdown, MarkdownDoc } from '../../components/Markdown'
import { draftId, openDraft, useOpenDrafts } from '../../lib/drafts'
import { sliceWord } from '../../lib/prTitle'
import { keyHint } from '../../lib/settings'
import { anchorOf, type Block, type DocId, DOCS_OF, locate } from '../../work/planBlocks'
import type { ReviewPart } from '../../work/planReview'
import type { PlanThread } from '../../work/planThreads'
import { COMPOSER_HINT, COMPOSER_WORDS, PlanThreadCard, type ThreadCtx } from './PlanThreadCard'
import { Board } from './ReadingPanel'

export const DOC_TITLE: Record<DocId, string> = { spec: 'spec.md', plan: 'plan.md', tasks: 'tasks.md', split: 'work-split.md', slices: 'Parts', design: 'Design boards' }
const EMPTY: Record<DocId, string> = {
  spec: 'The spec is not written yet.',
  plan: 'The plan is not written yet.',
  tasks: 'The tasks are not written yet.',
  split: 'The work split is not written yet.',
  slices: 'No parts yet.',
  design: 'Claude read no design for this feature. Mark it when that is right, or comment on another part.',
}

export const rowDraft = (workId: string, key: string) => draftId('plan', workId, 'row', key)

interface Placed {
  thread: PlanThread
  outdated: 'near' | 'gone' | null
}

export const placeThreads = (threads: readonly PlanThread[], blocks: readonly Block[]): { byRow: Map<string, Placed[]>; gone: PlanThread[] } => {
  const byRow = new Map<string, Placed[]>()
  const gone: PlanThread[] = []
  for (const thread of threads) {
    const found = locate(thread.anchor, blocks)
    const key = found.state === 'current' ? found.key : found.near
    if (!key) gone.push(thread)
    else byRow.set(key, [...(byRow.get(key) ?? []), { thread, outdated: found.state === 'current' ? null : 'near' }])
  }
  return { byRow, gone }
}

interface DocProps {
  work: WorkView
  part: ReviewPart
  blocks: Block[]
  threads: PlanThread[]
  changed: ReadonlySet<string>
  focused: string | null
  setFocused: (key: string) => void
  ctx: ThreadCtx
}

const Body = ({ block, work }: { block: Block; work: WorkView }) => {
  if (block.kind === 'board') {
    const board = work.design.find((candidate) => candidate.name === block.board)
    return board ? <Board work={work} board={board} /> : null
  }
  if (block.kind === 'slice') {
    const slice = work.slices.find((candidate) => candidate.id === block.slice)
    if (!slice) return null
    return (
      <span>
        <b>{slice.id}</b> {slice.title}
        <span className="muted"> · {slice.dependsOn.length > 0 ? `needs ${slice.dependsOn.map(sliceWord).join(', ')}` : 'needs no other part'}</span>
      </span>
    )
  }
  if (block.kind === 'rule') return <hr />
  return <MarkdownDoc text={block.md} />
}

const Gutter = ({ block, count, onOpen }: { block: Block; count: number; onOpen: () => void }) => (
  <div className="plan-gutter">
    {block.commentable && (
      <button
        type="button"
        className="plan-plus"
        aria-label="Write on this row"
        title={`Ask Claude or add a review comment on this row${keyHint('planComment')}`}
        onClick={(event) => {
          event.stopPropagation()
          onOpen()
        }}
      >
        +
      </button>
    )}
    {count > 0 && (
      <span className="plan-count" title={`${count} ${count === 1 ? 'thread' : 'threads'} on this row`}>
        {count}
      </span>
    )}
  </div>
)

export const PlanDoc = ({ work, part, blocks, threads, changed, focused, setFocused, ctx }: DocProps) => {
  const openDrafts = useOpenDrafts()
  const { byRow, gone } = useMemo(() => placeThreads(threads, blocks), [threads, blocks])
  const open = (block: Block) => {
    setFocused(block.key)
    openDraft(rowDraft(work.id, block.key))
  }
  const rowClass = (block: Block, base: string) => [base, `kind-${block.kind}`, changed.has(block.key) ? 'changed' : '', focused === block.key ? 'focused' : ''].filter(Boolean).join(' ')
  const below = (block: Block): ReactNode => {
    const placed = byRow.get(block.key) ?? []
    const draft = rowDraft(work.id, block.key)
    const writing = openDrafts.has(draft)
    if (placed.length === 0 && !writing) return null
    return (
      <div className="plan-row-threads">
        {placed.map(({ thread, outdated }) => (
          <PlanThreadCard key={thread.id} thread={thread} ctx={ctx} outdated={outdated} />
        ))}
        {writing && (
          <div className="comment-card plan-new">
            <div className="comment-card-head">
              <b>New thread</b> <span className="muted">on this row</span>
            </div>
            <div className="question-messages">
              <Composer
                draft={draft}
                placeholder={COMPOSER_HINT}
                words={COMPOSER_WORDS}
                onAsk={(text) => ctx.act({ do: 'ask', part, anchor: anchorOf(block), text })}
                onAdd={(text) => ctx.act({ do: 'comment', part, anchor: anchorOf(block), text })}
                onCancel={() => undefined}
              />
            </div>
          </div>
        )}
      </div>
    )
  }
  const row = (block: Block) => (
    <Fragment key={block.key}>
      <div className={rowClass(block, 'plan-row')} data-row={block.key} data-depth={block.depth || undefined} onClick={() => block.commentable && setFocused(block.key)}>
        <Gutter block={block} count={byRow.get(block.key)?.length ?? 0} onOpen={() => open(block)} />
        <div className="plan-cell">
          <Body block={block} work={work} />
        </div>
      </div>
      {below(block)}
    </Fragment>
  )
  const table = (rows: Block[]) => (
    <div className="plan-table-wrap" key={rows[0].key}>
      <table className="plan-table">
        <tbody>
          {rows.map((block) => {
            const extra = below(block)
            const Cell = block.kind === 'head' ? 'th' : 'td'
            return (
              <Fragment key={block.key}>
                <tr className={rowClass(block, 'plan-tr')} data-row={block.key} onClick={() => setFocused(block.key)}>
                  <td className="plan-gutter-cell">
                    <Gutter block={block} count={byRow.get(block.key)?.length ?? 0} onOpen={() => open(block)} />
                  </td>
                  {(block.cells ?? []).map((cell, at) => (
                    <Cell key={at} style={{ textAlign: block.align?.[at] ?? undefined }}>
                      <InlineMarkdown text={cell} />
                    </Cell>
                  ))}
                </tr>
                {extra && (
                  <tr className="plan-thread-row">
                    <td colSpan={(block.cells?.length ?? 0) + 1}>{extra}</td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
  const rowsOf = (mine: Block[]) => {
    const out: ReactNode[] = []
    for (let at = 0; at < mine.length; at++) {
      const block = mine[at]
      if (block.table === undefined) {
        out.push(row(block))
        continue
      }
      const group = [block]
      while (mine[at + 1]?.table === block.table) group.push(mine[++at])
      out.push(table(group))
    }
    return out
  }
  return (
    <div className="plan-doc">
      {DOCS_OF[part].map((doc) => {
        const mine = blocks.filter((block) => block.doc === doc)
        return (
          <section key={doc} className="plan-doc-part" aria-label={DOC_TITLE[doc]}>
            {DOCS_OF[part].length > 1 && <h3 className="plan-doc-title">{DOC_TITLE[doc]}</h3>}
            {mine.length === 0 ? <p className="muted">{EMPTY[doc]}</p> : rowsOf(mine)}
          </section>
        )
      })}
      {gone.length > 0 && (
        <section className="plan-doc-part plan-gone" aria-label="Older threads">
          <h3 className="plan-doc-title">Older threads · their rows are gone</h3>
          {gone.map((thread) => (
            <PlanThreadCard key={thread.id} thread={thread} ctx={ctx} outdated="gone" />
          ))}
        </section>
      )}
    </div>
  )
}
