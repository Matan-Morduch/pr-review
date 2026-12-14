import { useEffect, useMemo, useState } from 'react'
import { fetchOpenPrs, fetchTicketsForMe, type OpenTicket } from '../../api'
import { groupByProject, type OpenPr } from '../../hub/openPrs'
import { ImproveContent } from '../../hub/ImprovePage'
import { useDesk } from '../../hub/useDesk'
import { refreshHub, useHub } from '../../hub/useHub'
import { ticketGroups } from '../../work/ticketTree'
import { openPage } from '../../lib/pageHistory'
import { shortPrTitle } from '../../lib/prTitle'
import { timeAgo } from '../../lib/time'
import { setUrlParams } from '../../lib/urlParam'
import type { BarSegment, WorkItemView } from '../itemTypes'
import { NEW_KINDS } from '../new/newWork'
import { openNew } from '../new/openNew'
import { call, useResource } from '../shell/api'
import { toneOfPr } from '../prTone'
import { itemLink, placeLink, prLink } from '../shell/routes'
import { Btn, Chips, Empty, Group, Label, LinkBtn, Mark, Pill, Row, Segmented, showToast, Title } from '../ui/kit'
import { PickList } from '../ui/PickList'
import { mergedText, sideProject } from '../shell/sideProjects'
import { NamedTicket, PlaceLine, SubLine } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { NOWHERE, type Place, type Places, sayNamed } from '../projectOf'
import { alertLine, areaWord, askedRow, type Filter, FILTER_IDS, FILTERS, groupItems, projectPills, pullStatus, readFilters, stageLine, startedItem, toggleFilter, viewOf, WHO_WORD, withoutMergedCount, WORK_VIEWS, type WorkView } from './workList'
import './work.css'

const FILTERS_KEY = 'pr-review.work-filters'
const KIND = { feature: 'Feature', bug: 'Bug', task: 'Task', idea: 'Idea' } as const
const WORDS = { done: 'merged', moving: 'moving', you: 'need you', stopped: 'stopped', waiting: 'waiting' } as const

const PrBar = ({ segments }: { segments: BarSegment[] }) => {
  const total = segments.reduce((sum, segment) => sum + segment.count, 0)
  if (total === 0) return null
  const words = segments.filter((segment) => segment.count > 0).map((segment) => `${segment.count} ${WORDS[segment.tone]}`)
  return (
    <span className="sf-prbar" role="img" aria-label={words.join(', ')} title={words.join(', ')}>
      {segments.map((segment) => segment.count > 0 && <i key={segment.tone} className={segment.tone} style={{ flexGrow: segment.count }} />)}
    </span>
  )
}

const WhoPill = ({ item }: { item: WorkItemView }) => <Pill tone={item.next.who === 'you' ? 'you' : item.next.who === 'app' ? 'moving' : undefined}>{WHO_WORD[item.next.who]}</Pill>

// The name of a feature is its project; a bug, a request and a feature inside a bigger one say what they are under.
const placeOfItem = (item: WorkItemView, places: Places): Place => {
  const place = item.ticket ? places.of(item.ticket, item.project) : item.project ? places.of(item.project) : NOWHERE
  return item.kind === 'feature' && !place.sub ? NOWHERE : place
}

const ItemRow = ({ item, project, merged = null, area, place }: { item: WorkItemView; project: boolean; merged?: string | null; area: string | null; place: Place }) => (
  <Row
    key={item.id}
    id={item.id}
    lead={
      project ? undefined : (
        <span className="sf-kind">
          <Mark tone={item.next.tone} />
          <Pill>{KIND[item.kind]}</Pill>
        </span>
      )
    }
    tone={item.next.tone}
    title={place.project || !item.ticket ? item.title : <NamedTicket id={item.ticket} name={item.title === item.ticket ? '' : item.title} />}
    href={itemLink(item.id)}
    pill={(project || area) && <span className="sf-muted">{area && <Pill tone="stopped">{area}</Pill>} {project && projectPills(item, merged)}</span>}
    detail={
      <PlaceLine place={place} title={item.title}>
        {[alertLine(item, Date.now()), item.next.text, project ? withoutMergedCount(item.next.sub) : item.next.sub, project ? null : stageLine(item)].filter(Boolean).join(' · ')}
        {item.error && <span className="sf-work-error"> · {item.error}</span>}
      </PlaceLine>
    }
    actions={
      <>
        {project && <PrBar segments={item.bar} />}
        <span className="sf-who">
          <WhoPill item={item} />
        </span>
      </>
    }
  />
)

