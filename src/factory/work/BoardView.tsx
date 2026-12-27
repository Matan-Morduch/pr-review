import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import type { WaitsView } from '../../api'
import { refreshDesk, showInbox, useDesk } from '../../hub/useDesk'
import { snoozeChoices, snoozeNote } from '../../hub/snooze'
import { createGate, runGated } from '../../lib/actionGate'
import { openPage } from '../../lib/pageHistory'
import { keyPressed } from '../../lib/settings'
import { timeAgo } from '../../lib/time'
import { setUrlParams, useUrlParam } from '../../lib/urlParam'
import { undoOf } from '../alwaysDo'
import { grownTasks } from '../grown'
import { AnswerBox } from '../inbox/AnswerBox'
import { Away } from '../inbox/AwayStrip'
import { Notices } from '../inbox/NoticesList'
import { choiceOf, countText, FILTER_PARAM, headerText, NO_PROJECT, projectChoices } from '../inbox/projectFilter'
import { saidAfter } from '../inbox/rowSaid'
import { stayAt } from '../inbox/selection'
import { SnoozeSheet } from '../inbox/SnoozeSheet'
import { stillReading } from '../inbox/stillReading'
import { restOfDetail } from '../inboxDesk'
import { projectLink } from '../inboxProject'
import type { InboxAction, InboxRequest, InboxRow, InboxView, SnoozedRow } from '../inboxTypes'
import type { WorkItemView } from '../itemTypes'
import { openNew } from '../new/openNew'
import { type Named, placeText, titleInPlace } from '../projectOf'
import { call, useResource } from '../shell/api'
import { itemLink } from '../shell/routes'
import { Btn, Empty, Group, Label, LinkBtn, Loading, Mark, Menu, Pill, Row, Sheet, showToast, Title, Trouble } from '../ui/kit'
import { PickList } from '../ui/PickList'
import { NamedTicket, ProjectPath } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { useUntracked } from '../useUntracked'
import { type Board, boardOf, groupText, groupTone, isToRead, type ItemGroupLine, placeOfItem, readOpen, type RowGroup, shownRows, speakerOf, withoutWaited } from './board'
import { ItemRow } from './ItemRow'
import { FinishSetup } from '../setup/FinishSetup'
import { ShowMenu } from './ShowMenu'
import { WaitRow } from './WaitRow'
import { areaWord, isBugRow, type Show } from './workList'
import '../inbox/inbox.css'
import './board.css'

type MarkAction = 'clear' | 'unclear' | 'snooze' | 'unsnooze' | 'mute' | 'unmute'
interface MarkExtra {
  untilWhat?: 'time' | 'change' | 'replies'
  until?: string
}

const OPEN_KEY = 'pr-review.work-open'
const QUIET = 'quiet'
const headKey = (key: string) => `project:${key}`

// Which projects are open: what you chose, else the first one. One that was first stays open while you work in it.
const useOpenProjects = (first: string | null, isSettled: boolean) => {
  const [chosen, setChosen] = useState(() => readOpen(window.localStorage.getItem(OPEN_KEY)))
  const [wasFirst, setWasFirst] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    // While sources are still read, another project can become the first one every second.
    if (first !== null && isSettled) setWasFirst((before) => (before.has(first) ? before : new Set([...before, first])))
  }, [first, isSettled])
  const isOpen = (key: string) => chosen[key] ?? (key === first || wasFirst.has(key))
  const toggle = (key: string) => {
    const next = { ...chosen, [key]: !isOpen(key) }
    window.localStorage.setItem(OPEN_KEY, JSON.stringify(next))
    setChosen(next)
  }
  return { isOpen, toggle }
}

