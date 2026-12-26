import { useEffect, useState } from 'react'
import { cancelQueuedRun, startOrQueueClaudeRun } from '../../api'
import { useClaudeRunAndQueue } from '../../review/useClaudeRun'
import { clockText } from '../activity/activityView'
import { type SentUpdate, updateState, type UpdateState } from './stackUpdateState'
import { restackPrompt } from '../../hub/prompts'
import { useHub } from '../../hub/useHub'
import { keepingPrs } from '../../hub/hub'
import { sessionRefs } from '../stackUpdate'
import { startRestack } from './restackStart'
import { call } from '../shell/api'
import type { ItemAction, ItemDetail, RowFilter, StackRow, TicketRow } from '../itemTypes'
import { ROW_FILTERS, STAGE_LABEL, STAGES } from '../itemTypes'
import { Btn, Chips, Label, LinkBtn, Mark, Pill, Problem, Segmented, Sheet, showToast, Strip, Switch } from '../ui/kit'
import { stackPrs, updatePlan } from '../itemFeature'
import { NamedTicket } from '../ui/ProjectPath'
import { useKept } from './store'
import { foldStack } from './stackFold'

const nameOf = (row: StackRow) => [row.label, row.number === null ? '' : `#${row.number}`].filter(Boolean).join(' ')

const Row = ({ row, depth, act, ticket }: { row: StackRow; depth: number; ticket?: TicketRow; act: (action: ItemAction) => unknown }) => (
  <li className="sf-row sf-stack-row" style={{ '--depth': depth } as React.CSSProperties} data-row={row.id}>
    <Mark tone={row.tone} />
    <div>
      <div className="sf-row-head">
        {row.href ? (
          <a className="sf-row-title" href={row.href} title={row.fullTitle ?? row.title}>
            {[row.label, row.title].filter(Boolean).join(' ')}
          </a>
        ) : (
          <span className="sf-row-title" title={row.title}>
            {[row.label, row.title].filter(Boolean).join(' ')}
          </span>
        )}
      </div>
      <div className="sf-row-detail">{[row.number === null ? '' : `#${row.number}`, row.additions + row.deletions > 0 ? `+${row.additions} −${row.deletions}` : '', row.draft ? 'draft' : '', row.detail].filter(Boolean).join(' · ')}{ticket && <> · <NamedTicket id={ticket.id} name={ticket.title} /></>}</div>
    </div>
    <div className="sf-row-actions">
      <Pill tone={row.behind ? 'stopped' : row.tone === 'waiting' ? undefined : row.tone}>{row.behind ? 'Needs an update' : row.statusText}</Pill>
      {row.action && (row.action.do === 'open' && row.action.href ? <LinkBtn href={row.action.href}>{row.action.label}</LinkBtn> : <Btn onClick={() => act(row.action as ItemAction)}>{row.action.label}</Btn>)}
    </div>
  </li>
)

// A filtered tree hangs each PR under the nearest one that is still shown.
const depthsOf = (rows: StackRow[]): Map<string, number> => {
  const byNumber = new Map(rows.map((row) => [`${row.repo}#${row.number}`, row]))
  const depth = (row: StackRow, seen: ReadonlySet<string>): number => {
    const parent = row.parent === null ? undefined : byNumber.get(`${row.repo}#${row.parent}`)
    return !parent || seen.has(parent.id) ? 0 : 1 + depth(parent, new Set([...seen, row.id]))
  }
  return new Map(rows.map((row) => [row.id, depth(row, new Set())]))
}

// The PRs of one ticket come from several places in the stack. Alone they read as a small tree of their own, lowest number first.
export const ownTree = (rows: StackRow[]): StackRow[] => {
  const inOrder = [...rows].sort((left, right) => (left.number ?? Number.MAX_SAFE_INTEGER) - (right.number ?? Number.MAX_SAFE_INTEGER))
  const here = new Set(rows.map((row) => `${row.repo}#${row.number}`))
  const roots = inOrder.filter((row) => row.parent === null || !here.has(`${row.repo}#${row.parent}`))
  const placed = new Set<string>()
  const walk = (row: StackRow): StackRow[] => {
    if (placed.has(row.id)) return []
    placed.add(row.id)
    return [row, ...inOrder.filter((child) => row.number !== null && child.repo === row.repo && child.parent === row.number).flatMap(walk)]
  }
  return [...roots, ...inOrder].flatMap(walk)
}