const Items = ({ view }: { view: 'items' | 'projects' }) => {
  const { data, error } = useResource<{ items: WorkItemView[] }>('/items')
  const [filters, setFilters] = useState<Filter[]>(() => {
    const asked = new URLSearchParams(window.location.search).get('filter')
    return asked ? readFilters(JSON.stringify(asked.split(','))) : readFilters(window.localStorage.getItem(FILTERS_KEY))
  })
  const desk = useDesk()
  const { hub } = useHub()
  const places = usePlaces()
  const mergedOf = (item: WorkItemView) => {
    const project = view === 'projects' ? hub?.projects.find((entry) => entry.ticket === item.ticket) : undefined
    return project ? mergedText(sideProject(project)) : null
  }
  const [finished, setFinished] = useState(false)
  const toggle = (filter: Filter) => {
    const next = toggleFilter(filters, filter)
    setFilters(next)
    // From here on your own choice counts, also after a reload.
    setUrlParams({ filter: null })
    window.localStorage.setItem(FILTERS_KEY, JSON.stringify(next))
  }
  // Every project is a feature, so there the kinds would only hide everything.
  const offered = view === 'projects' ? FILTER_IDS.filter((id) => !['feature', 'bug', 'alert', 'task', 'idea'].includes(id)) : FILTER_IDS
  const used = useMemo(() => filters.filter((filter) => offered.includes(filter)), [filters, view])
  const groups = useMemo(() => groupItems(data?.items ?? [], view, used), [data, view, used])
  const list = (items: WorkItemView[], label: string) => <Group lines label={label}>{items.map((item) => <ItemRow key={item.id} item={item} project={view === 'projects'} merged={mergedOf(item)} place={placeOfItem(item, places)} area={areaWord(item, desk.items ?? [], desk.areas)} />)}</Group>
  const archived = used.includes('archived')
  const thisApp = used.includes('this-app')
  const nothing = groups.active.length + groups.waiting.length + groups.finished.length === 0
  return (
    <>
      <Chips label="Filters" choices={offered.map((value) => ({ value, label: FILTERS[value] }))} on={new Set(used)} onToggle={toggle} />
      {error && (
        <div className="sf-card" role="alert">
          <b>The list could not be read.</b> <span className="sf-muted">{error}</span>
        </div>
      )}
      {thisApp && (
        <div className="sf-this-app">
          <ImproveContent />
        </div>
      )}
      {!thisApp && !data && !error && <p className="sf-muted">Loading…</p>}
      {!thisApp && data && archived && (groups.archived.length > 0 ? list(groups.archived, 'Archived') : <Empty title="Nothing archived">Items you archive or close show up here.</Empty>)}
      {!thisApp && data && !archived && (
        <>
          {groups.active.length > 0 && list(groups.active, 'In progress')}
          {groups.waiting.length > 0 && (
            <>
              <Label>Waiting on others · {groups.waiting.length}</Label>
              {list(groups.waiting, 'Waiting on others')}
            </>
          )}
          {groups.finished.length > 0 && (
            <>
              <Group label="Finished">
                <Row
                  tone="done"
                  title={`${groups.finished.length} finished`}
                  detail="parent ticket Done in Linear"
                  actions={
                    <Btn look="ghost" aria-expanded={finished} onClick={() => setFinished(!finished)}>
                      {finished ? 'Hide' : 'Show'}
                    </Btn>
                  }
                />
              </Group>
              {finished && list(groups.finished, 'Finished items')}
            </>
          )}
          {nothing &&
            (used.length > 0 ? (
              <Empty title="Nothing matches">Turn a filter off to see more.</Empty>
            ) : (
              <Empty title="No work yet">
                <p>Start a feature from a ticket, a bug, a task or an idea. A ticket you already work on can be tracked too.</p>
                <Btn onClick={() => openNew()}>New…</Btn>
              </Empty>
            ))}
        </>
      )}
    </>
  )
}