export const BoardView = ({ items, itemsError, show, onShow, tabs }: { items: WorkItemView[] | null; itemsError: string | null; show: Show; onShow: (show: Show) => void; tabs: ReactNode }) => {
  const { inbox: view, error, items: deskRows, areas } = useDesk()
  const reload = refreshDesk
  const asked = useUrlParam(FILTER_PARAM)
  const places = usePlaces()
  const untracked = useUntracked()
  const grown = useMemo(() => grownTasks(items ?? [], new Set(untracked.keys())), [items, untracked])
  const reading = stillReading(view?.loading ?? [])
  const [at, setAt] = useState<string | null>(null)
  const [why, setWhy] = useState<ReadonlySet<string>>(new Set())
  const [answering, setAnswering] = useState<string | null>(null)
  const [later, setLater] = useState(false)
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set())
  const [picking, setPicking] = useState<InboxRow | null>(null)
  const [gate] = useState(() => createGate())

  const choices = useMemo(() => projectChoices(view?.blocked ?? [], view?.fresh ?? []), [view])
  // In the address, so it survives a reload and the way back from a row, and the Work link on the left starts without it.
  const picked = asked === null || asked === '' ? null : asked === NO_PROJECT ? NO_PROJECT : asked.toUpperCase()
  const pickedName = picked === null || picked === NO_PROJECT ? { id: '', name: 'No project' } : (choices.find((choice) => choice.value === picked) ?? { id: picked, name: places.nameOf(picked) })
  const pickProject = (value: string | null) => {
    setUrlParams({ [FILTER_PARAM]: value })
    setAt(null)
  }
  const all = { blocked: view?.blocked.length ?? 0, fresh: view?.fresh.length ?? 0 }
  const isFiltered = picked !== null || show === 'bug'
  const { blocked, fresh, snoozed, muted, quiet } = useMemo(() => {
    const isShown = (row: InboxRow) => (picked === null || choiceOf(row) === picked) && (show !== 'bug' || isBugRow(row))
    return { blocked: (view?.blocked ?? []).filter(isShown), fresh: (view?.fresh ?? []).filter(isShown), snoozed: (view?.later.snoozed ?? []).filter(isShown), muted: (view?.later.muted ?? []).filter(isShown), quiet: (view?.later.waiting ?? []).filter(isShown) }
  }, [view, picked, show])
  const waiting = useResource<WaitsView>('/waits')
  const waits = useMemo(() => {
    const isBug = (ticket: string) => (items ?? []).some((item) => item.kind === 'bug' && item.ticket === ticket)
    // One that got its answer, or that took too long, is a row of its project already.
    return (waiting.data?.waits ?? []).filter((wait) => wait.state === 'waiting' && (show !== 'bug' || isBug(wait.ticket)) && (picked === null || places.of(wait.ticket).project?.id === picked))
  }, [waiting.data, items, places, picked, show])
  const board: Board = useMemo(() => {
    // Before the names and parents are there a sub-ticket can look like a project, so the items wait for them.
    const shownItems = places.ready ? (items ?? []).filter((item) => (show !== 'bug' || item.kind === 'bug') && (picked === null || (placeOfItem(item, places).project?.id ?? NO_PROJECT) === picked)) : []
    const waited = new Set(waits.map((wait) => wait.ticket))
    return boardOf({ blocked, fresh, holds: view?.holds }, withoutWaited(shownItems, waited), places)
  }, [blocked, fresh, view, items, places, picked, show, waits])
  const runWait = async (work: () => Promise<unknown>) => {
    await work()
    await Promise.all([waiting.reload(), reload()])
  }
  const isOneLine = (group: RowGroup) => group.project !== null && group.rows.length === 1
  const { isOpen, toggle } = useOpenProjects(board.needs.find((group) => !isOneLine(group))?.key ?? null, view !== null && !reading)
  const opened = (group: RowGroup) => picked !== null || group.project === null || isOneLine(group) || isOpen(group.key)
  const inGroup = (group: RowGroup) => shownRows(group, picked !== null || whole.has(group.key))

  const rowOfKey = new Map([...blocked, ...fresh].map((row) => [row.key, row]))
  const groupOfHead = new Map([...board.needs, ...(board.other ? [board.other] : []), ...board.fresh].map((group) => [headKey(group.key), group]))
  // The keys walk what is on the page: every row you see, and the name of every closed project.
  const walk = [...groupOfHead].flatMap(([head, group]) => (opened(group) ? inGroup(group).shown.map((row) => row.key) : [head]))
  const walkKeys = walk.join('\n')
  const walked = useRef<string[]>([])
  useEffect(() => {
    const before = walked.current
    const keys = walkKeys ? walkKeys.split('\n') : []
    walked.current = keys
    setAt((current) => stayAt(before, keys, current))
  }, [walkKeys])

  const mark = async (row: InboxRow, action: MarkAction, extra: MarkExtra = {}) => {
    const next = await call<InboxView>('/inbox/mark', { key: row.key, signature: row.signature, action, ...extra })
    showInbox(next)
    return next
  }
  const markWithUndo = async (row: InboxRow, action: 'clear' | 'snooze' | 'mute', extra: MarkExtra, said: string) => {
    try {
      await mark(row, action, extra)
      showToast(said, { label: 'Undo', run: () => mark(row, `un${action}`) })
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const clear = (row: InboxRow) => markWithUndo(row, 'clear', {}, 'Cleared until something about it changes.')
  const snooze = (row: InboxRow, until: string, label: string) => markWithUndo(row, 'snooze', { untilWhat: 'time', until }, `Snoozed: ${label}.`)

  const send = (request: InboxRequest) => call<unknown>(request.path.replace(/^\/api/, ''), request.body ?? {}, request.method)
  const act = async (row: InboxRow, action: InboxAction) => {
    if (action.kind === 'answer' && action.request) return setAnswering(answering === row.key ? null : row.key)
    if (action.kind !== 'request' || !action.request) return action.href && openPage(action.href)
    try {
      const answer = await send(action.request)
      const undo = undoOf(answer)
      showToast(saidAfter(action.label, answer), undo ? { label: 'Undo', run: () => send(undo).then((said) => showToast(saidAfter('Undo', said))).then(reload) } : undefined)
      await reload()
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : String(failure))
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return
      const position = walk.findIndex((key) => key === at)
      const row = at === null ? undefined : rowOfKey.get(at)
      const head = at === null ? undefined : groupOfHead.get(at)
      const isWalk = keyPressed('inboxDown', event, 'never') || keyPressed('inboxUp', event, 'never')
      const isEnter = event.key === 'Enter' && document.activeElement === document.body
      const step = keyPressed('inboxDown', event, 'never')
        ? () => setAt(walk[Math.min(walk.length - 1, position + 1)] ?? null)
        : keyPressed('inboxUp', event, 'never')
          ? () => setAt(walk[Math.max(0, position - 1)] ?? null)
          : row && keyPressed('deskDone', event, 'never')
            ? () => void clear(row)
            : row && keyPressed('deskSnooze', event, 'never')
              ? () => void snooze(row, snoozeChoices(new Date())[0].until, '1 hour')
              : row && isEnter
                ? () => void runGated(gate, () => act(row, row.primary))
                : head && isEnter
                  ? () => (toggle(head.key), setAt(inGroup(head).shown[0]?.key ?? null))
                  : null
      if (!step) return
      event.preventDefault()
      if (at !== null && !isWalk && event.repeat) return
      step()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  useEffect(() => {
    if (at) document.querySelector(`[data-row="${CSS.escape(at)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const button = (row: InboxRow, action: InboxAction, primary: boolean): ReactNode =>
    action.kind === 'open' && action.href ? (
      <LinkBtn key={action.label} href={action.href} look={primary ? 'primary' : 'plain'}>
        {action.label}
      </LinkBtn>
    ) : (
      <Btn key={action.label} look={primary ? 'primary' : 'plain'} onClick={() => act(row, action)}>
        {action.label}
      </Btn>
    )

  // The time and the effort stand in two short lines, beside the two lines of the text, so the text keeps its room.
  const when = (row: InboxRow) => (
    <>
      {row.since && <span>{timeAgo(row.since)}</span>}
      {row.since && row.effort && <span className="sf-inbox-dot"> · </span>}
      {row.effort && <span>{row.effort}</span>}
    </>
  )
  // Under the name of its project a row says only the sub-ticket. The only row of a project has the name of the project as its title.
  const line = (row: InboxRow, primary: boolean, queue: string | null = null, alone = false) => {
    const place = { project: row.place.sub, sub: null }
    const project = alone ? row.place.project : null
    const asked = titleInPlace(row.title, row.place)
    const said = [project && [asked, row.pr && row.name].filter(Boolean).join(' · '), queue, restOfDetail(row)].filter(Boolean).join(' · ')
    const onHover = row.bucket === 'new' && (
      <span className="sf-on-hover">
        <Btn onClick={() => snooze(row, snoozeChoices(new Date())[0].until, '1 hour')}>Snooze</Btn>
        <Btn onClick={() => clear(row)}>Clear</Btn>
      </span>
    )
    return (
      <Row
        key={row.key}
        id={row.key}
        className={project ? 'sf-board-head' : 'sf-board-in'}
        selected={row.key === at}
        tone={row.tone}
        href={project ? projectHref(project) : undefined}
        pill={project && areaPill(project)}
        title={project ? <NamedTicket {...project} /> :
          <span className="sf-inbox-title">
            <span title={row.title}>{asked}</span>
            {row.pr && row.name && (
              <span className="sf-inbox-name" title={row.name}>
                {row.name}
              </span>
            )}
          </span>
        }
        detail={
          <span className={why.has(row.key) || answering === row.key ? 'sf-inbox-detail whole' : 'sf-inbox-detail'}>
            <span className="sf-inbox-where">
              <ProjectPath place={place} />
            </span>
            <span className="sf-inbox-said" title={said}>
              {said}
            </span>
          </span>
        }
        why={
          (why.has(row.key) || answering === row.key) && (
            <>
              {why.has(row.key) && row.why}
              {answering === row.key && (
                <AnswerBox
                  row={row}
                  onSent={async () => {
                    setAnswering(null)
                    showToast('Answer sent.')
                    await reload()
                  }}
                />
              )}
            </>
          )
        }
        actions={
          <>
            <span className="sf-inbox-extra">
              {row.secondary.length > 0 && onHover}
              {row.secondary.map((action) => button(row, action, false))}
            </span>
            <span className={row.since || row.effort ? 'sf-inbox-when' : 'sf-inbox-when none'}>
              {row.secondary.length === 0 && onHover}
              {when(row)}
            </span>
            {button(row, row.primary, primary)}
            <Menu label={`More for ${row.title}`}>
              <button type="button" onClick={() => setWhy(new Set(why.has(row.key) ? [...why].filter((key) => key !== row.key) : [...why, row.key]))}>
                Why is this here?
              </button>
              <hr />
              {snoozeChoices(new Date())
                .slice(0, 4)
                .map((choice) => (
                  <button key={choice.label} type="button" onClick={() => void snooze(row, choice.until, choice.label)}>
                    Snooze: {choice.label}
                  </button>
                ))}
              <button type="button" onClick={() => void markWithUndo(row, 'snooze', { untilWhat: 'change' }, 'Snoozed until something changes.')}>
                Snooze until something changes
              </button>
              <button type="button" onClick={() => setPicking(row)}>
                Snooze until…
              </button>
              {row.replies !== null && (
                <button type="button" onClick={() => void markWithUndo(row, 'snooze', { untilWhat: 'replies' }, 'Snoozed until new replies.')}>
                  Snooze until new replies
                </button>
              )}
              <hr />
              <button type="button" onClick={() => void clear(row)}>
                Clear
              </button>
              {row.mutable && (
                <button type="button" onClick={() => void markWithUndo(row, 'mute', {}, 'Muted. Find it under Later.')}>
                  Mute
                </button>
              )}
            </Menu>
          </>
        }
      />
    )
  }

  const areaPill = (project: Named) => {
    const area = areaWord({ kind: 'feature', ticket: project.id, project: null }, deskRows ?? [], areas)
    return area && <Pill tone="stopped">{area}</Pill>
  }
  const projectHref = (project: Named) => projectLink({ ticket: project.id, untracked: untracked.has(project.id) }, grown)
  const itemLines = (list: readonly WorkItemView[]) => list.map((item) => <ItemRow key={item.id} item={item} />)
  const firstRow = [...groupOfHead.values()].flatMap((group) => (opened(group) ? inGroup(group).shown : []))[0]?.key

  const groupLines = (group: RowGroup): ReactNode => {
    if (isOneLine(group) && picked === null) return line(group.rows[0], group.rows[0].key === firstRow, null, true)
    const open = opened(group)
    const { shown, more } = inGroup(group)
    const toRead = group.rows.filter(isToRead).length
    const next = more.some(isToRead) ? shown.find(isToRead) : undefined
    const hidden = more.length + (open && !whole.has(group.key) && picked === null ? group.items.length : 0)
    const name = group.project ? group.project.name || group.project.id : 'Other'
    return [
      group.project && <li key={headKey(group.key)} data-row={headKey(group.key)} className={['sf-row sf-board-head', at === headKey(group.key) ? 'selected' : '', open ? 'open' : ''].filter(Boolean).join(' ')}>
        <Mark tone={groupTone(group.rows)} />
        <div>
          <div className="sf-row-head">
            {group.project && (
              <a className="sf-row-title" href={projectHref(group.project)}>
                <NamedTicket {...group.project} />
              </a>
            )}{' '}
            {group.project && areaPill(group.project)}
          </div>
          <div className="sf-row-detail">{groupText(group)}</div>
        </div>
        <div className="sf-row-actions">
          {picked === null && (
            <Btn look="ghost" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} ${name}`} onClick={() => toggle(group.key)}>
              {open ? 'Hide' : 'Show'}
            </Btn>
          )}
        </div>
      </li>,
      ...(open ? shown.map((row) => line(row, row.key === firstRow, row === next ? `First of ${toRead} to read` : null)) : []),
      ...(open && (whole.has(group.key) || picked !== null) ? itemLines(group.items) : []),
      open && hidden > 0 && (
        <li key={`${headKey(group.key)}-more`} className="sf-row sf-board-more">
          <Mark tone="waiting" words="more" />
          <div className="sf-muted">{moreText(more, group.items.length)}</div>
          <div className="sf-row-actions">
            <Btn look="ghost" aria-label={`Show ${hidden} more of ${name}`} onClick={() => setWhole(new Set([...whole, group.key]))}>
              Show more
            </Btn>
          </div>
        </li>
      ),
    ]
  }

  const itemLine = (group: ItemGroupLine, who: 'app' | 'others' | null) => {
    const item = speakerOf(group, who)
    const others = group.items.length - 1
    return <ItemRow key={group.key} item={item} place={placeOfItem(item, places)} others={others} href={group.project && others > 0 ? projectHref(group.project) : undefined} />
  }

  const laterText = [snoozed.length > 0 && `${snoozed.length} snoozed`, muted.length > 0 && `${muted.length} muted`, quiet.length > 0 && `${quiet.length} waiting for an answer`].filter(Boolean).join(' · ')
  const laterDetail = (row: InboxRow, how: string) => [row.pr && row.name, placeText(row.place), how].filter(Boolean).join(' · ')
  const untilText = (row: SnoozedRow) => (row.untilWhat === 'time' && row.until ? snoozeNote(row.until, new Date()) : row.untilWhat === 'replies' ? 'until new replies' : 'until something changes')
  const finished = (items ?? []).filter((item) => item.group === 'finished' && (show !== 'bug' || item.kind === 'bug') && (picked === null || (placeOfItem(item, places).project?.id ?? NO_PROJECT) === picked)).length
  const quietOpen = picked !== null || isOpen(QUIET)

  return (
    <div className="sf-page sf-inbox">
      <Title title="Work" sub={view && headerText({ blocked: blocked.length, fresh: fresh.length }, all, isFiltered) + (reading ? ' so far' : '')}>
        {picked !== null && (
          <Btn look="ghost" onClick={() => pickProject(null)}>
            Show all projects
          </Btn>
        )}
        {(choices.length > 1 || picked !== null) && (
          <PickList
            label="Show one project"
            trigger={picked === null ? <span>All projects</span> : <NamedTicket {...pickedName} />}
            value={picked ?? ''}
            choices={[{ value: '', id: '', name: 'All projects', detail: countText(all) }, ...choices.map((choice) => ({ ...choice, detail: countText(choice) }))]}
            onPick={(value) => pickProject(value || null)}
          />
        )}
        <ShowMenu show={show} onShow={onShow} />
        <Btn onClick={() => openNew()}>New…</Btn>
      </Title>
      {tabs}
      <Trouble title="The server does not answer." error={error}>
        {view ? 'This is the last list it sent.' : 'So this is not an empty list.'}
      </Trouble>
      {reading && <Loading>{reading}</Loading>}
      <Notices />
      <Away />
      {!view && !error && <Loading />}
      {view && (
        <>
          {board.needs.length > 0 && (
            <>
              <Label>
                Needs you · {board.needs.length} project{board.needs.length === 1 ? '' : 's'}
              </Label>
              <Group label="Needs you">{board.needs.map(groupLines)}</Group>
            </>
          )}
          {blocked.length === 0 && picked !== null && (
            <Empty title={`Nothing in ${pickedName.name || pickedName.id} needs you`}>{all.blocked > 0 ? `${all.blocked} in other projects ${all.blocked === 1 ? 'is' : 'are'}.` : 'Nothing in the other projects either.'}</Empty>
          )}
          {blocked.length === 0 && picked === null && !reading && <Empty title={show === 'bug' ? 'No bug waits for you' : 'Nothing waits for you'}>Questions from Claude, stopped merges and replies to read show up here.</Empty>}
          {board.other && (
            <>
              <Label>Other · {board.other.rows.length}</Label>
              <Group label="Other">{groupLines(board.other)}</Group>
            </>
          )}
          {board.fresh.length > 0 && (
            <>
              <Label>
                New for you · {board.fresh.length} project{board.fresh.length === 1 ? '' : 's'}
              </Label>
              <Group label="New for you">{board.fresh.map(groupLines)}</Group>
            </>
          )}
          <Trouble title="The other work could not be read." error={itemsError} />
          {!items && !itemsError && <Loading>Loading the other work…</Loading>}
          {board.working.length > 0 && (
            <>
              <Label>Claude is working · {board.working.length}</Label>
              <Group lines label="Claude is working">
                {board.working.map((group) => itemLine(group, 'app'))}
              </Group>
            </>
          )}
          <Trouble title="The answers you wait for could not be read." error={waiting.error ?? waiting.data?.error} />
          {waits.length + board.waiting.length > 0 && (
            <>
              <Label>Waiting on others · {waits.length + board.waiting.length}</Label>
              <Group lines label="Waiting on others">
                {waits.map((wait) => {
                  const item = (items ?? []).find((one) => one.ticket === wait.ticket)
                  return <WaitRow key={wait.ticket} wait={wait} name={places.nameOf(wait.ticket) || item?.title || ''} place={places.of(wait.ticket)} href={item && itemLink(item.id)} run={runWait} />
                })}
                {board.waiting.map((group) => itemLine(group, 'others'))}
              </Group>
            </>
          )}
          {(board.quiet.length > 0 || laterText || finished > 0) && (
            <>
              <Label>Nothing new</Label>
              <Group lines label="Nothing new">
                {laterText && <Row tone="waiting" title="Later" detail={laterText} actions={<Btn look="ghost" onClick={() => setLater(true)}>Show later</Btn>} />}
                {board.quiet.length > 0 && (
                  <Row
                    tone="waiting"
                    title={`${board.quiet.length} more open`}
                    detail="No question and no news in these"
                    actions={
                      picked === null && (
                        <Btn look="ghost" aria-expanded={quietOpen} onClick={() => toggle(QUIET)}>
                          {quietOpen ? 'Hide' : 'Show open'}
                        </Btn>
                      )
                    }
                  />
                )}
                {quietOpen && board.quiet.map((group) => itemLine(group, null))}
                {finished > 0 && <Row tone="done" title={`${finished} finished`} detail="Their ticket is done in Linear" actions={<Btn look="ghost" onClick={() => onShow('finished')}>Show finished</Btn>} />}
              </Group>
            </>
          )}
        </>
      )}
      {show === 'open' && picked === null && <FinishSetup />}
      {picking && <SnoozeSheet title={picking.title} snooze={(until, label) => snooze(picking, until, label)} onClose={() => setPicking(null)} />}
      {later && (
        <Sheet title="Later" wide onClose={() => setLater(false)}>
          <div className="sf-inbox-later">
            <Group>
              {snoozed.map((row) => (
                <Row key={row.key} tone="waiting" title={row.title} detail={laterDetail(row, untilText(row))} actions={<Btn onClick={() => mark(row, 'unsnooze')}>Bring back</Btn>} />
              ))}
              {muted.map((row) => (
                <Row key={row.key} tone="waiting" title={row.title} detail={laterDetail(row, 'muted')} actions={<Btn onClick={() => mark(row, 'unmute')}>Unmute</Btn>} />
              ))}
              {quiet.map((row) => (
                <Row key={row.key} tone="waiting" title={row.title} detail={laterDetail(row, 'you wait for an answer there')} actions={<LinkBtn href={row.primary.href ?? itemLink(row.item)}>Open</LinkBtn>} />
              ))}
            </Group>
          </div>
        </Sheet>
      )}
    </div>
  )
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`
const moreText = (more: readonly InboxRow[], items: number): string => {
  const read = more.filter(isToRead).length
  const news = more.length - read
  return [read > 0 && `${plural(read, 'more pull request')} to read`, news > 0 && `${news} more new`, items > 0 && `${items} open with nothing new`].filter(Boolean).join(' · ')
}
