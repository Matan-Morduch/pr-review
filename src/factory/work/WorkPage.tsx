import { type ReactNode, useEffect, useState } from 'react'
import { fetchOpenPrs, fetchTicketsForMe, type OpenTicket } from '../../api'
import { groupByProject, type OpenPr } from '../../hub/openPrs'
import { ImproveContent } from '../../hub/ImprovePage'
import { refreshHub, useHub } from '../../hub/useHub'
import { ticketGroups } from '../../work/ticketTree'
import { openPage } from '../../lib/pageHistory'
import { shortPrTitle } from '../../lib/prTitle'
import { timeAgo } from '../../lib/time'
import { useUrlParam } from '../../lib/urlParam'
import type { WorkItemView } from '../itemTypes'
import { NEW_KINDS } from '../new/newWork'
import { openNew } from '../new/openNew'
import { call, useResource } from '../shell/api'
import { toneOfPr } from '../prTone'
import { itemLink, placeLink, prLink } from '../shell/routes'
import { Btn, Empty, Group, Label, LinkBtn, Loading, Row, Segmented, showToast, Title, Trouble } from '../ui/kit'
import { PickList } from '../ui/PickList'
import { NamedTicket, PlaceLine, SubLine } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { type Place, sayNamed } from '../projectOf'
import { ArchivedProjects } from './ArchivedProjects'
import { placeOfItem } from './board'
import { BoardView } from './BoardView'
import { ItemRow } from './ItemRow'
import { ShowMenu } from './ShowMenu'
import { askedRow, newestFirst, pullStatus, SHOW, type Show, showOf, startedItem, viewOf, WORK_VIEWS, type WorkView } from './workList'
import './work.css'
import './thisApp.css'

// What is over, or about this app itself: lists of their own, beside the page with the open work.
const OtherList = ({ show, onShow, tabs, items, error }: { show: Exclude<Show, 'open' | 'bug'>; onShow: (show: Show) => void; tabs: ReactNode; items: WorkItemView[] | null; error: string | null }) => {
  const places = usePlaces()
  const list = show === 'this-app' ? [] : newestFirst(items ?? [], show)
  return (
    <div className="sf-page">
      <Title title="Work" sub={show === 'this-app' ? 'Ideas and notes about this app' : items && `${list.length} ${show}`}>
        <Btn look="ghost" onClick={() => onShow('open')}>
          Show open work
        </Btn>
        <ShowMenu show={show} onShow={onShow} />
        <Btn onClick={() => openNew()}>New…</Btn>
      </Title>
      {tabs}
      <Trouble title="The list could not be read." error={error} />
      {show === 'archived' && <ArchivedProjects />}
      {show === 'this-app' ? (
        <div className="sf-this-app">
          <ImproveContent />
        </div>
      ) : !items ? (
        !error && <Loading />
      ) : list.length === 0 ? (
        <Empty title={show === 'archived' ? 'No archived items' : 'Nothing finished'}>{show === 'archived' ? 'Items you archive or close show up here.' : 'Items whose ticket is done in Linear show up here.'}</Empty>
      ) : (
        <Group lines label={SHOW[show]}>
          {list.map((item) => (
            <ItemRow key={item.id} item={item} place={placeOfItem(item, places)} />
          ))}
        </Group>
      )}
    </div>
  )
}

// The rows of Work already ask GitHub which teammates wait for your review, so this reads its answer.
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
      <Trouble title="GitHub could not be read." error={error} />
      {(!prs || !places.ready) && !error && <Loading>Loading from GitHub…</Loading>}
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
      <Trouble title="Linear could not be read." error={error} />
      {!tickets && !error && <p className="sf-muted">Linear is not connected, or still loading. Connect it in Settings › Connections.</p>}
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
  const show = showOf(useUrlParam('filter'))
  const onShow = (next: Show) => openPage(placeLink('work', next === 'open' ? {} : { filter: next }))
  const isList = view === 'items'
  const { data, error } = useResource<{ items: WorkItemView[] }>(isList ? '/items' : null)
  const tabs = (
    <div>
      <Segmented<WorkView> label="View" value={view} onChange={(next) => openPage(placeLink('work', next === 'items' ? {} : { view: next }))} choices={(Object.keys(WORK_VIEWS) as WorkView[]).map((value) => ({ value, label: WORK_VIEWS[value] }))} />
    </div>
  )
  if (isList && (show === 'open' || show === 'bug')) return <BoardView items={data?.items ?? null} itemsError={error} show={show} onShow={onShow} tabs={tabs} />
  if (isList) return <OtherList show={show as Exclude<Show, 'open' | 'bug'>} onShow={onShow} tabs={tabs} items={data?.items ?? null} error={error} />
  return (
    <div className="sf-page">
      <Title title="Work">
        <Btn onClick={() => openNew()}>New…</Btn>
      </Title>
      {tabs}
      {view === 'pulls' && <Pulls />}
      {view === 'tickets' && <Tickets />}
    </div>
  )
}