// The Inbox already asks GitHub which teammates wait for your review, so this reads its answer.
interface InboxAnswer {
  blocked: AskedRow[]
  fresh: AskedRow[]
}
interface AskedRow {
  key: string
  rule: string
  title: string
  name: string
  place: Place
  since: string | null
  pr: { repo: string; number: number } | null
}

const Pulls = () => {
  const { hub } = useHub()
  const [prs, setPrs] = useState<OpenPr[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const asked = useResource<InboxAnswer>('/inbox')
  const places = usePlaces()
  useEffect(() => {
    fetchOpenPrs().then(
      (answer) => setPrs(answer.prs),
      (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)),
    )
  }, [])
  const projects = hub?.projects ?? []
  const groups = prs && places.ready ? groupByProject(prs, places) : []
  const requests = [...(asked.data?.blocked ?? []), ...(asked.data?.fresh ?? [])].filter((row) => row.rule === 'teammate-review')
  const statusOf = (pr: OpenPr) => projects.flatMap((project) => project.prs).find((known) => known.repo === pr.repo && known.number === pr.number)
  const attach = async (pr: OpenPr, ticket: string) => {
    const key = `${pr.repo}#${pr.number}`
    try {
      await call('/attached-prs', { pr: key, ticket })
      showToast(`#${pr.number} is in ${places.nameOf(ticket) || ticket} now.`, {
        label: 'Undo',
        run: async () => {
          await call('/attached-prs', { pr: key, ticket: null })
          await refreshHub(true)
        },
      })
      await refreshHub(true)
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : String(failure))
    }
  }
  return (
    <>
      {error && (
        <div className="sf-card" role="alert">
          <b>GitHub could not be read.</b> <span className="sf-muted">{error}</span>
        </div>
      )}
      {(!prs || !places.ready) && !error && <p className="sf-muted">Loading from GitHub…</p>}
      {requests.length > 0 && (
        <>
          <Label>Asked to review you · {requests.length}</Label>
          <Group lines label="Asked to review you">
            {requests.map((row) => (
              <Row key={row.key} tone="you" {...askedRow(row)} href={row.pr ? prLink(row.pr.repo, row.pr.number) : undefined} detail={<PlaceLine place={row.place}>{askedRow(row).detail}</PlaceLine>} />
            ))}
          </Group>
        </>
      )}
      {prs && prs.length === 0 && <Empty title="No open pull requests">Every pull request you open shows up here, by project.</Empty>}
      {groups.map((group) => (
        <section key={group.ticket || 'none'} className="sf-work-group">
          <Label>
            {group.ticket ? <NamedTicket id={group.ticket} name={group.title} /> : 'No ticket'} · {group.prs.length} open
          </Label>
          <Group lines label={group.title || group.ticket || 'No ticket'}>
            {group.prs.map((pr) => {
              const known = statusOf(pr)
              return (
              <Row
                key={`${pr.repo}#${pr.number}`}
                tone={known ? toneOfPr(known) : 'waiting'}
                title={`#${pr.number} ${shortPrTitle(pr.title)}`}
                full={pr.title}
                href={prLink(pr.repo, pr.number)}
                detail={<SubLine place={places.ofPr(pr)}>{[known && pullStatus(known.status), pr.repo !== 'anchor-g/mono' && pr.repo, pr.draft && 'draft', `changed ${timeAgo(pr.updatedAt)}`].filter(Boolean).join(' · ')}</SubLine>}
                actions={
                  <>
                    {!known && projects.length > 0 && <PickList label={`Add #${pr.number} to a project`} trigger={<span>Add to a project…</span>} choices={projects.map((project) => ({ value: project.ticket, id: project.ticket, name: project.title === project.ticket ? '' : project.title }))} onPick={(ticket) => attach(pr, ticket)} />}
                    <LinkBtn look="ghost" href={pr.url} external>
                      GitHub
                    </LinkBtn>
                  </>
                }
              />
              )
            })}
          </Group>
        </section>
      ))}
    </>
  )
}