export const shownRows = (rows: StackRow[], on: ReadonlySet<RowFilter>): StackRow[] => {
  if (on.size === 0) return rows
  const numbered = rows.map((row) => ({ ...row, number: row.number ?? -1 }))
  const repos = [...new Set(numbered.map((row) => row.repo))]
  const kept = new Map(repos.flatMap((repo) => keepingPrs(numbered.filter((row) => row.repo === repo), (row) => on.has(row.filter))).map((row) => [row.id, row.parent]))
  return rows.filter((row) => kept.has(row.id)).map((row) => ({ ...row, parent: kept.get(row.id) ?? null }))
}

const FoldRow = ({ summary, open, onToggle }: { summary: string; open: boolean; onToggle: () => void }) => (
  <li className="sf-row sf-ticket-head sf-stack-fold">
    <button type="button" aria-expanded={open} aria-label={`${summary}: ${open ? 'hide' : 'show'} every PR`} onClick={onToggle}>
      <span className="sf-stack-chevron" aria-hidden="true">
        ›
      </span>
      <Mark tone="done" />
      <span className="sf-row-title">{summary}</span>
      <Pill tone="done">Merged</Pill>
    </button>
  </li>
)

const TicketGroup = ({ ticket, rows, item, act }: { ticket: string | null; rows: StackRow[]; item: ItemDetail; act: (action: ItemAction) => unknown }) => {
  const found = item.tickets.find((candidate) => candidate.id === ticket)
  const done = found?.stateType === 'completed' || found?.stateType === 'canceled' || rows.every((row) => row.status === 'merged')
  const [open, setOpen] = useState(!done)
  const depths = depthsOf(rows)
  const merged = rows.filter((row) => row.status === 'merged').length
  return (
    <>
      <li className="sf-row sf-ticket-head">
        <Mark tone={done ? 'done' : 'waiting'} />
        <div>
          <div className="sf-row-head">
            <span className="sf-row-title">{found ? <NamedTicket id={found.id} name={found.title} /> : 'On the project itself'}</span>
          </div>
          <div className="sf-row-detail">{[found?.state, `${rows.length} PR${rows.length === 1 ? '' : 's'}`, merged > 0 ? `${merged} merged` : ''].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="sf-row-actions">
          <button type="button" className="sf-btn ghost" aria-expanded={open} onClick={() => setOpen(!open)} data-repeat>
            {open ? 'Hide' : 'Show'}
          </button>
        </div>
      </li>
      {open && rows.map((row) => <Row key={row.id} row={row} depth={1 + (depths.get(row.id) ?? 0)} act={act} />)}
    </>
  )
}

interface Session {
  ref: string
  target: { cwd: string; sessionId: string; started: boolean }
}

const numberOf = (ref: string) => `#${ref.split('#')[1]}`

const targetOf = (ref: string) => call<{ review: { target?: Session['target'] | null } | null }>(`/review?ref=${encodeURIComponent(ref)}`).then(({ review }) => review?.target ?? null, () => null)

const PlanSheet = ({ item, onClose }: { item: ItemDetail; onClose: () => void }) => {
  const { hub, refresh } = useHub()
  const project = hub?.projects.find((candidate) => candidate.ticket === item.ticket)
  const steps = project ? updatePlan(stackPrs(project)) : []
  const refs = sessionRefs(steps)
  const asked = refs.join(' ')
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    if (!asked) return
    let isGone = false
    const find = async () => {
      for (const ref of asked.split(' ')) {
        const target = await targetOf(ref)
        if (target) return { ref, target }
      }
      return null
    }
    void find().then((found) => isGone || setSession(found))
    return () => void (isGone = true)
  }, [asked])
  const stream = useClaudeRunAndQueue(session?.ref ?? null)
  const [sent, setSent] = useState<SentUpdate | null>(null)
  const waits = stream.queued?.kind === 'restack' && !stream.queued.skipped ? stream.queued.queuedAt : null
  useEffect(() => {
    if (waits) setSent((before) => (before && !before.sawQueue ? { ...before, at: waits, sawQueue: true } : before))
  }, [waits])
  const state = updateState({ sent, run: stream.run, queued: stream.queued })
  const where = session ? numberOf(session.ref) : ''
  const start = async () => {
    setFailure(null)
    if (!session) return startWithoutSession()
    const { ref, target } = session
    try {
      const answer = await startOrQueueClaudeRun(ref, { kind: 'restack', prompt: restackPrompt(steps[0].onto.repo, steps), path: target.cwd, sessionId: target.sessionId, resume: target.started })
      setSent({ at: new Date().toISOString(), runId: 'run' in answer ? answer.run.id : null, sawQueue: false })
      void refresh(true)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  // None of them has a session: the app opens one on the first PR that moves, as Choose where Claude works would.
  const startWithoutSession = async () => {
    try {
      const started = await startRestack(item.ticket ?? '')
      const target = await targetOf(started.ref)
      if (target) setSession({ ref: started.ref, target })
      setSent({ at: new Date().toISOString(), runId: started.run?.id ?? null, sawQueue: false })
      void refresh(true)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  const stopWaiting = async () => {
    if (!session) return
    await cancelQueuedRun(session.ref)
    setSent(null)
    showToast('The update no longer waits.')
  }
  const busy = state.at === 'sending' || state.at === 'waiting' || state.at === 'running'
  return (
    <Sheet
      title="Update the stack"
      onClose={onClose}
      actions={
        <>
          <LinkBtn href="?at=activity">Activity</LinkBtn>
          {state.at === 'waiting' && <Btn onClick={stopWaiting}>Stop waiting</Btn>}
          <Btn onClick={onClose}>{sent || busy ? 'Close' : 'Cancel'}</Btn>
          {!busy && !(state.at === 'done' && state.good) && (
            <Btn look="primary" disabled={session === undefined || steps.length === 0} onClick={start}>
              {sent ? 'Update again' : `Update ${steps.length} PR${steps.length === 1 ? '' : 's'}`}
            </Btn>
          )}
        </>
      }
    >
      <span className="sf-muted">Brings each PR up to date in this order and pushes it. Nothing is merged.</span>
      <ol className="sf-group" aria-label="Plan">
        {item.behind?.plan.map((step, index) => (
          <li key={step.number} className="sf-row">
            <span className="sf-muted">{index + 1}</span>
            <span>
              <b>{step.label}</b> on top of {step.onto}
            </span>
          </li>
        ))}
      </ol>
      {state.at === 'ready' && (
        <>
          <span>
            Starts {steps.length} CI run{steps.length === 1 ? '' : 's'}.
          </span>
          <span className="sf-muted">{session ? `Claude on ${where} does it. ` : ''}If Claude is busy, the update waits and starts by itself. It stops at a conflict it cannot solve safely, and it skips a branch somebody else pushed to.</span>
        </>
      )}
      <UpdateProgress state={state} where={where} />
      {session === undefined && refs[0] && <span className="sf-muted">Looking for the Claude that can do it…</span>}
      {session === null && refs[0] && state.at === 'ready' && <span className="sf-muted">Claude did not work on these pull requests yet. It starts on {numberOf(refs[0])} and does the update there.</span>}
      {steps.length === 0 && <Problem>The app sees no pull request that needs an update any more. Refresh the page; if it still says so, the stack may already be up to date.</Problem>}
      <Problem>{failure}</Problem>
    </Sheet>
  )
}

const UpdateProgress = ({ state, where }: { state: UpdateState; where: string }) => {
  const now = Date.now()
  if (state.at === 'ready') return null
  if (state.at === 'failed') return <Problem>{state.text}</Problem>
  if (state.at === 'done') return state.good ? <p role="status">Done. {state.text}</p> : <Problem>Finished, not all of it: {state.text}</Problem>
  const text =
    state.at === 'sending' ? `Sent. Waiting for Claude on ${where} to answer…`
    : state.at === 'waiting' ? `Waits for "${state.on}" on ${where} to end, since ${clockText(state.since, now)}. It starts by itself then; you can close this.`
    : `Claude on ${where} updates the stack, since ${clockText(state.since, now)}…`
  return (
    <p role="status" className="sf-update-progress">
      <span className="sf-spin" aria-hidden="true" /> {text}
    </p>
  )
}

// More finished tickets than this are one line.
const FOLD_FROM = 5

export const Stack = ({ item, act, updating, setUpdating }: { item: ItemDetail; act: (action: ItemAction) => unknown; updating: boolean; setUpdating: (on: boolean) => void }) => {
  const [view, setView] = useKept(item.id, 'stack', 'tree')
  const [tickets, setTickets] = useKept(item.id, 'tickets', item.tickets.length > 2 && item.rows.length > 12 ? 'on' : 'off')
  const [filters, setFilters] = useKept(item.id, 'filters', '')
  const [mergedOpen, setMergedOpen] = useKept(item.id, 'merged-open', '')
  const [stackOpen, setStackOpen] = useKept(item.id, 'stack-open', '')
  const on = new Set(filters.split(',').filter((name): name is RowFilter => name in ROW_FILTERS))
  const counts = (Object.keys(ROW_FILTERS) as RowFilter[]).map((name) => ({ name, count: item.rows.filter((row) => row.filter === name).length })).filter(({ count }) => count > 0)
  if (item.rows.length === 0) return null
  const prs = item.rows.filter((row) => row.kind === 'pr').length
  const fold = foldStack(item.rows)
  const isFolded = prs > 0 && fold.summary !== null && stackOpen !== 'yes'
  const rows = isFolded ? fold.open : shownRows(item.rows, on)
  const depths = depthsOf(rows)
  const foldRow = fold.summary !== null && prs > 0 && <FoldRow summary={fold.summary} open={!isFolded} onToggle={() => setStackOpen(isFolded ? 'yes' : '')} />
  const names = (ids: string[]) => ids.map((id) => item.rows.find((row) => row.id === id)).filter((row): row is StackRow => row !== undefined)
  const ticketOf = (row: StackRow) => row.tickets.find((id) => id !== item.ticket && item.tickets.some((ticket) => ticket.id === id)) ?? null
  const mergedIn = (ticket: string | null) => rows.every((row) => ticketOf(row) !== ticket || row.status === 'merged')
  // What still has something to do comes first.
  const groups = [...new Set(rows.map(ticketOf))].sort((left, right) => Number(mergedIn(left)) - Number(mergedIn(right)) || Number(left === null) - Number(right === null))
  const stages = [...STAGES, 'done' as const].map((stage) => ({ stage, rows: rows.filter((row) => row.stage === stage) })).filter((group) => group.rows.length > 0)
  const list = (group: StackRow[], flat: boolean) => (
    <ul className="sf-group sf-lines">
      {group.map((row) => (
        <Row key={row.id} row={row} depth={flat ? 0 : (depths.get(row.id) ?? 0)} ticket={item.tickets.find((ticket) => ticket.id === ticketOf(row))} act={act} />
      ))}
    </ul>
  )
  const apart = item.independent.map(names).filter((found) => !isFolded || found.every((row) => row.status !== 'merged'))
  const sideBySide = (found: StackRow[]) => (
    <Strip
      key={found.map((row) => row.id).join()}
      title="Review side by side:"
      action={
        <button type="button" className="sf-btn" onClick={() => found.forEach((row) => row.href && window.open(row.href, '_blank', 'noreferrer'))}>
          Open {found.length === 2 ? 'both' : `all ${found.length}`}
        </button>
      }
    >
      {found.map(nameOf).join(found.length === 2 ? ' and ' : ', ')} do not depend on each other.
    </Strip>
  )
  const ticketGroup = (ticket: string | null) => <TicketGroup key={ticket ?? 'own'} ticket={ticket} rows={ownTree(rows.filter((row) => ticketOf(row) === ticket))} item={item} act={act} />
  const finished = groups.filter(mergedIn)
  const folds = finished.length > FOLD_FROM
  const finishedPrs = rows.filter((row) => finished.includes(ticketOf(row))).length
  return (
    <section aria-label="Stack" className="sf-item-part">
      <div className="sf-section-head sf-stack-head">
        <Label>
          {prs > 0 ? 'Stack' : 'Plan'} · {prs > 0 ? `${prs} PR${prs === 1 ? '' : 's'}${item.rows.length > prs ? ` · ${item.rows.length - prs} to build` : ''}${item.fixPrs > 0 ? ` · ${item.fixPrs} more fix${item.fixPrs === 1 ? 'es' : ''} bugs` : ''}` : `${item.rows.length} parts`}
        </Label>
        {prs > 0 && !isFolded && (
          <div className="sf-right">
            {item.tickets.length > 1 && view !== 'stage' && (
              <>
                <span className="sf-muted">Tickets</span>
                <Switch on={tickets === 'on'} label="Show the tickets" onChange={(next) => setTickets(next ? 'on' : 'off')} />
              </>
            )}
            <Segmented choices={[{ value: 'tree', label: 'Tree' }, { value: 'stage', label: 'By stage' }]} value={view === 'stage' ? 'stage' : 'tree'} onChange={setView} label="Stack view" />
          </div>
        )}
      </div>
      {isFolded ? (
        <ul className="sf-group sf-lines">
          {foldRow}
          {rows.map((row) => (
            <Row key={row.id} row={row} depth={depths.get(row.id) ?? 0} ticket={item.tickets.find((ticket) => ticket.id === ticketOf(row))} act={act} />
          ))}
        </ul>
      ) : (
        foldRow && <ul className="sf-group sf-lines">{foldRow}</ul>
      )}
      {!isFolded && counts.length > 1 && (
        <Chips
          label="Filter by status"
          choices={[{ value: 'all' as const, label: `All ${item.rows.length}` }, ...counts.map(({ name, count }) => ({ value: name, label: `${ROW_FILTERS[name]} ${count}` }))]}
          on={on.size === 0 ? new Set(['all' as const]) : on}
          onToggle={(name) => setFilters(name === 'all' ? '' : [...(on.has(name) ? [...on].filter((other) => other !== name) : [...on, name])].join(','))}
        />
      )}
      {isFolded ? null : view === 'stage' ? (
        stages.map((group) => (
          <div key={group.stage} className="sf-stage">
            <Label>
              {group.stage === 'done' ? 'Finished' : STAGE_LABEL[group.stage]} · {group.rows.length}
            </Label>
            {list(group.rows, true)}
          </div>
        ))
      ) : tickets === 'on' && prs > 0 ? (
        <ul className="sf-group sf-lines">
          {groups.filter((ticket) => !folds || !finished.includes(ticket)).map(ticketGroup)}
          {folds && (
            <li className="sf-row sf-ticket-head">
              <Mark tone="done" />
              <div>
                <div className="sf-row-head">
                  <span className="sf-row-title">{finished.length} tickets with every PR merged</span>
                </div>
                <div className="sf-row-detail">{finishedPrs} PRs</div>
              </div>
              <div className="sf-row-actions">
                <button type="button" className="sf-btn ghost" aria-expanded={mergedOpen === 'yes'} aria-label={`${mergedOpen === 'yes' ? 'Hide' : 'Show'} the merged tickets`} onClick={() => setMergedOpen(mergedOpen === 'yes' ? '' : 'yes')} data-repeat>
                  {mergedOpen === 'yes' ? 'Hide' : 'Show'}
                </button>
              </div>
            </li>
          )}
          {folds && mergedOpen === 'yes' && finished.map(ticketGroup)}
        </ul>
      ) : (
        list(rows, false)
      )}
      {item.behind && (
        <Strip title={item.behind.plan[0].merged ? `${item.behind.plan[0].label} still shows the changes of ${item.behind.plan[0].parent ?? 'the merged one before it'} as its own. Update it on top of ${item.behind.plan[0].onto} to remove them.` : `${item.behind.plan[0].label} is built on an old version of ${item.behind.plan[0].onto}.`} action={<Btn onClick={() => setUpdating(true)}>{item.behind.plan[0].merged ? 'Update…' : 'Update the stack…'}</Btn>}>
          {item.behind.plan.length > 1 ? `${item.behind.plan.length} PRs get the update.` : ''}
        </Strip>
      )}
      {apart.length === 1 && sideBySide(apart[0])}
      {apart.length > 1 && (
        <details className="sf-apart">
          <summary>{apart.length} groups you can review side by side: they do not depend on each other</summary>
          {apart.map(sideBySide)}
        </details>
      )}
      {updating && item.behind && <PlanSheet item={item} onClose={() => setUpdating(false)} />}
    </section>
  )
}