const Tickets = () => {
  const items = useResource<{ items: WorkItemView[] }>('/items').data?.items ?? []
  const [tickets, setTickets] = useState<OpenTicket[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = (fresh: boolean) =>
    fetchTicketsForMe(fresh).then(
      (answer) => {
        setTickets(answer.tickets)
        setError(answer.error)
      },
      (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)),
    )
  useEffect(() => void load(false), [])
  return (
    <>
      {error && (
        <div className="sf-card" role="alert">
          <b>Linear could not be read.</b> <span className="sf-muted">{error}</span>
        </div>
      )}
      {!tickets && !error && <p className="sf-muted">Linear is not connected, or still loading. Connect it in Settings › Integrations.</p>}
      {tickets && tickets.length === 0 && <Empty title="No tickets wait for you">Open tickets assigned to you that nobody started show up here.</Empty>}
      {tickets && tickets.length > 0 &&
        ticketGroups(tickets).map((group) => (
          <section key={group.parent?.id ?? 'none'} className="sf-work-group">
            <Label>
              {group.parent ? <NamedTicket id={group.parent.id} name={group.parent.title} /> : 'On their own'} · {group.tickets.length}
            </Label>
            <Group lines label={group.parent ? `Tickets of ${group.parent.title}` : 'Tickets for you'}>
              {group.tickets.map((ticket) => {
            const started = startedItem(items, ticket.id)
            return (
            <Row
              key={ticket.id}
              tone="waiting"
              title={<NamedTicket id={ticket.id} name={ticket.title} />}
              detail={[ticket.parent && ticket.parent.id !== group.parent?.id && `part of ${sayNamed({ id: ticket.parent.id, name: ticket.parent.title })}`, ticket.state, `changed ${timeAgo(ticket.updatedAt)}`].filter(Boolean).join(' · ')}
              actions={
                <>
                  <LinkBtn look="ghost" href={ticket.url} external>
                    Linear
                  </LinkBtn>
                  {started ? <LinkBtn href={itemLink(started.id)}>Open</LinkBtn> : <Btn onClick={() => openNew('feature', { ticket: ticket.id })}>Start</Btn>}
                </>
              }
            />
            )
              })}
            </Group>
          </section>
        ))}
      <div>
        <Btn look="ghost" onClick={() => load(true)}>
          Read Linear again
        </Btn>
      </div>
    </>
  )
}

export const WorkPage = ({ view: asked }: { view: string }) => {
  const view = viewOf(asked)
  // An old "start work" address opens the New… sheet once; a reload must not open it again.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const kind = params.get('new')
    if (!kind) return
    params.delete('new')
    window.history.replaceState(window.history.state, '', `?${params}`)
    openNew(NEW_KINDS.find((option) => option === kind) ?? true)
  }, [])
  return (
    <div className="sf-page">
      <Title title="Work">
        <Btn look="primary" onClick={() => openNew()}>
          New…
        </Btn>
      </Title>
      <div>
        <Segmented<WorkView> label="View" value={view} onChange={(next) => openPage(placeLink('work', { view: next }))} choices={(Object.keys(WORK_VIEWS) as WorkView[]).map((value) => ({ value, label: WORK_VIEWS[value] }))} />
      </div>
      {(view === 'items' || view === 'projects') && <Items key={new URLSearchParams(window.location.search).get('filter') ?? ''} view={view} />}
      {view === 'pulls' && <Pulls />}
      {view === 'tickets' && <Tickets />}
    </div>
  )
}
