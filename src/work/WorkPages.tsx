import { plainAnswer, plainTool } from '../lib/plainRun'
import { QUIET_X } from './quietClose'
import { RunAsYouPanel } from './CommandForYou'
import { keptForMatan } from './runAsYou'
import { ActionButton, BusyButton, useAction } from '../components/ActionButton'
import { ClaudeAnswer, ClaudeFull } from '../components/ClaudeAnswer'
import { ActionChoices, type ChoiceOption, DecisionCards, type DecisionReply, NeedsYou } from './NeedsYou'
import { decisionsOf, type DecisionScope, openDecisions, unsentDecisions } from './decisions'
import { appLinkOfPr } from '../hub/openPrs'
import { FixTracker } from './FixTracker'
import { CloseStage } from './CloseStage'
import { keptOld } from '../lib/urlParam'
import { WaitPanel } from '../hub/WaitPanel'
import { PaneResizer } from '../lib/PaneResizer'
import { ScreenFullIcon, SidebarCollapseIcon, SidebarExpandIcon } from '@primer/octicons-react'
import { TicketDialog } from '../hub/TicketDialog'
import { type ClipboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import {
  addWorkFile,
  type AlertsView,
  startFreshLead,
  type ClaudeRun,
  createWork,
  fetchAlerts,
  fetchOrchestrator,
  fetchTicketsForMe,
  fetchWork,
  fetchWorkAgents,
  fetchWorkList,
  fetchWorkSpec,
  investigateAlert,
  type OpenTicket,
  refreshAlerts,
  removeAlert,
  closeInvestigation,
  closeQuietly,
  runWorkStep,
  stopWork,
  unqueueWork,
  updateWork,
  workEventsUrl,
  type WorkView,
  workRawUrl,
} from '../api'
import { ClaudeText, MarkdownDoc } from '../components/Markdown'
import { formatDuration, useElapsed } from '../lib/duration'
import { openPage } from '../lib/pageHistory'
import { timeAgo } from '../lib/time'
import { useRunStream } from '../review/useClaudeRun'
import { Drawer, HubTopBar } from '../hub/Chrome'
import { readNewWork, readText, saveNewWork, saveText, WORK_DRAFTS } from './localText'
import { AT_ONCE_CHOICES, type AtOnce, canOpenStage, cleanLink, firstStep, fixTicketOf, startLinks, investigationState, ticketsOfWork, type DesignBoard, type EvidenceSource, linkKind, type LaunchMode, readySlices, type Slice, stackOrder, STAGES, type StepName, type WorkKind } from './work'
import { type TicketNode, ticketTree } from './ticketTree'
import { type TaskReport, taskSteps } from './task'
import { slackHref } from '../lib/slackLink'
import { withTimeout } from '../lib/timeout'
import { reachedSteps } from '../hub/agentSteps'
import { BuildPanel, useBuildRows } from './BuildPanel'
import { FeatureStages } from './FeatureStages'
import { OrchestratorPanel } from '../hub/OrchestratorPanel'
import { copyText } from '../lib/copyText'
import { sharedThread } from './lead'
import { BtwPanel } from '../components/BtwPanel'
import { BtwHint } from '../components/BtwHint'
import { AuditGate, BuildBlocked } from './AuditGate'
import { buildBlock } from './buildGate'
import { planBlock } from './planReview'
import { BTW_HINT, btwQuestion, isBtw } from '../lib/btw'
import { useBtw } from '../lib/useBtw'
import type { OrchestratorMessage } from '../hub/orchestrator'
import './work.css'
import { TicketDraftPanel } from './TicketDraftPanel'
import { kindWord } from './sessionsView'
import { useTopic, watchTopics } from '../lib/stream/useTopic'
import { workTopic } from '../lib/topics'

const KIND_LABEL: Record<WorkKind, string> = { ticket: 'Ticket', idea: 'Idea', alert: 'Alert', task: 'Task' }
const LINK_LABEL: Record<string, string> = { linear: 'Linear', slack: 'Slack', sentry: 'Sentry', canvas: 'Design canvas', pr: 'Pull request', other: 'Link' }

const errorText = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))

const fileToBase64 = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'))
    reader.readAsDataURL(file)
  })

const pastedFiles = (event: ClipboardEvent): File[] =>
  [...event.clipboardData.items].filter((item) => item.kind === 'file').map((item) => item.getAsFile()).filter((file): file is File => file !== null)

const namedFile = (file: File, index: number) => (file.name && file.name !== 'image.png' ? file.name : `pasted-${new Date().toISOString().replace(/[:.]/g, '-')}-${index}.png`)

const Page = ({ title, crumbs, children, wide = false }: { title: string; crumbs: { label: string; href?: string }[]; children: ReactNode; wide?: boolean }) => {
  useEffect(() => {
    document.title = `${title} — Software Factory`
  }, [title])
  return (
    <div className="app">
      <HubTopBar crumbs={[{ label: 'Hub', href: '?' }, ...crumbs]} />
      <Drawer current={{}} />
      <main className={wide ? 'hub-page wk-page wk-page-inspector' : 'hub-page wk-page'}>{children}</main>
    </div>
  )
}

export const StartWorkButton = () => (
  <a className="btn btn-primary" href="?start=1" onClick={(event) => (event.preventDefault(), openPage('?start=1'))}>
    Start work
  </a>
)

const ALERTS_WAIT_MS = 20_000
const NO_ANSWER = 'The app on homebox did not answer in 20 seconds. Check that this computer can reach homebox (a VPN can block it), then try again.'

const go = (search: string) => (event: { preventDefault: () => void }) => {
  event.preventDefault()
  openPage(search)
}

const Doors = () => (
  <div className="wk-doors">
    <a className="wk-door" href="?new=ticket" onClick={go('?new=ticket')}>
      <b>A ticket from product</b>
      <span className="muted">Read it with its design, answer the questions, split it, start agents.</span>
    </a>
    <a className="wk-door" href="?new=idea" onClick={go('?new=idea')}>
      <b>An idea of yours</b>
      <span className="muted">Think it through with Claude. When it is settled, it becomes a ticket.</span>
    </a>
    <a className="wk-door" href="?new=alert" onClick={go('?new=alert')}>
      <b>An alert or escalation</b>
      <span className="muted">Claude investigates on the team machine, then you pick the next step.</span>
    </a>
    <a className="wk-door" href="?new=task" onClick={go('?new=task')}>
      <b>A task for Claude</b>
      <span className="muted">Work that already exists: a thread, a PR. Claude plans, you approve, it asks before any write.</span>
    </a>
  </div>
)

export const StartPage = () => {
  const [allItems, setAllItems] = useState<WorkView[] | null>(null)
  const items = allItems?.filter((item) => !item.archived) ?? null
  const investigations = allItems?.filter((item) => item.kind === 'alert' || item.alert !== null) ?? null
  const [tickets, setTickets] = useState<{ tickets: OpenTicket[] | null; error: string | null } | null>(null)
  const [alerts, setAlerts] = useState<AlertsView | null>(null)
  const [alertsError, setAlertsError] = useState<string | null>(null)
  const [readingAlerts, setReadingAlerts] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const loadAlerts = useCallback(() => {
    setAlertsError(null)
    return withTimeout(fetchAlerts(), ALERTS_WAIT_MS, NO_ANSWER).then(setAlerts, (failure) => setAlertsError(errorText(failure)))
  }, [])
  const readChannels = () => {
    setReadingAlerts(true)
    setAlertsError(null)
    return withTimeout(refreshAlerts(), ALERTS_WAIT_MS, NO_ANSWER)
      .then(setAlerts, (failure) => setAlertsError(errorText(failure)))
      .finally(() => setReadingAlerts(false))
  }
  const load = useCallback(() => {
    fetchWorkList(true).then((view) => setAllItems(view.items), (failure) => setError(errorText(failure)))
    fetchTicketsForMe(false).then(setTickets, (failure) => setTickets({ tickets: null, error: errorText(failure) }))
    loadAlerts()
  }, [loadAlerts])
  useEffect(load, [load])
  const loadAlertsQuietly = useCallback(() => fetchAlerts().then(setAlerts, () => undefined), [])
  useTopic(['alerts', 'runs'], loadAlertsQuietly, { downMs: alerts?.loading ? 5000 : 60_000, first: false })
  const startTicket = async (ticket: OpenTicket) => {
    setBusy(ticket.id)
    try {
      const created = await createWork({ kind: 'ticket', links: [ticket.url], notes: '', ticket: ticket.id, title: `${ticket.id} · ${ticket.title}` })
      openPage(`?work=${created.id}`)
    } catch (failure) {
      setError(errorText(failure))
      setBusy(null)
    }
  }
  const investigate = async (link: string, title: string) => {
    setBusy(link)
    try {
      const created = await investigateAlert({ link, title })
      openPage(`?work=${created.id}`)
    } catch (failure) {
      setError(errorText(failure))
      setBusy(null)
    }
  }
  const remove = async (link: string) => {
    try {
      setAlerts(await removeAlert(link))
    } catch (failure) {
      setError(errorText(failure))
    }
  }
  const working = new Set((items ?? []).flatMap((item) => [item.ticket ?? '', ...item.links.map((link) => link.url)]))
  const investigationOf = (link: string) => (items ?? []).find((item) => item.kind === 'alert' && item.links.some((entry) => entry.url === link)) ?? null
  const stopInvestigation = async (id: string) => {
    try {
      await stopWork(id, false)
      load()
    } catch (failure) {
      setError(errorText(failure))
    }
  }
  const [tab, setTab] = useState<StartTab>(readStartTab)
  const [closedTickets, setClosedTickets] = useState<string[]>(() => readList(TREE_CLOSED))
  const toggleTicket = (id: string) => {
    const next = closedTickets.includes(id) ? closedTickets.filter((known) => known !== id) : [...closedTickets, id]
    window.localStorage.setItem(TREE_CLOSED, JSON.stringify(next))
    setClosedTickets(next)
  }
  const [seenAlerts] = useState<string[] | null>(() => (window.localStorage.getItem(ALERTS_SEEN) === null ? null : readList(ALERTS_SEEN)))
  useEffect(() => {
    if (tab === 'alerts' && alerts && !alerts.loading) window.localStorage.setItem(ALERTS_SEEN, JSON.stringify(alerts.alerts.map((alert) => alert.link).slice(0, 200)))
  }, [tab, alerts])
  const chooseTab = (next: StartTab) => {
    setTab(next)
    const params = new URLSearchParams(window.location.search)
    params.set('tab', next)
    window.history.replaceState(window.history.state, '', `?${params.toString()}`)
  }
  const counts: Record<StartTab, number | null> = { progress: items?.length ?? null, tickets: tickets?.tickets?.length ?? null, alerts: alerts?.alerts.length ?? null, investigations: investigations?.filter((item) => !item.archived).length ?? null }
  const channelOf = (item: WorkView) => {
    const link = item.links.find((entry) => entry.kind === 'slack')?.url ?? ''
    return alerts?.alerts.find((alert) => alert.link === link)?.channel ?? CHANNEL_BY_ID[/archives\/([A-Z0-9]+)/.exec(link)?.[1] ?? ''] ?? 'Slack'
  }
  return (
    <Page title="Start work" crumbs={[{ label: 'Start work' }]}>
      <div className="hub-head">
        <h1>Start work</h1>
        <span className="muted">A ticket, an idea, an alert, or a task for work that already exists. Everything starts on one page where you add links and your own notes.</span>
      </div>
      {error && <div className="banner banner-error">{error}</div>}
      <Doors />
      <div className="tabs" role="tablist" aria-label="Your work">
        {START_TABS.map((entry) => (
          <button key={entry.id} role="tab" aria-selected={tab === entry.id} className={tab === entry.id ? 'tab tab-on' : 'tab'} onClick={() => chooseTab(entry.id)}>
            {entry.label}
            {counts[entry.id] !== null && <span className="tab-count">{counts[entry.id]}</span>}
          </button>
        ))}
      </div>
      {tab === 'progress' && (
        <section className="wk-table" aria-label="In progress">
          <div className="wk-table-head">
            <span className="muted">Work you started here, newest first.</span>
          </div>
          <div className="wk-table-body">
            {!items && <div className="muted wk-table-empty">Loading…</div>}
            {items?.length === 0 && <div className="muted wk-table-empty">Nothing yet. Pick a ticket from Tickets for you, or start from one of the cards above.</div>}
            {items?.map((item) => (
              <a key={item.id} className="wk-row wk-row-link" href={`?work=${item.id}`} onClick={go(`?work=${item.id}`)}>
                <span className={`wk-kind wk-kind-${item.kind}`}>{kindWord(item.kind, item.slices.length)}</span>
                <span className="wk-row-title">{item.title}</span>
                <span className="muted">{item.running || item.teamRunning ? 'Claude is working' : (STAGES[item.kind].find((stage) => stage.id === item.stage)?.label ?? item.stage)}</span>
                <span className="muted wk-row-when">{timeAgo(item.updatedAt)}</span>
              </a>
            ))}
          </div>
        </section>
      )}
      {tab === 'tickets' && (
        <section className="wk-table" aria-label="Tickets for you">
          <div className="wk-table-head">
            <span className="muted">Assigned to you in Linear and not started. Sub-tickets sit under their parent.</span>
            <span className="file-spacer" />
            <ActionButton className="btn" onClick={() => fetchTicketsForMe(true).then(setTickets, (failure) => setTickets({ tickets: null, error: errorText(failure) }))}>
              Refresh
            </ActionButton>
          </div>
          <div className="wk-table-body">
            {!tickets && <div className="muted wk-table-empty">Loading…</div>}
            {tickets?.error && <div className="hub-text-changed wk-table-empty">{tickets.error}</div>}
            {tickets && tickets.tickets === null && !tickets.error && <div className="muted wk-table-empty">Add a Linear API key in Settings to see them.</div>}
            {tickets?.tickets?.length === 0 && <div className="muted wk-table-empty">None.</div>}
            {ticketTree(tickets?.tickets ?? []).map((node) => (
              <TicketRow key={node.id} node={node} depth={0} busy={busy} working={working} closed={closedTickets} onToggle={toggleTicket} onStart={(ticket) => startTicket(ticket)} />
            ))}
          </div>
        </section>
      )}
      {tab === 'investigations' && (
        <section className="wk-table" aria-label="Investigations">
          <div className="wk-table-head">
            <span className="muted">Every alert and escalation you sent Claude to investigate, open ones first. Closed ones stay here.</span>
          </div>
          <div className="wk-table-body">
            {!investigations && <div className="muted wk-table-empty">Loading…</div>}
            {investigations?.length === 0 && <div className="muted wk-table-empty">None yet. Press Investigate on an alert.</div>}
            {investigations && investigations.length > 0 && (
              <table className="wk-alerts">
                <thead>
                  <tr>
                    <th scope="col">Channel</th>
                    <th scope="col">Investigation</th>
                    <th scope="col">State</th>
                    <th scope="col">Started</th>
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[...investigations]
                    .sort((left, right) => Number(left.archived) - Number(right.archived) || right.updatedAt.localeCompare(left.updatedAt))
                    .map((item) => {
                      const state = investigationState(item)
                      const channel = channelOf(item)
                      return (
                        <tr key={item.id} className={item.archived ? 'wk-row-done' : ''}>
                          <td className="wk-alert-channel">
                            <span className={channel === '#rnd-escalations' ? 'wk-channel wk-channel-escalation' : 'wk-channel'}>{channel}</span>
                          </td>
                          <td className="wk-alert-title">{item.title}</td>
                          <td className="wk-alert-state">
                            <span className={`wk-state wk-state-${state.tone}`}>
                              {state.tone === 'machine' && <span className="mini-spinner" aria-hidden="true" />}
                              {state.label}
                            </span>
                          </td>
                          <td className="muted wk-alert-when">{timeAgo(item.createdAt)}</td>
                          <td className="wk-alert-actions">
                            <a className="btn" href={`?work=${item.id}`} onClick={go(`?work=${item.id}`)}>
                              Open
                            </a>
                            {item.links.find((link) => link.kind === 'slack') && (
                              <a className="btn" href={slackHref(item.links.find((link) => link.kind === 'slack')?.url ?? '')}>
                                View in Slack
                              </a>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}
      {tab === 'alerts' && (
        <section className="wk-table" aria-label="Alerts">
          <div className="wk-table-head">
            <span className="muted">
              #rnd-escalations first, then #production. Read every hour: the last day, plus a check of each older one by its link. Ones marked done or declined leave the list. Read on {alerts?.machineName ?? '…'}
              {alerts?.loadedAt ? ` · ${timeAgo(alerts.loadedAt)}` : ''}. Nothing is investigated until you press Investigate.
            </span>
            <span className="file-spacer" />
            <ActionButton className="btn" disabled={readingAlerts || alerts?.loading} onClick={readChannels}>
              {(readingAlerts || alerts?.loading) && <span className="mini-spinner" aria-hidden="true" />}
              {readingAlerts ? 'Starting…' : alerts?.loading ? 'Reading the channels…' : 'Read the channels'}
            </ActionButton>
          </div>
          <div className="wk-table-body">
            {alertsError && (
              <div className="hub-text-changed wk-table-empty">
                {alertsError}{' '}
                <ActionButton className="btn" onClick={loadAlerts}>
                  Try again
                </ActionButton>
              </div>
            )}
            {!alerts && !alertsError && <div className="muted wk-table-empty">Loading the alerts…</div>}
            {alerts?.warning && <div className="hub-text-changed wk-table-empty">{alerts.warning}</div>}
            {alerts?.error && <div className="hub-text-changed wk-table-empty">{alerts.error}</div>}
            {alerts && alerts.alerts.length === 0 && !alerts.loading && <div className="muted wk-table-empty">No open alerts.</div>}
            {alerts && alerts.alerts.length > 0 && (
              <table className="wk-alerts">
                <thead>
                  <tr>
                    <th scope="col">Channel</th>
                    <th scope="col">Alert</th>
                    <th scope="col">Posted</th>
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {alerts.alerts.map((alert) => (
                    <tr key={alert.link} className={`${alert.handled ? 'wk-row-done' : ''}${seenAlerts && !seenAlerts.includes(alert.link) ? ' wk-row-new' : ''}`}>
                      <td className="wk-alert-channel">
                        <span className={alert.channel === '#rnd-escalations' ? 'wk-channel wk-channel-escalation' : 'wk-channel'}>{alert.channel}</span>
                      </td>
                      <td className="wk-alert-title">{alert.title}</td>
                      <td className="muted wk-alert-when">{alert.at ? timeAgo(alert.at) : ''}</td>
                      <td className="wk-alert-actions">
                        {investigationOf(alert.link)?.running ? (
                          <>
                            <span className="muted">Investigating</span>
                            <ActionButton className="btn" onClick={() => stopInvestigation(investigationOf(alert.link)?.id ?? '')} title="Stops Claude's investigation of this alert">
                              Stop
                            </ActionButton>
                          </>
                        ) : investigationOf(alert.link) ? (
                          <a className="btn" href={`?work=${investigationOf(alert.link)?.id}`} onClick={go(`?work=${investigationOf(alert.link)?.id}`)}>
                            Open
                          </a>
                        ) : (
                          <ActionButton
                            className="btn"
                            disabled={busy !== null}
                            onClick={() => investigate(alert.link, alert.title)}
                            title="Claude adds 👀 to the alert in Slack so the team sees it is taken, then investigates read-only on the team machine"
                          >
                            {busy === alert.link ? 'Starting…' : 'Investigate'}
                          </ActionButton>
                        )}
                        <a className="btn" href={slackHref(alert.link)} title="Opens the thread in the Slack app">
                          View in Slack
                        </a>
                        <ActionButton className="icon-button wk-row-remove" aria-label={`Remove ${alert.title} from the list`} title="Remove from the list" onClick={() => remove(alert.link)}>
                          ×
                        </ActionButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}
    </Page>
  )
}

type StartTab = 'progress' | 'tickets' | 'alerts' | 'investigations'

const CHANNEL_BY_ID: Record<string, string> = { C0601301CJV: '#rnd-escalations', C02GWV1PHM0: '#production' }

const TREE_CLOSED = 'pr-review.ticket-tree-closed'
const ALERTS_SEEN = 'pr-review.alerts-seen'

const readList = (key: string): string[] => {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}

const START_TABS: { id: StartTab; label: string }[] = [
  { id: 'progress', label: 'In progress' },
  { id: 'tickets', label: 'Tickets for you' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'investigations', label: 'Investigations' },
]

const readStartTab = (): StartTab => {
  const asked = new URLSearchParams(window.location.search).get('tab')
  return START_TABS.find((entry) => entry.id === asked)?.id ?? 'progress'
}

interface TicketRowProps {
  node: TicketNode
  depth: number
  busy: string | null
  working: Set<string>
  closed: string[]
  onToggle: (id: string) => void
  onStart: (ticket: OpenTicket) => unknown
}

const TicketRow = ({ node, depth, busy, working, closed, onToggle, onStart }: TicketRowProps) => {
  const { ticket } = node
  const parent = node.children.length > 0
  const open = !closed.includes(node.id)
  return (
    <>
      <div className={ticket ? 'wk-row' : 'wk-row wk-row-group'} style={{ paddingLeft: `${12 + depth * 22}px` }}>
        {depth > 0 && <span className="wk-tree-elbow" aria-hidden="true" />}
        {parent ? (
          <button className="wk-tree-caret" onClick={() => onToggle(node.id)} aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${node.id}`}>
            <span aria-hidden="true">{open ? '▾' : '▸'}</span>
          </button>
        ) : (
          <span className="wk-tree-caret-space" aria-hidden="true" />
        )}
        <a className="hub-code" href={node.url} target="_blank" rel="noreferrer">
          {node.id}
        </a>
        <span className="wk-row-title" title={node.title}>
          {node.title}
        </span>
        {ticket ? (
          <>
            <span className="muted">{ticket.state}</span>
            {working.has(ticket.id) || working.has(ticket.url) ? (
              <span className="muted">started</span>
            ) : (
              <ActionButton className="btn" disabled={busy !== null} onClick={() => onStart(ticket)}>
                {busy === ticket.id ? 'Starting…' : 'Start'}
              </ActionButton>
            )}
          </>
        ) : (
          <span className="muted">parent · {node.children.length} yours{open ? '' : ' · folded'}</span>
        )}
      </div>
      {open &&
        node.children.map((child) => (
          <TicketRow key={child.id} node={child} depth={depth + 1} busy={busy} working={working} closed={closed} onToggle={onToggle} onStart={onStart} />
        ))}
    </>
  )
}

const LinkList = ({ links, onRemove }: { links: { url: string; sentAt?: string | null }[]; onRemove?: (url: string) => unknown }) => (
  <div className="wk-links">
    {links.map((link) => (
      <div className="wk-link" key={link.url}>
        <span className={`wk-badge wk-badge-${linkKind(link.url)}`}>{LINK_LABEL[linkKind(link.url)]}</span>
        <a href={slackHref(link.url)} target={slackHref(link.url) === link.url ? '_blank' : undefined} rel="noreferrer" className="wk-link-url">
          {link.url}
        </a>
        {link.sentAt !== undefined && <span className="muted">{link.sentAt ? 'read' : 'not read yet'}</span>}
        {onRemove && (
          <ActionButton className="link-button" onClick={() => onRemove(link.url)}>
            Remove
          </ActionButton>
        )}
      </div>
    ))}
  </div>
)

const AddLink = ({ onAdd, onTyping }: { onAdd: (url: string) => void; onTyping?: (value: string) => void }) => {
  const [value, setTyped] = useState('')
  const setValue = (next: string) => {
    setTyped(next)
    onTyping?.(next)
  }
  const [bad, setBad] = useState(false)
  const add = () => {
    const urls = value.split(/\s+/).map(cleanLink).filter((url): url is string => url !== null)
    if (urls.length === 0) return setBad(true)
    urls.forEach(onAdd)
    setValue('')
    setBad(false)
  }
  return (
    <form
      className="wk-add-link"
      onSubmit={(event) => {
        event.preventDefault()
        add()
      }}
    >
      <input value={value} onChange={(event) => setValue(event.target.value)} placeholder="Paste a link: Linear, Slack, Sentry, design canvas, pull request…" aria-label="Add a link" spellCheck={false} />
      <button className="btn" type="submit" disabled={!value.trim()}>
        Add
      </button>
      {bad && <span className="hub-text-changed">That is not a web link.</span>}
    </form>
  )
}

const NEW_KIND_TEXT: Record<WorkKind, { lead: string; placeholder: string; start: string }> = {
  ticket: {
    lead: 'Paste the Linear ticket and anything around it: the design canvas, Slack threads. Then write what you already know.',
    placeholder: 'Your notes: what you already know, who decided what, what worries you, where you would start…',
    start: 'Start reading',
  },
  idea: {
    lead: 'Write the idea the way you would tell a teammate. Add links if you have any. Claude researches the code while you talk.',
    placeholder: 'The idea: what bothers you today, what you would change, what must stay…',
    start: 'Start thinking it through',
  },
  alert: {
    lead: 'Paste the Slack message of the alert (and Sentry if you have it). Add what you already know.',
    placeholder: 'What you know: who reported it, since when, what you suspect…',
    start: 'Investigate',
  },
  task: {
    lead: 'Work that already exists. Say what you want done and add the links. Claude finds or creates its Linear ticket first.',
    placeholder: 'What do you want done? For example: dev test it on demo, check in the production logs that users went through it, then bring the PR up to date for me to merge.',
    start: 'Start now',
  },
}

export const NewWorkPage = ({ kind: initialKind }: { kind: WorkKind }) => {
  const [kind, setKind] = useState<WorkKind>(initialKind)
  const [draft, setDraft] = useState(() => readNewWork(window.localStorage, initialKind))
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [typedLink, setTypedLink] = useState('')
  useEffect(() => saveNewWork(window.localStorage, kind, draft), [kind, draft])
  const switchKind = (next: WorkKind) => {
    setKind(next)
    setDraft(readNewWork(window.localStorage, next))
    window.history.replaceState(window.history.state, '', `?${keptOld()}new=${next}`)
  }
  const addFiles = (added: File[]) => setFiles((current) => [...current, ...added.map((file, index) => new File([file], namedFile(file, index), { type: file.type }))])
  const hasCanvas = draft.links.some((url) => linkKind(url) === 'canvas')
  const text = NEW_KIND_TEXT[kind]
  const canStart = draft.links.length > 0 || draft.notes.trim().length > 0 || typedLink.trim().length > 0
  const start = async (now: boolean) => {
    setStarting(true)
    setError(null)
    try {
      const created = await createWork({ kind, links: startLinks(draft.links, typedLink, draft.notes), notes: draft.notes })
      for (const file of files) await addWorkFile(created.id, { name: file.name, type: file.type, data: await fileToBase64(file) })
      if (!created.step && !created.running && !created.started) await runWorkStep(created.id, firstStep(kind, { canvas: created.links.some((link) => link.kind === 'canvas'), team: Boolean(created.teamMachineName), now }))
      saveNewWork(window.localStorage, kind, { links: [], notes: '' })
      openPage(`?work=${created.id}`)
    } catch (failure) {
      setError(errorText(failure))
      setStarting(false)
    }
  }
  const where =
    kind === 'alert'
      ? 'Runs on the team machine (anchor-mac), read only until you pick a next step.'
      : `Runs on the project’s machine, in its own git worktree.${kind === 'task' ? ' Asks you before anything that writes outside the machine.' : ''}${hasCanvas ? ' The design is read on the team machine.' : ''}`
  return (
    <Page title="New work" crumbs={[{ label: 'Start work', href: '?start=1' }, { label: 'New work' }]}>
      <div className="nw">
        <header className="nw-head">
          <h1>New {KIND_LABEL[kind].toLowerCase()}</h1>
          <div className="wk-switch nw-kinds" role="tablist" aria-label="Kind of work">
            {(['ticket', 'idea', 'alert', 'task'] as WorkKind[]).map((option) => (
              <button key={option} role="tab" aria-selected={kind === option} className={kind === option ? 'wk-switch-on' : ''} onClick={() => switchKind(option)}>
                {KIND_LABEL[option]}
              </button>
            ))}
          </div>
          <p className="nw-lead">{text.lead}</p>
        </header>
        {error && <div className="banner banner-error">{error}</div>}
        <section className="nw-card" aria-label="Your work">
          <textarea
            className="nw-text"
            autoFocus
            value={draft.notes}
            onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))}
            onPaste={(event) => {
              const pasted = pastedFiles(event)
              if (pasted.length > 0) {
                event.preventDefault()
                addFiles(pasted)
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && canStart && !starting) {
                event.preventDefault()
                void start(kind === 'task')
              }
            }}
            placeholder={text.placeholder}
            aria-label="What you want"
          />
          <div className="nw-row">
            <span className="nw-row-label">Links</span>
            <div className="nw-row-body">
              {draft.links.map((url) => (
                <span className="nw-chip" key={url} title={url}>
                  <span className={`wk-badge wk-badge-${linkKind(url)}`}>{LINK_LABEL[linkKind(url)]}</span>
                  <span className="nw-chip-text">{url.replace(/^https?:\/\//, '')}</span>
                  <button className="nw-chip-x" aria-label={`Remove ${url}`} onClick={() => setDraft((current) => ({ ...current, links: current.links.filter((link) => link !== url) }))}>
                    ×
                  </button>
                </span>
              ))}
              <AddLink onTyping={setTypedLink} onAdd={(url) => setDraft((current) => (current.links.includes(url) ? current : { ...current, links: [...current.links, url] }))} />
            </div>
          </div>
          <div className="nw-row">
            <span className="nw-row-label">Files</span>
            <div className="nw-row-body">
              {files.map((file) => (
                <span className="nw-chip" key={file.name}>
                  <span className="nw-chip-text">{file.name}</span>
                  <button className="nw-chip-x" aria-label={`Remove ${file.name}`} onClick={() => setFiles((current) => current.filter((candidate) => candidate !== file))}>
                    ×
                  </button>
                </span>
              ))}
              <label className="link-button nw-add-files">
                Add screenshots or files
                <input type="file" multiple hidden onChange={(event) => addFiles([...(event.target.files ?? [])])} />
              </label>
              <span className="muted nw-hint">or paste a screenshot into the text</span>
            </div>
          </div>
        </section>
        <footer className="nw-actions">
          <span className="muted nw-where">{where}</span>
          {kind === 'task' ? (
            <>
              <ActionButton className="btn" disabled={!canStart || starting} onClick={() => start(false)} title="Claude reads the links and answers with a plan; nothing runs until you approve it">
                Plan first
              </ActionButton>
              <ActionButton className="btn btn-primary" disabled={!canStart || starting} onClick={() => start(true)} title="Claude plans and starts right away. It still asks you before anything that writes outside the machine">
                {starting ? 'Starting…' : 'Start now'}
              </ActionButton>
            </>
          ) : (
            <ActionButton className="btn btn-primary" disabled={!canStart || starting} onClick={() => start(false)}>
              {starting ? 'Starting…' : text.start}
            </ActionButton>
          )}
        </footer>
        <p className="muted nw-keep">Your text and links stay in this browser until you start; files do not. ⌘↩ starts{kind === 'task' ? ' right away' : ''}.</p>
      </div>
    </Page>
  )
}

const useWork = (id: string) => {
  const [item, setItem] = useState<WorkView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const act = useCallback(async (work: () => Promise<WorkView>) => {
    try {
      setItem(await work())
      setError(null)
      return true
    } catch (failure) {
      setError(errorText(failure))
      return false
    }
  }, [])
  useEffect(() => {
    void act(() => fetchWork(id))
  }, [id, act])
  return { item, error, act, setError }
}

const StagesBar = ({ item, onOpen }: { item: WorkView; onOpen: (stage: string) => unknown }) => {
  const stages = STAGES[item.kind]
  const current = stages.findIndex((stage) => stage.id === item.stage)
  return (
    <ol className="wk-stages" aria-label="Stages">
      {stages.map((stage, index) => (
        <li key={stage.id} className={index < current ? 'wk-stage-done' : index === current ? 'wk-stage-on' : ''}>
          {canOpenStage(item, stage.id) && stage.id !== item.stage ? (
            <ActionButton className="wk-stage-open" onClick={() => onOpen(stage.id)} title={`Open ${stage.label}`}>
              <b>{stage.label}</b>
              <span>{stage.detail}</span>
            </ActionButton>
          ) : (
            <>
              <b>{stage.label}</b>
              <span>{stage.detail}</span>
            </>
          )}
        </li>
      ))}
    </ol>
  )
}

const FEATURE_VIEW = new Set(['review', 'ship', 'verify'])

const isFeatureView = (item: WorkView) => item.kind === 'ticket' && item.ticket !== null && FEATURE_VIEW.has(item.stage)

const EarlierMessages = ({ item }: { item: WorkView }) =>
  item.messages.length === 0 ? null : (
    <details className="insp-earlier">
      <summary className="muted">
        Earlier: {item.messages.length} messages from the spec and the build
      </summary>
      <div className="insp-thread">
        {item.messages.map((message, index) => (
          <div key={index} className={`insp-msg insp-msg-${message.role}${message.failed ? ' insp-msg-failed' : ''}`}>
            <div className="insp-msg-who">
              {message.role === 'me' ? 'You' : 'Claude'} · {timeAgo(message.at)}
            </div>
            {message.role === 'claude' ? <ClaudeAnswer text={message.text} /> : <div className="wk-pre">{message.text}</div>}
          </div>
        ))}
      </div>
    </details>
  )

const ContextPanel = ({ item, act }: { item: WorkView; act: (work: () => Promise<WorkView>) => Promise<boolean> }) => {
  const [notes, setNotes] = useState(item.notes)
  const [saved, setSaved] = useState(true)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => {
    setNotes(item.notes)
    setSaved(true)
  }, [item.id])
  const onNotes = (text: string) => {
    setNotes(text)
    setSaved(false)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void act(() => updateWork(item.id, { notes: text })).then((ok) => setSaved(ok)), 800)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const upload = async (files: File[]) => {
    for (const [index, file] of files.entries()) await act(async () => addWorkFile(item.id, { name: namedFile(file, index), type: file.type, data: await fileToBase64(file) }))
  }
  return (
    <section className="wk-panel wk-context" aria-label="Your context">
      <div className="wk-panel-head">
        <h2>Your context</h2>
        <span className="file-spacer" />
        <span className="muted">{saved ? 'saved' : 'saving…'}</span>
      </div>
      <textarea
        className="wk-editor wk-editor-small"
        value={notes}
        onChange={(event) => onNotes(event.target.value)}
        onPaste={(event) => {
          const pasted = pastedFiles(event)
          if (pasted.length > 0) {
            event.preventDefault()
            void upload(pasted)
          }
        }}
        placeholder="Add anything Claude should know. It reads what is new with your next message or step."
        aria-label="Your notes"
      />
      <LinkList links={item.links} onRemove={(url) => act(() => updateWork(item.id, { removeLink: url }))} />
      <AddLink onAdd={(url) => void act(() => updateWork(item.id, { addLink: url }))} />
      {(item.kind === 'idea' || item.kind === 'task') && item.teamMachineName && item.design.length === 0 && item.links.some((link) => link.kind === 'canvas') && (
        <ActionButton
          className="btn btn-sm"
          disabled={item.running}
          title="This machine's Claude cannot open claude.ai links. Claude on the team machine reads it, saves a copy here, and then Claude goes on with it."
          onClick={() => act(() => runWorkStep(item.id, { step: 'design', then: { step: 'ask', text: `I had the claude.ai link read for you on ${item.teamMachineName}; its copy is saved on this machine in ~/.pr-review/work/${item.id}/design. Read it and go on with what I asked.` } }))}
        >
          Read the claude.ai link on {item.teamMachineName}
        </ActionButton>
      )}
      <div className="wk-files">
        <label className="btn btn-sm">
          Add files
          <input type="file" multiple hidden onChange={(event) => void upload([...(event.target.files ?? [])])} />
        </label>
        {item.files.map((file) => (
          <a key={file.name} className="wk-file" href={workRawUrl(item.id, file.name, 'files')} target="_blank" rel="noreferrer">
            {file.name}
            <span className="muted">{file.sentAt ? '' : ' · not sent yet'}</span>
          </a>
        ))}
      </div>
    </section>
  )
}

const RunStatus = ({ run, label }: { run: ReturnType<typeof useRunStream>; label: string }) => {
  const running = run?.status === 'running'
  const elapsed = useElapsed(running ? (run?.startedAt ?? null) : null)
  if (!running) return null
  const tool = run.events.filter((event) => event.t === 'tool').slice(-1)[0]?.text
  const text = run.events.filter((event) => event.t === 'text').slice(-1)[0]?.text
  return (
    <div className="wk-running">
      <span className="spinner" /> {label} · {formatDuration(elapsed)}
      {tool ? <span className="muted"> · {plainTool(tool)}</span> : null}
      {text && <div className="wk-running-text">{plainAnswer(text).slice(0, 600)}</div>}
    </div>
  )
}

const INSPECTOR_OPEN = 'pr-review.work-inspector'
const INSPECTOR_TAB = 'pr-review.work-inspector-tab'

const useInspector = () => {
  const [open, setOpen] = useState(() => window.localStorage.getItem(INSPECTOR_OPEN) !== 'false')
  const toggle = () => {
    window.localStorage.setItem(INSPECTOR_OPEN, String(!open))
    setOpen(!open)
  }
  return { open, toggle }
}

const useLeadMessages = (item: WorkView, runState: string): OrchestratorMessage[] => {
  const [messages, setMessages] = useState<OrchestratorMessage[]>([])
  const ticket = item.kind === 'ticket' && item.slices.length > 0 ? item.ticket : null
  useEffect(() => {
    if (!ticket) return
    let live = true
    fetchOrchestrator(ticket).then(
      (view) => live && setMessages(view.lead?.id === item.id ? view.messages : []),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [ticket, item.id, runState])
  return messages
}

const ChatPane = ({ item, act, onStop, run, label }: { item: WorkView; act: (work: () => Promise<WorkView>) => Promise<boolean>; onStop: () => unknown; run: ReturnType<typeof useRunStream>; label: string }) => {
  const leadMessages = useLeadMessages(item, `${run?.id}:${run?.status}`)
  const thread = sharedThread(item.messages, leadMessages)
  const [draft, setDraft] = useState(() => readText(window.localStorage, WORK_DRAFTS, item.id))
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => saveText(window.localStorage, WORK_DRAFTS, item.id, draft), [item.id, draft])
  const running = run?.status === 'running'
  const elapsed = useElapsed(running ? (run?.startedAt ?? null) : null)
  const liveText = running ? (run.events.filter((event) => event.t === 'text').slice(-1)[0]?.text ?? '') : ''
  const liveTool = running ? run.events.filter((event) => event.t === 'tool').slice(-1)[0]?.text : undefined
  useEffect(() => void end.current?.scrollIntoView({ block: 'end' }), [thread.length, liveText.length])
  const btw = useBtw({ kind: 'work', id: item.id })
  const sending = useAction()
  const send = (how?: 'now' | 'queue' | 'side') => sending.run(() => sendNow(how))
  const sendNow = async (how: 'now' | 'queue' | 'side' = item.running ? 'queue' : 'now') => {
    const text = draft.trim()
    if (!text) return
    const question = how === 'side' ? text : btwQuestion(text)
    if (question !== null) {
      if (question && (await btw.ask(question))) setDraft('')
      return
    }
    if (await act(() => runWorkStep(item.id, { step: 'ask', text, queue: how === 'queue' }))) setDraft('')
  }
  const queued = item.queued ?? []
  const who = item.kind === 'alert' ? 'this alert' : item.kind === 'idea' ? 'this idea' : item.kind === 'task' ? 'this task' : (item.ticket ?? 'this ticket')
  return (
    <div className="insp-chat claude-chat">
      <div className="insp-thread">
        {thread.length === 0 && !running && <p className="muted insp-empty">Ask Claude about {who}, or tell it what you know. It is the same Claude that runs every step, on {item.machineName}.</p>}
        {thread.map((message, index) => (
          <div key={index} className={`insp-msg insp-msg-${message.role}${message.failed ? ' insp-msg-failed' : ''}`}>
            <div className="insp-msg-who">
              {message.side ? (message.role === 'me' ? 'You · side question' : 'Side answer · a copy of Claude') : message.role === 'me' ? 'You' : 'Claude'}
              {message.fromProject && (
                <>
                  {' · '}
                  <a href={`?project=${item.ticket}`}>project page</a>
                </>
              )}{' '}
              · {timeAgo(message.at)}
            </div>
            {message.role === 'claude' ? <ClaudeAnswer text={message.text} /> : <div className="wk-pre">{message.text}</div>}
            {message.waiting > 0 && (
              <a className="muted" href={`?project=${item.ticket}`}>
                {message.waiting} button{message.waiting === 1 ? '' : 's'} waiting for you on the project page
              </a>
            )}
          </div>
        ))}
        {queued.map((message) => (
          <div key={message.at} className="insp-msg insp-msg-me insp-msg-queued">
            <div className="insp-msg-who">
              You · waits until Claude is free{message.to === 'lead' ? ' · from the lead chat' : ''}
              <ActionButton className="link-button queued-remove" title="Take this message back: Claude never gets it" onClick={() => act(() => unqueueWork(item.id, message.at))}>
                Delete
              </ActionButton>
            </div>
            <div className="wk-pre">{message.text}</div>
          </div>
        ))}
        {running && (
          <div className="insp-msg insp-msg-claude insp-msg-live">
            <div className="insp-msg-who">
              <span className="agent-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              {label} · {formatDuration(elapsed)}
            </div>
            {liveText ? <ClaudeText text={plainAnswer(liveText).slice(-1200)} /> : <span className="muted">{liveTool ? plainTool(liveTool) : 'Starting…'}</span>}
          </div>
        )}
        <div ref={end} />
      </div>
      <BtwPanel btw={btw} />
      <BtwHint draft={draft} />
      <form
        className="insp-compose"
        onSubmit={(event) => {
          event.preventDefault()
          void send()
        }}
      >
        <textarea
          className={isBtw(draft) ? 'btw-mode' : undefined}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void send()
          }}
          rows={3}
          placeholder={`Ask, or add what you know. ${BTW_HINT}`}
          aria-label={`Message Claude about ${who}`}
        />
        <div className="insp-compose-bar">
          <span className="muted">⌘↩ to send</span>
          <span className="file-spacer" />
          {isBtw(draft) ? (
            <>
              {item.running && (
                <ActionButton type="button" className="btn" onClick={onStop}>
                  Stop
                </ActionButton>
              )}
              <BusyButton type="submit" busy={sending.busy} className="btn btn-primary" disabled={!btwQuestion(draft) || btw.running || !item.started}>
                {btw.running ? 'A /btw is answering…' : 'Ask /btw'}
              </BusyButton>
            </>
          ) : item.running ? (
            <>
              <ActionButton type="button" className="btn" onClick={onStop}>
                Stop
              </ActionButton>
              <ActionButton
                type="button"
                className="btn"
                disabled={!draft.trim() || btw.running || !item.started}
                onClick={() => send('side')}
                title="A copy of this Claude session answers now, from what it knows and read-only checks. It changes nothing, and the main session never sees it."
              >
                Ask on the side
              </ActionButton>
              <ActionButton type="button" className="btn btn-primary" disabled={!draft.trim()} onClick={() => send(isBtw(draft) ? 'now' : 'queue')} title="Claude gets it as soon as the current run ends">
                Send when free
              </ActionButton>
            </>
          ) : (
            <BusyButton type="submit" busy={sending.busy} className="btn btn-primary" disabled={!draft.trim()}>
              Send
            </BusyButton>
          )}
        </div>
      </form>
    </div>
  )
}

const Inspector = ({ item, act, onStop, onClose, run, label }: { item: WorkView; act: (work: () => Promise<WorkView>) => Promise<boolean>; onStop: () => unknown; onClose: () => void; run: ReturnType<typeof useRunStream>; label: string }) => {
  const withContext = item.kind !== 'alert' && item.alert === null
  const [chosen, setTab] = useState<'chat' | 'context'>(() => (window.localStorage.getItem(INSPECTOR_TAB) === 'context' ? 'context' : 'chat'))
  const tab = withContext ? chosen : 'chat'
  const choose = (next: 'chat' | 'context') => {
    window.localStorage.setItem(INSPECTOR_TAB, next)
    setTab(next)
  }
  return (
    <aside className="insp" aria-label="Inspector">
      <PaneResizer pane="inspector" />
      <div className="insp-head">
        {!withContext && <h2 className="insp-title">Claude{item.messages.length > 0 ? ` · ${item.messages.length}` : ''}</h2>}
        <div className="wk-switch insp-switch" role="tablist" aria-label="Inspector" hidden={!withContext}>
          <button role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'wk-switch-on' : ''} onClick={() => choose('chat')}>
            Claude{item.messages.length > 0 ? ` · ${item.messages.length}` : ''}
          </button>
          <button role="tab" aria-selected={tab === 'context'} className={tab === 'context' ? 'wk-switch-on' : ''} onClick={() => choose('context')}>
            Your context
          </button>
        </div>
        <button className="icon-button" onClick={onClose} aria-label="Hide the inspector" title="Hide the inspector">
          <SidebarCollapseIcon size={16} />
        </button>
      </div>
      {tab === 'chat' && isFeatureView(item) ? (
        <div className="insp-chat insp-lead">
          <EarlierMessages item={item} />
          <OrchestratorPanel ticket={item.ticket ?? ''} embedded />
        </div>
      ) : tab === 'chat' ? (
        <ChatPane item={item} act={act} onStop={onStop} run={run} label={label} />
      ) : (
        <div className="insp-context">
          <ContextPanel item={item} act={act} />
          {(item.archived || (item.kind !== 'alert' && item.alert === null)) && (
            <ActionButton className="link-button insp-close-item" onClick={() => act(() => updateWork(item.id, { archived: !item.archived }))}>
              {item.archived ? 'Bring this work item back' : 'Close this work item'}
            </ActionButton>
          )}
        </div>
      )}
    </aside>
  )
}

const EVIDENCE_LABEL: Record<EvidenceSource, string> = { db: 'database', logs: 'logs', code: 'code', sentry: 'Sentry', slack: 'Slack', linear: 'Linear', bot: 'unchecked report', other: 'other' }

const BoardFrame = ({ id, board, onOpen }: { id: string; board: DesignBoard; onOpen: () => void }) => (
  <button className="wk-board" onClick={onOpen} title={`Open ${board.title || board.name}`}>
    {board.file ? <iframe src={workRawUrl(id, board.file, 'design')} title={board.name} sandbox="" loading="lazy" tabIndex={-1} /> : <div className="wk-board-empty">{board.name}</div>}
    <span>{board.title || board.name}</span>
  </button>
)

const BoardDialog = ({ id, board, onClose }: { id: string; board: DesignBoard; onClose: () => void }) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="wk-board-dialog" role="dialog" aria-label={board.title || board.name} onClick={(event) => event.stopPropagation()}>
        <div className="wk-panel-head">
          <b>{board.title || board.name}</b>
          <span className="muted"> {board.summary}</span>
          <span className="file-spacer" />
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        {board.file ? <iframe src={workRawUrl(id, board.file, 'design')} title={board.name} sandbox="" /> : <div className="muted">This board was described but not saved.</div>}
      </div>
    </div>
  )
}

const CheckPill = ({ item, step }: { item: WorkView; step: (body: { step: StepName } & Record<string, unknown>) => unknown }) => {
  if (!item.links.some((link) => link.kind === 'canvas')) return null
  const check = item.check
  return (
    <div className={`wk-check wk-check-${check?.status ?? 'none'}`}>
      <b>{!check ? 'Spec and design not compared yet' : check.status === 'agree' ? 'Spec and design agree' : check.status === 'differs' ? `Spec and design differ in ${check.differences.length} place${check.differences.length === 1 ? '' : 's'}` : 'The last comparison failed'}</b>
      <span className="muted">
        {check ? ` Checked ${timeAgo(check.at)} on ${item.teamMachineName ?? 'the team machine'}. ` : ' '}Runs every morning at 08:00 once there is a spec. Writes nothing.
      </span>
      <ActionButton className="btn btn-sm" disabled={item.teamRunning || !item.specDir} title={item.specDir ? undefined : 'Needs a spec first'} onClick={() => step({ step: 'check' })}>
        {item.teamRunning ? 'Checking…' : 'Check now'}
      </ActionButton>
      {check?.status === 'differs' && (
        <ul>
          {check.differences.map((difference, index) => (
            <li key={index}>
              <b>{difference.where}:</b> spec says {difference.spec}; design shows {difference.design}. <span className="muted">{difference.suggestion}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const UnderstandView = ({ item, step }: { item: WorkView; step: (body: { step: StepName } & Record<string, unknown>) => unknown }) => {
  const [open, setOpen] = useState<DesignBoard | null>(null)
  const understand = item.understand
  const boardOf = (name: string | null) => item.design.find((board) => board.name === name) ?? null
  return (
    <>
      <CheckPill item={item} step={step} />
      {!understand && !item.running && !item.teamRunning && (
        <div className="wk-panel">
          <p className="muted">Claude has not read this yet.</p>
          <ActionButton className="btn btn-primary" onClick={() => step(item.links.some((link) => link.kind === 'canvas') && item.teamMachineName ? { step: 'design', thenUnderstand: true } : { step: 'understand' })}>
            Start reading
          </ActionButton>
        </div>
      )}
      {understand && (
        <>
          <div className="banner banner-info">
            <b>In one sentence:</b> {understand.summary}
          </div>
          <section className="wk-flow" aria-label="The flow">
            {understand.parts.map((part, index) => {
              const board = boardOf(part.board)
              return (
                <div className="wk-part" key={index}>
                  <div className="wk-part-text">
                    <h3>
                      {index + 1}. {part.title}
                    </h3>
                    <ClaudeText text={part.text} />
                  </div>
                  {board && <BoardFrame id={item.id} board={board} onOpen={() => setOpen(board)} />}
                </div>
              )
            })}
          </section>
          {understand.edgeCases.length > 0 && (
            <section className="wk-panel">
              <h2>Edge cases</h2>
              <ul className="wk-edges">
                {understand.edgeCases.map((edge, index) => (
                  <li key={index}>
                    <b>When</b> {edge.when} <b>then</b> {edge.then} <span className="muted">· {edge.source}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {understand.unclear.length > 0 && (
            <section className="wk-panel">
              <h2>Still unclear</h2>
              <ul>
                {understand.unclear.map((point, index) => (
                  <li key={index}>{point}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {item.design.length > 0 && (
        <section className="wk-panel">
          <h2>
            Design boards <span className="muted">read {item.designReadAt ? timeAgo(item.designReadAt) : ''} on the team machine</span>
          </h2>
          <div className="wk-film">
            {item.design.map((board) => (
              <BoardFrame key={board.name} id={item.id} board={board} onOpen={() => setOpen(board)} />
            ))}
          </div>
        </section>
      )}
      {understand && item.stage === 'understand' && (
        <div className="wk-actions">
          <ActionButton className="btn" disabled={item.running} onClick={() => step({ step: 'understand' })}>
            Read again
          </ActionButton>
          <ActionButton className="btn btn-primary" disabled={item.running} onClick={() => step({ step: 'specify' })}>
            Write the spec and find the questions
          </ActionButton>
        </div>
      )}
      {open && <BoardDialog id={item.id} board={open} onClose={() => setOpen(null)} />}
    </>
  )
}

const decide = (item: WorkView, act: (work: () => Promise<WorkView>) => Promise<boolean>, scope: DecisionScope) => ({
  onAnswer: (id: string, reply: DecisionReply) => act(() => updateWork(item.id, { scope, answer: { id, ...reply } })),
  onAcceptAll: () => act(() => updateWork(item.id, { scope, acceptRecommended: true })),
})

const ClarifyView = ({ item, act, step }: { item: WorkView; act: (work: () => Promise<WorkView>) => Promise<boolean>; step: (body: { step: StepName } & Record<string, unknown>) => unknown }) => {
  const set = decisionsOf(item, 'clarify')
  const unsent = unsentDecisions(set)
  const open = openDecisions(set)
  return (
    <>
      <div className="wk-panel-head">
        <h2>Questions</h2>
        <span className="file-spacer" />
        <SpecButton item={item} />
        <ActionButton
          className="btn"
          disabled={item.running}
          onClick={() => step({ step: 'clarify' })}
          title="Claude runs clarify again with what changed since: your decisions in the chat, your answers and the spec. It drops settled questions, rewrites changed ones and adds new ones. An answer stays while its question reads the same."
        >
          Find the questions again
        </ActionButton>
      </div>
      {item.questions.length === 0 && <div className="muted">No questions.</div>}
      {item.questions.length > 0 && (
        <NeedsYou title="Questions about the spec" note="Each card changes what gets built. Your answers go into the spec's Clarifications section.">
          <DecisionCards
            set={set}
            draftKey={item.id}
            sentLabel="in the spec"
            running={item.running}
            {...decide(item, act, 'clarify')}
            action={{ label: 'Write my answers into the spec', run: () => step({ step: 'answer' }), disabled: unsent === 0 }}
            extras={(question) => (
              <>
                <button
                  className="link-button"
                  title="Copies the question for a Linear comment; nothing is posted"
                  onClick={() => void copyText(`${question.question}\n\n${question.options.map((option) => `${option.key}. ${option.label}`).join('\n')}`)}
                >
                  Copy to ask in Linear
                </button>
                <QuestionBoard item={item} board={question.board} />
              </>
            )}
          />
        </NeedsYou>
      )}
      {open.length === 0 && unsent === 0 && (
        <div className="wk-actions">
          <ActionButton className="btn btn-primary" disabled={item.running} onClick={() => step({ step: 'plan' })}>
            Write the plan
          </ActionButton>
        </div>
      )}
    </>
  )
}

const QuestionBoard = ({ item, board: name }: { item: WorkView; board: string | null }) => {
  const board = item.design.find((candidate) => candidate.name === name) ?? null
  return board ? <BoardFrame id={item.id} board={board} onOpen={() => window.open(workRawUrl(item.id, board.file ?? '', 'design'), '_blank')} /> : null
}

const SpecButton = ({ item }: { item: WorkView }) => {
  const [spec, setSpec] = useState<{ spec: string; tasks: string; split: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'spec' | 'tasks' | 'split'>('spec')
  if (!item.specDir) return null
  return (
    <>
      <ActionButton className="btn" onClick={() => fetchWorkSpec(item.id).then(setSpec, (failure) => setError(errorText(failure)))}>
        Read the spec
      </ActionButton>
      {error && <span className="hub-text-changed">{error}</span>}
      {spec && (
        <div className="dialog-backdrop" onClick={() => setSpec(null)}>
          <div className="wk-board-dialog" role="dialog" aria-label="Spec" onClick={(event) => event.stopPropagation()}>
            <div className="wk-panel-head">
              <b>{item.specDir}</b>
              {(['spec', 'tasks', 'split'] as const).map((name) => (
                <button key={name} className={`btn btn-sm${tab === name ? ' btn-primary' : ''}`} onClick={() => setTab(name)} disabled={!spec[name]}>
                  {name === 'split' ? 'work-split.md' : `${name}.md`}
                </button>
              ))}
              <span className="file-spacer" />
              <button className="btn" onClick={() => setSpec(null)}>
                Close
              </button>
            </div>
            <div className="wk-spec">
              <MarkdownDoc text={spec[tab] || 'Not written yet.'} />
            </div>
          </div>
        </div>
      )}
    </>
  )
}

const taskChoices = (report: TaskReport, step: (body: { step: StepName } & Record<string, unknown>) => unknown): ChoiceOption[] => {
  const asked = report.waitingFor || 'the next step'
  const other: ChoiceOption = { key: 'other', title: 'Something else', text: 'Tell Claude what to do instead. Nothing is written until you say yes.', suggested: false, disabled: false, start: 'Send to Claude', needsText: true, placeholder: 'What should Claude do instead?', run: (text) => step({ step: 'ask', text }) }
  const options = report.options ?? []
  if (options.length === 0)
    return [{ key: 'go', title: 'Yes, go ahead', text: 'Claude does this step, then goes on with the plan.', suggested: true, disabled: false, start: 'Go ahead', placeholder: 'Anything to add? Optional.', run: (context) => step({ step: 'task-run', approve: asked, context }) }, other]
  return [
    ...options.map((option): ChoiceOption => ({
      key: option.key,
      title: option.label,
      text: option.detail,
      suggested: report.recommended === option.key,
      disabled: false,
      start: 'Go with this',
      placeholder: 'Anything to add? Optional.',
      run: (context) => step({ step: 'task-run', approve: `${asked} Matan chose: ${option.label}`, context }),
    })),
    other,
  ]
}

const WorkTitle = ({ title, onRename }: { title: string; onRename: (title: string) => void }) => {
  const [draft, setDraft] = useState<string | null>(null)
  const save = () => {
    const next = draft?.trim() ?? ''
    if (next && next !== title) onRename(next)
    setDraft(null)
  }
  if (draft !== null)
    return (
      <input
        className="wk-title-input"
        value={draft}
        autoFocus
        maxLength={200}
        aria-label="Name of this work"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save()
          if (event.key === 'Escape') setDraft(null)
        }}
      />
    )
  return (
    <h1 className="wk-title">
      <button className="wk-title-edit" onClick={() => setDraft(title)} title="Rename">
        {title}
        <span className="wk-title-pencil" aria-hidden="true">✎</span>
      </button>
    </h1>
  )
}

const PlanView = ({ item, act, step }: { item: WorkView; act: (work: () => Promise<WorkView>) => Promise<boolean>; step: (body: { step: StepName } & Record<string, unknown>) => unknown }) => {
  const failing = item.audits.filter((audit) => audit.status !== 'pass')
  const set = decisionsOf(item, 'plan')
  const open = openDecisions(set)
  return (
    <>
      <div className="wk-panel-head">
        <h2>Plan</h2>
        <span className="file-spacer" />
        <SpecButton item={item} />
      </div>
      {item.audits.length > 0 && (
        <ul className="wk-audits">
          {item.audits.map((audit, index) => (
            <li key={index} className={audit.status === 'pass' ? 'wk-audit-pass' : 'wk-audit-open'}>
              <span className="wk-audit-mark" aria-hidden="true">
                {audit.status === 'pass' ? '✓' : '!'}
              </span>
              <b>{audit.name}</b>
              <span className="muted">{audit.note}</span>
            </li>
          ))}
        </ul>
      )}
      {failing.length > 0 && set.questions.length > 0 && (
        <NeedsYou title="Decide the open points of the audit" note="Claude wrote each point as a decision with its recommendation. Your picks go into plan.md, then the audits run again in the same session.">
          <DecisionCards
            set={set}
            draftKey={`${item.id}:plan`}
            running={item.running}
            {...decide(item, act, 'plan')}
            action={{ label: 'Write the plan again with these', run: () => step({ step: 'plan' }), disabled: open.length > 0, title: open.length > 0 ? 'Answer every card first, or accept the recommendations' : undefined }}
          />
        </NeedsYou>
      )}
      {failing.length > 0 && set.questions.length === 0 && (
        <NeedsYou title="An audit needs you" note="This plan was written before Claude listed audit points as decisions. Run it again to get one card per point, each with Claude's recommendation.">
          <div className="wk-actions">
            <ActionButton className="btn btn-primary" disabled={item.running} onClick={() => step({ step: 'plan' })}>
              Get the decisions with recommendations
            </ActionButton>
          </div>
        </NeedsYou>
      )}
      {failing.length === 0 && (
        <div className="wk-actions">
          <ActionButton className="btn" disabled={item.running} onClick={() => step({ step: 'plan' })}>
            {item.audits.length > 0 ? 'Write the plan again' : 'Write the plan'}
          </ActionButton>
          {item.audits.length > 0 && (
            <ActionButton className="btn btn-primary" disabled={item.running} onClick={() => step({ step: 'split' })}>
              Write the tasks and split them
            </ActionButton>
          )}
        </div>
      )}
    </>
  )
}

const SliceCard = ({ slice, state }: { slice: Slice; state: string }) => (
  <div className={`wk-slice wk-slice-${state}`}>
    <div>
      <span className="hub-code">{slice.id}</span> <b>{slice.title}</b>
    </div>
    <div className="muted">{slice.summary}</div>
    <div className="muted">
      {slice.tasks} task{slice.tasks === 1 ? '' : 's'}
      {slice.dependsOn.length > 0 ? ` · after ${slice.dependsOn.join(', ')}` : ''} · {state}
    </div>
  </div>
)

const SplitView = ({ item, act, step, run, onReview }: { item: WorkView; act: (work: () => Promise<WorkView>) => Promise<boolean>; step: (body: { step: StepName } & Record<string, unknown>) => unknown; run: ClaudeRun | null; onReview?: () => unknown }) => {
  const [launching, setLaunching] = useState(false)
  const [mode, setMode] = useState<LaunchMode>(item.launch?.mode ?? 'herdr')
  const [parallel, setParallel] = useState<AtOnce>(item.launch?.parallel ?? 'fit')
  const [spread, setSpread] = useState(item.launch?.spread ?? false)
  const [agents, setAgents] = useState<{ name: string; state: string; machine: string }[] | null>(null)
  const started = item.launch?.started ?? []
  const blocked = buildBlock(item) ?? planBlock(item)
  const ready = readySlices(item.slices, started)
  const stack = stackOrder(item.slices, started)
  const order = (item.launch?.mode ?? mode) === 'stacked' ? stackOrder(item.slices, []) : item.slices
  const { rows, building } = useBuildRows(item, order, run)
  const showBuild = building || item.launch !== null || Object.keys(item.buildMarks ?? {}).length > 0
  useEffect(() => {
    if (!launching) return
    if (item.running) {
      setLaunching(false)
      return
    }
    const timer = window.setTimeout(() => setLaunching(false), 20_000)
    return () => window.clearTimeout(timer)
  }, [launching, item.running])
  useEffect(() => {
    if (!item.launch || (item.launch.mode !== 'herdr' && !item.launch.spread)) return
    const load = () => fetchWorkAgents(item.id).then((view) => setAgents(view.agents), () => undefined)
    return watchTopics(['herdr'], load, { downMs: 30_000 })
  }, [item.id, item.launch])
  const stateOf = (slice: Slice) => {
    const row = showBuild ? rows.find((candidate) => candidate.slice.id === slice.id) : undefined
    if (row && row.state !== 'waiting') return row.state === 'review' ? 'ready for review' : row.state === 'pr' ? `PR #${row.pr?.number}` : row.state
    const agent = agents?.find((candidate) => candidate.name.endsWith(`-${slice.id.toLowerCase()}`))
    if (agent) return `${agent.state} on ${agent.machine}`
    if (started.includes(slice.id)) return 'started'
    return ready.some((candidate) => candidate.id === slice.id) ? 'ready' : 'waiting'
  }
  const lanes = [...new Set(item.slices.map((slice) => slice.lane))]
  return (
    <>
      <div className="wk-panel-head">
        <h2>Slices</h2>
        <span className="muted">{item.slices.length} slices · {started.length} started</span>
        <span className="file-spacer" />
        <SpecButton item={item} />
      </div>
      {!showBuild && (
      <div className="wk-lanes">
        {lanes.map((lane) => (
          <div className="wk-lane" key={lane}>
            <h3>{lane}</h3>
            {item.slices
              .filter((slice) => slice.lane === lane)
              .map((slice) => (
                <SliceCard key={slice.id} slice={slice} state={stateOf(slice)} />
              ))}
          </div>
        ))}
      </div>
      )}
      <AuditGate item={item} act={act} step={step} />
      {showBuild && <BuildPanel item={item} rows={rows} building={building} run={run} step={step} onReview={onReview} />}
      {!building && (!item.launch || item.launch.mode === 'herdr') && (
      <section className="wk-panel wk-launch">
        <h2>Start agents</h2>
        <div className="wk-radio">
          <label>
            <input type="radio" checked={mode === 'herdr'} onChange={() => setMode('herdr')} /> herdr sessions on the machines Claude picks by load: real agents you can open and talk to
          </label>
          <label>
            <input type="radio" checked={mode === 'subagents'} onChange={() => setMode('subagents')} /> subagents inside this Claude
          </label>
          <label>
            <input type="radio" checked={mode === 'stacked'} onChange={() => setMode('stacked')} /> the whole feature as stacked PRs: one after another, each PR on top of the one before
          </label>
        </div>
        {mode === 'stacked' && (
          <div className="wk-radio">
            <label>
              <input type="radio" checked={!spread} onChange={() => setSpread(false)} /> all here, one slice after another
            </label>
            <label>
              <input type="radio" checked={spread} onChange={() => setSpread(true)} /> spread over the machines where it is faster: Claude hands slices that can be built at the same time to herdr sessions on the freest machines
            </label>
          </div>
        )}
        {(mode !== 'stacked' || spread) && (
          <div className="wk-radio">
            Slices at once
            {AT_ONCE_CHOICES.map((count) => (
              <label key={count}>
                <input type="radio" checked={parallel === count} onChange={() => setParallel(count)} /> {count === 'fit' ? 'as many as the machines have room for' : count}
              </label>
            ))}
          </div>
        )}
        <p className="muted">
          {mode === 'stacked'
            ? `Order: ${stack.map((slice) => slice.id).join(' → ')}. Each slice ends as a draft PR based on the one before.${spread ? ' Claude leads and restacks; when a session opens its draft PR, the app starts Claude again.' : ''} Nothing is merged or marked ready.`
            : 'Each slice ends as a draft PR. Nothing is merged or marked ready.'}
        </p>
        <ActionButton
          className="btn btn-primary"
          disabled={blocked !== null || launching || item.running || (mode === 'stacked' ? stack.length === 0 : ready.length === 0)}
          onClick={() => {
            setLaunching(true)
            return step({ step: 'launch', mode, parallel, spread: mode === 'stacked' && spread })
          }}
        >
          {launching
            ? 'Starting…'
            : mode === 'stacked'
            ? stack.length === 0
              ? 'Every slice is started'
              : `Build ${stack.length} slice${stack.length === 1 ? '' : 's'} as a stack`
            : ready.length === 0
              ? 'No slice is ready'
              : `Start ${ready.slice(0, parallel === 'fit' ? ready.length : parallel).map((slice) => slice.id).join(' and ')}`}
        </ActionButton>
        {blocked && <BuildBlocked reason={blocked} />}
      </section>
      )}
    </>
  )
}

const IdeaView = ({ item, act, step }: { item: WorkView; act: (work: () => Promise<WorkView>) => Promise<boolean>; step: (body: { step: StepName } & Record<string, unknown>) => unknown }) => {
  const [full, setFull] = useState(false)
  const doc = item.ideaDoc ?? (item.idea ? legacyIdeaDoc(item.idea) : null)
  const set = decisionsOf(item, 'idea')
  return (
    <>
      <section className="wk-panel wk-idea">
        <div className="wk-panel-head">
          <h2>The idea</h2>
          <span className="file-spacer" />
          <span className="muted">Claude keeps this document up to date while you talk.</span>
          {doc && (
            <button className="icon-button" onClick={() => setFull(true)} title="Full screen: only the idea" aria-label="Show the idea in full screen">
              <ScreenFullIcon size={16} />
            </button>
          )}
        </div>
        {!doc && <p className="muted">Not written yet. Talk it through in the chat on the right.</p>}
        {doc && (
          <div className="md-doc">
            <MarkdownDoc text={doc} />
          </div>
        )}
      </section>
      {full && doc && (
        <ClaudeFull text={doc} title={item.title} onClose={() => setFull(false)}>
          <div className="md-doc">
            <MarkdownDoc text={doc} />
          </div>
        </ClaudeFull>
      )}
      {set.questions.length > 0 && (
        <NeedsYou title="Still open" note="Your picks go into the idea document under Decided. Claude then lists what is still open.">
          <DecisionCards
            set={set}
            draftKey={`${item.id}:idea`}
            running={item.running}
            {...decide(item, act, 'idea')}
            action={{ label: 'Update the idea with these', run: () => step({ step: 'idea-decide' }), disabled: unsentDecisions(set) === 0 }}
          />
        </NeedsYou>
      )}
      <TicketDraftPanel item={item} act={act} step={step} />
    </>
  )
}

const legacyIdeaDoc = (idea: NonNullable<WorkView['idea']>): string =>
  [
    `## ${idea.title}`,
    idea.problem,
    ...([['Keep', idea.keep], ['Change', idea.change], ['Still open', idea.open]] as const).filter(([, entries]) => entries.length > 0).map(([title, entries]) => `### ${title}\n${entries.map((entry) => `- ${entry}`).join('\n')}`),
  ].join('\n\n')

const AlertView = ({ item, act, step, onClose }: { item: WorkView; act: (work: () => Promise<WorkView>) => Promise<boolean>; step: (body: { step: StepName } & Record<string, unknown>) => unknown; onClose: () => void }) => {
  const alert = item.alert
  const [reply, setReply] = useState(alert?.reply ?? '')
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => setReply(alert?.reply ?? ''), [alert?.reply])
  const [showSteps, setShowSteps] = useState(false)
  const asIdea = async (context: string) => {
    setBusy(true)
    try {
      const created = await createWork({ kind: 'idea', links: item.links.map((link) => link.url), notes: `From the alert “${item.title}”:\n\n${alert?.summary ?? ''}\n\nCause: ${alert?.cause ?? ''}${context.trim() ? `\n\nMatan adds: ${context.trim()}` : ''}` })
      await runWorkStep(created.id, { step: 'ask', text: 'This came out of an alert investigation (in the notes). It needs a real change, not a quick fix. Help me think it through.' })
      openPage(`?work=${created.id}`)
    } catch (failure) {
      setBusy(false)
      await act(() => Promise.reject(failure))
    }
  }
  if (!alert) return item.running ? null : (
    <div className="wk-panel">
      <p className="muted">Not investigated yet.</p>
      <ActionButton className="btn btn-primary" onClick={() => step({ step: 'investigate' })}>
        Investigate
      </ActionButton>
    </div>
  )
  const suggested = alert.next
  const picked = item.fix !== null || Boolean(item.ticketDraft) || item.messages.some((message) => message.role === 'me' && (message.step === 'fix' || message.step === 'idea-ticket'))
  const options: ChoiceOption[] = [
    { key: 'fix', title: 'Fix it', text: 'Spec Kit’s bug flow: a failing test first, the fix, a draft PR.', suggested: suggested === 'fix', disabled: item.running || item.fix !== null, start: 'Start fixing', run: (context) => step({ step: 'fix', context }) },
    { key: 'ticket', title: 'Make it a ticket', text: 'Drafts a Linear ticket for someone else. You create it.', suggested: suggested === 'ticket', disabled: item.running, start: 'Draft the ticket', run: (context) => step({ step: 'idea-ticket', context }) },
    { key: 'idea', title: 'It needs a real change', text: 'Starts an idea with these findings.', suggested: suggested === 'idea', disabled: busy, start: 'Start the idea', run: (context) => asIdea(context) },
    { key: 'nothing', title: 'Not a bug', text: 'Close the investigation: red X in Slack, its ticket canceled, off your list.', suggested: suggested === 'nothing', disabled: item.archived, start: null, run: () => onClose() },
  ]
  const waitTicket = fixTicketOf(item)
  return (
    <div className="wk-flow">
      {waitTicket && !item.archived && <WaitPanel ticket={waitTicket} reasonHint="An answer on the ticket" ticketFirst />}
      <section className="wk-answer" aria-label="Short answer">
        <div className="wk-answer-head">
          <span className="wk-section-label">Short answer</span>
          <span className={`wk-sure wk-sure-${alert.confidence}`}>{alert.confidence}</span>
        </div>
        <p>{alert.summary}</p>
      </section>

      {alert.why && (
        <section className="wk-group" aria-label="Why">
          <h2 className="wk-section-label">Why</h2>
          <div className="wk-box">
            <ClaudeText text={alert.why} />
          </div>
        </section>
      )}

      {(alert.actions ?? []).length > 0 && (
        <details className="wk-group wk-fold" aria-label="What to do" open>
          <summary>
            <h2 className="wk-section-label">What to do</h2>
            <span className="muted">{(alert.actions ?? []).length} {(alert.actions ?? []).length === 1 ? 'step' : 'steps'}</span>
          </summary>
          <ol className="wk-box wk-todo">
            {(alert.actions ?? []).map((action, index) => (
              <li key={index}>
                {action.who && <span className="wk-who">{action.who}</span>}
                <ClaudeText text={action.text} />
              </li>
            ))}
          </ol>
        </details>
      )}

      {picked && !showSteps ? (
        <button className="link-button wk-other-steps" onClick={() => setShowSteps(true)}>
          Pick another next step
        </button>
      ) : (
        <NeedsYou title="Next step" note="Claude's pick is marked. Each step asks for optional context before it starts.">
          <ActionChoices options={options} />
        </NeedsYou>
      )}

      {item.ticketDraft && <TicketDraftPanel item={item} act={act} step={step} />}

      {item.fix && (
        <section className="wk-group" aria-label="Fix">
          <h2 className="wk-section-label">Fix</h2>
          <div className="wk-box">
            {item.fixTicket && (
              <div className="wk-box-row muted">
                <a href={`?project=${item.fixTicket.ticket}`} onClick={go(`?project=${item.fixTicket.ticket}`)}>
                  {item.fixTicket.ticket}
                </a>
                <span>
                  {item.fixTicket.project === 'added' ? 'added to your projects' : 'already in your projects'}
                  {item.fixTicket.assigned ? ' · assigned to you' : ''}
                </span>
              </div>
            )}
            <FixTracker id={item.id} fix={item.fix} instructions={item.messages.filter((message) => message.role === 'me' && message.step === 'fix').map((message) => message.text)} />
          </div>
        </section>
      )}

      {item.fix && <CloseStage id={item.id} running={item.running} replyDraft={alert.reply ?? ''} onChanged={() => act(() => fetchWork(item.id))} step={step} />}

      <details className="wk-group wk-fold" aria-label="How we know">
        <summary>
          <h2 className="wk-section-label">How we know</h2>
          <span className="muted">what happened, the cause and the evidence</span>
        </summary>
        {alert.timeline.length > 0 && (
          <>
            <h3 className="wk-sub-label">What happened</h3>
            <ol className="wk-box wk-timeline">
              {alert.timeline.map((entry, index) => (
                <li key={index}>
                  <time>{entry.at}</time>
                  <span>{entry.text}</span>
                </li>
              ))}
            </ol>
          </>
        )}
        <h3 className="wk-sub-label">Cause</h3>
        <div className="wk-box">
          <ClaudeText text={alert.cause || 'Not found.'} />
        </div>
        {(alert.evidence ?? []).length > 0 && (
          <>
            <h3 className="wk-sub-label">
              Evidence{' '}
              <span className="muted">{(alert.evidence ?? []).filter((entry) => entry.source === 'bot').length > 0 ? `· ${(alert.evidence ?? []).filter((entry) => entry.source === 'bot').length} taken from a report without checking` : '· all checked by Claude'}</span>
            </h3>
            <ul className="wk-box wk-evidence">
              {(alert.evidence ?? []).map((entry, index) => (
                <li key={index}>
                  <span className={`wk-source wk-source-${entry.source}`}>{EVIDENCE_LABEL[entry.source]}</span>
                  <ClaudeText text={entry.fact} />
                </li>
              ))}
            </ul>
          </>
        )}
      </details>

      <section className="wk-group" aria-label="Reply in the thread" id="wk-reply">
        <div className="wk-section-head">
          <h2 className="wk-section-label">Reply in the thread</h2>
          <span className="muted">{item.replySentAt ? `sent ${timeAgo(item.replySentAt)}` : 'draft, not sent'}</span>
        </div>
        <div className="wk-box">
          <textarea className="wk-editor wk-reply" value={reply} onChange={(event) => setReply(event.target.value)} aria-label="Reply" disabled={item.replySentAt !== null} />
          {!item.replySentAt && (
            <div className="wk-actions">
              {!sure ? (
                <>
                  {reply !== alert.reply && (
                    <ActionButton className="btn" onClick={() => act(() => updateWork(item.id, { alertReply: reply }))}>
                      Save
                    </ActionButton>
                  )}
                  <button className="btn" disabled={reply !== alert.reply || !reply.trim() || item.running || !item.links.some((link) => link.kind === 'slack')} onClick={() => setSure(true)}>
                    Send in the thread
                  </button>
                </>
              ) : (
                <>
                  <span>Post this text in the Slack thread now?</span>
                  <ActionButton
                    className="btn btn-primary"
                    onClick={() => {
                      setSure(false)
                      return step({ step: 'reply' })
                    }}
                  >
                    Yes, send it
                  </ActionButton>
                  <button className="btn" onClick={() => setSure(false)}>
                    Not yet
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

const X_WORDS: Record<string, string> = { added: 'red X added in Slack', already: 'it already had a red X', failed: 'the red X could not be added', [QUIET_X]: 'nothing posted in Slack, no ticket changed' }

const CloseInvestigation = ({ item, asking, onAsk, act }: { item: WorkView; asking: boolean; onAsk: (open: boolean) => void; act: (work: () => Promise<WorkView>) => Promise<boolean> }) => {
  const tickets = ticketsOfWork(item)
  if (item.archived) {
    const closed = item.closed
    const running = item.running && item.step?.name === 'close'
    return (
      <div className="wk-closed" role="status">
        <span className="wk-closed-mark" aria-hidden="true">
          ✓
        </span>
        <span>
          <b>Closed</b>
          {running ? ' · Claude is adding the red X and canceling the ticket…' : closed ? ` · ${X_WORDS[closed.x] ?? closed.x}${closed.canceled.length > 0 ? ` · ${closed.canceled.join(', ')} canceled` : ''}${closed.note ? ` · ${closed.note}` : ''}` : ''}
        </span>
        <span className="file-spacer" />
        <ActionButton className="link-button" onClick={() => act(() => updateWork(item.id, { archived: false }))}>
          Reopen
        </ActionButton>
      </div>
    )
  }
  if (!asking) return null
  return (
    <section className="wk-confirm" aria-label="Close this investigation">
      <h2>Close this investigation?</h2>
      <ul>
        <li>Adds a red X to the alert in Slack, if it has none.</li>
        <li>{tickets.length > 0 ? `Cancels ${tickets.join(', ')} in Linear.` : 'No Linear ticket to cancel.'}</li>
        <li>Takes the alert off your Alerts list. The investigation stays under Investigations.</li>
      </ul>
      <div className="wk-actions">
        <ActionButton
          className="btn btn-primary"
          disabled={item.running}
          onClick={() => {
            onAsk(false)
            return act(() => closeInvestigation(item.id))
          }}
        >
          Close it
        </ActionButton>
        <button className="btn" onClick={() => onAsk(false)}>
          Keep it open
        </button>
        {item.running && <span className="muted">Claude is still working. Stop it first.</span>}
      </div>
    </section>
  )
}

const TASK_STATE_WORD: Record<string, string> = { done: 'Done', now: 'Working', next: '', failed: 'Failed', waiting: 'Waits for you', skipped: 'Skipped' }

const appPrLink = (prUrl: string) => {
  const found = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(prUrl)
  return found ? `?pr=${encodeURIComponent(`${found[1]}#${found[2]}`)}` : prUrl
}

const TaskView = ({ item, step, run, act }: { item: WorkView; step: (body: { step: StepName } & Record<string, unknown>) => unknown; run: ReturnType<typeof useRunStream>; act: (work: () => Promise<WorkView>) => Promise<boolean> }) => {
  const task = item.task
  const [edits, setEdits] = useState('')
  const running = item.running
  const live = run?.status === 'running' ? reachedSteps(run.events.filter((event) => event.t === 'text').map((event) => event.text)) : {}
  if (!task) {
    return (
      <div className="wk-flow">
        <section className="wk-answer">
          <div className="wk-answer-head">
            <span className="wk-section-label">Plan</span>
          </div>
          <p>{running ? 'Claude is reading your links and writing a plan.' : 'No plan yet.'}</p>
        </section>
        {!running && (
          <div className="wk-actions">
            <ActionButton className="btn btn-primary" onClick={() => step({ step: 'task-plan' })}>
              Plan it
            </ActionButton>
          </div>
        )}
      </div>
    )
  }
  const report = task.report
  const runState = running && item.step?.name === 'task-run' ? 'running' : item.step?.status === 'error' && item.step.name === 'task-run' ? 'failed' : report ? 'done' : 'idle'
  const steps = taskSteps(task.plan, { ...task.reached, ...live }, runState, report)
  const approved = task.approvedAt !== null
  return (
    <div className="wk-flow">
      {report?.status === 'waiting' && !running && (
        <NeedsYou title={(report.options ?? []).length > 0 ? 'Claude waits for your choice' : 'Claude waits for your yes'} note={report.waitingFor || 'The next step writes outside the machine.'}>
          {report.runAsYou && !keptForMatan(report.runAsYou.command) && <RunAsYouPanel item={item} asked={report.runAsYou} machineName={item.machineName} act={act} />}
          <ActionChoices options={taskChoices(report, step)} />
        </NeedsYou>
      )}

      {report && (
        <section className={report.status === 'blocked' ? 'wk-answer wk-answer-blocked' : 'wk-answer'} aria-label="Report">
          <div className="wk-answer-head">
            <span className="wk-section-label">{report.status === 'done' ? 'Done' : report.status === 'waiting' ? 'So far' : 'Stuck'}</span>
            <span className="wk-report-links">
              {report.ticket && (
                <a className="btn" href={`https://linear.app/sayanchor/issue/${report.ticket}`} target="_blank" rel="noreferrer">
                  {report.ticket}
                </a>
              )}
              {report.prUrl && (
                <a className="btn btn-primary" href={appPrLink(report.prUrl)} onClick={go(appPrLink(report.prUrl))}>
                  Open the PR
                </a>
              )}
            </span>
          </div>
          <p>{report.summary}</p>
        </section>
      )}

      <section className="wk-group" aria-label="Plan">
        <div className="wk-section-head">
          <h2 className="wk-section-label">Plan</h2>
          <span className="muted">{approved ? `approved ${timeAgo(task.approvedAt ?? '')}` : 'waiting for your approval'}</span>
        </div>
        <ol className="wk-list wk-plan">
          {steps.map((entry, index) => {
            const planned = task.plan[index]
            return (
              <li key={entry.key} className={`wk-plan-step wk-plan-${entry.state}`}>
                <span className="wk-plan-mark" aria-hidden="true">
                  {entry.state === 'done' ? '✓' : entry.state === 'now' ? <span className="spinner" /> : entry.state === 'failed' ? '✕' : index + 1}
                </span>
                <span className="wk-option-text">
                  <span className="wk-option-title">
                    {entry.label}
                    {planned?.asksFirst && <span className="wk-asks">asks you first</span>}
                  </span>
                  {planned?.detail && <span className="muted">{planned.detail}</span>}
                  {entry.note && <span className="wk-plan-note">{entry.note}</span>}
                </span>
                <span className={`wk-plan-state wk-plan-state-${entry.state}`}>{TASK_STATE_WORD[entry.state] ?? ''}</span>
              </li>
            )
          })}
        </ol>
      </section>

      {!approved && !running && (
        <section className="wk-group" aria-label="Approve the plan">
          <h2 className="wk-section-label">Approve</h2>
          <div className="wk-box">
            {Object.keys(task.found).length > 0 && (
              <p className="wk-found">
                Claude found:{' '}
                {Object.entries(task.found)
                  .map(([key, value]) => `${key} ${value}`)
                  .join(' · ')}
              </p>
            )}
            {task.questions.length > 0 && (
              <ul className="wk-questions">
                {task.questions.map((question) => (
                  <li key={question}>{question}</li>
                ))}
              </ul>
            )}
            <textarea className="wk-editor wk-reply" value={edits} onChange={(event) => setEdits(event.target.value)} rows={3} placeholder="Change anything, answer its questions, or add what it should know. Optional." aria-label="Changes to the plan" />
            <div className="wk-actions">
              <ActionButton className="btn btn-primary" onClick={() => step({ step: 'task-run', context: edits })}>
                Approve and start
              </ActionButton>
              <ActionButton className="btn" onClick={() => step({ step: 'task-plan', context: edits })} title="Claude plans again, with what you wrote">
                Plan again
              </ActionButton>
            </div>
          </div>
        </section>
      )}

      {report && (report.tested || report.logs) && (
        <section className="wk-group" aria-label="What Claude checked">
          <h2 className="wk-section-label">What Claude checked</h2>
          <div className="wk-box">
            {report.tested && (
              <p>
                <b>Tested:</b> {report.tested}
              </p>
            )}
            {report.logs && (
              <p>
                <b>Production logs:</b> {report.logs}
              </p>
            )}
          </div>
        </section>
      )}

      {approved && !running && report?.status !== 'waiting' && report?.status !== 'done' && (
        <div className="wk-actions">
          <ActionButton className="btn" onClick={() => step({ step: 'task-run', context: '' })}>
            Run it again
          </ActionButton>
          <span className="muted">Claude continues from where it stopped.</span>
        </div>
      )}
    </div>
  )
}

const STEP_RUNNING: Partial<Record<StepName, string>> = {
  'idea-decide': 'Writing your decisions into the idea',
  design: 'Reading the design canvas on the team machine',
  understand: 'Reading the ticket, design and threads',
  specify: 'Writing the spec and finding questions',
  answer: 'Writing your answers into the spec',
  plan: 'Writing the plan and running its audits',
  split: 'Writing the tasks and splitting them',
  launch: 'Starting the slices',
  investigate: 'Investigating',
  fix: 'Fixing and testing',
  check: 'Comparing spec, design and Slack',
  'idea-ticket': 'Drafting the ticket',
  'create-ticket': 'Creating the ticket',
  reply: 'Sending the reply',
  close: 'Closing: red X and ticket',
  'task-plan': 'Reading the links and planning',
  'task-run': 'Doing the task',
  ask: 'Answering',
}

export const WorkPage = ({ id }: { id: string }) => {
  const [shownTicket, setShownTicket] = useState<string | null>(null)
  const { item, error, act } = useWork(id)
  const run = useRunStream(workEventsUrl(id, false))
  const teamRun = useRunStream(workEventsUrl(id, true))
  const runState = `${run?.id}:${run?.status}:${teamRun?.id}:${teamRun?.status}`
  useEffect(() => {
    void act(() => fetchWork(id))
  }, [runState, id, act])
  const reload = useCallback(() => act(() => fetchWork(id)), [id, act])
  useTopic([workTopic(id), 'runs'], reload, { downMs: item?.running || item?.teamRunning ? 15_000 : 60_000, first: false })
  const step = (body: { step: StepName } & Record<string, unknown>) => act(() => runWorkStep(id, body))
  const inspector = useInspector()
  const [closing, setClosing] = useState(false)
  const [replacing, setReplacing] = useState(false)
  if (!item)
    return (
      <Page title="Work" crumbs={[{ label: 'Start work', href: '?start=1' }]}>
        {error ? <div className="banner banner-error">{error}</div> : <div className="empty">Loading…</div>}
      </Page>
    )
  const stepName = item.step?.status === 'running' ? item.step.name : null
  const label = stepName ? (STEP_RUNNING[stepName] ?? 'Working') : 'Working'
  const slackThread = item.links.find((link) => link.kind === 'slack')?.url ?? null
  const closable = slackThread !== null && (item.kind === 'alert' || item.alert !== null)
  return (
    <Page title={item.title} crumbs={[{ label: 'Start work', href: '?start=1' }, { label: item.title }]} wide={inspector.open}>
      <div className="wk-column">
        {shownTicket && <TicketDialog id={shownTicket} project={null} onClose={() => setShownTicket(null)} />}
        <header className="wk-header">
          <div className="wk-meta">
            <span className={`wk-kind wk-kind-${item.kind}`}>{kindWord(item.kind, item.slices.length)}</span>
            {item.ticket && (
              <button className="hub-code wk-ticket-link" onClick={() => setShownTicket(item.ticket)} title="Show the ticket from Linear">
                {item.ticket}
              </button>
            )}
            <span className="muted">
              on {item.machineName}
              {item.branch ? ` · ${item.branch}` : ''} · started {timeAgo(item.createdAt)}
            </span>
            <span className="file-spacer" />
            {slackThread && (
              <a className="btn" href={slackHref(slackThread)} title="Opens the alert's thread in the Slack app">
                View in Slack
              </a>
            )}
            {!item.archived && !closing && (
              <ActionButton className="btn" onClick={() => act(() => closeQuietly(item.id))} title="Closes it, at any stage: stops Claude if it is working and takes it off your lists. Posts nothing in Slack and changes no Linear ticket. Reopen brings it back.">
                Just close
              </ActionButton>
            )}
            {closable && !item.archived && !closing && (
              <button className="btn" onClick={() => setClosing(true)} title="Adds a red X in Slack if missing, cancels its Linear ticket, closes it and takes the alert off your list">
                Not a bug: close
              </button>
            )}
            {item.kind === 'ticket' && item.slices.length > 0 && item.sessionId && !replacing && (
              <button className="btn" onClick={() => setReplacing(true)} disabled={item.running} title="A new Claude session takes over as lead from feature-notes.md, the spec and the stack. Use it when this conversation got so long that Claude forgets rulings.">
                {item.freshLead ? 'Fresh lead: waits for your first message' : 'Start a fresh lead'}
              </button>
            )}
            {item.kind === 'ticket' && item.ticket && item.slices.length > 0 && (
              <a className="btn" href={`?old=1&project=${item.ticket}&classic=1`} title="The old project page of this ticket. Everything on it is also here under Review, Ship and Verify.">
                Old project page
              </a>
            )}
            {!inspector.open && (
              <button className="btn" onClick={inspector.toggle} title="Show Claude and your context">
                <SidebarExpandIcon size={16} /> Claude{item.messages.length > 0 ? ` · ${item.messages.length}` : ''}
              </button>
            )}
          </div>
          <WorkTitle title={item.title} onRename={(title) => void act(() => updateWork(item.id, { title }))} />
          <StagesBar item={item} onOpen={(stage) => act(() => updateWork(item.id, { stage }))} />
          {isFeatureView(item) && item.ticket && <WaitPanel ticket={item.ticket} />}
        </header>
        {(closable || item.archived) && <CloseInvestigation item={item} asking={closing} onAsk={setClosing} act={act} />}
        {replacing && (
          <div className="banner wk-fresh-lead">
            <span>
              Start a fresh lead? A new Claude session takes over with your next message: it reads feature-notes.md, the spec, tasks and the stack first. The current conversation stays here to read, but gets no more messages.
            </span>
            <button className="btn" onClick={() => setReplacing(false)}>
              Cancel
            </button>
            <ActionButton
              className="btn btn-primary"
              onClick={() =>
                act(() => startFreshLead(item.id)).then((done) => {
                  if (done) setReplacing(false)
                })
              }
            >
              Start a fresh lead
            </ActionButton>
          </div>
        )}
        {item.warning && <div className="banner banner-error">{item.warning}</div>}
        {error && <div className="banner banner-error">{error}</div>}
        {item.step?.status === 'error' && <div className="banner banner-error">The last step stopped: {item.step.error}</div>}
        <RunStatus run={run} label={label} />
        <RunStatus run={teamRun} label={stepName === 'design' || stepName === 'check' ? label : `On ${item.teamMachineName ?? 'the team machine'}`} />
        <div className="wk-main">
          {item.kind === 'ticket' && item.stage === 'understand' && <UnderstandView item={item} step={step} />}
          {item.kind === 'ticket' && (item.stage === 'specify' || item.stage === 'clarify') && <ClarifyView item={item} act={act} step={step} />}
          {item.kind === 'ticket' && item.stage === 'plan' && <PlanView item={item} act={act} step={step} />}
          {item.kind === 'ticket' && (item.stage === 'split' || item.stage === 'build') && <SplitView item={item} act={act} step={step} run={run} onReview={() => act(() => updateWork(item.id, { stage: 'review' }))} />}
          {isFeatureView(item) && <FeatureStages item={item} run={run} buildView={<SplitView item={item} act={act} step={step} run={run} />} />}
          {item.kind === 'ticket' && item.stage !== 'understand' && (
            <details className="wk-panel">
              <summary>What Claude understood</summary>
              <UnderstandView item={{ ...item, stage: 'done' }} step={step} />
            </details>
          )}
          {item.kind === 'idea' && <IdeaView item={item} act={act} step={step} />}
          {item.kind === 'alert' && <AlertView item={item} act={act} step={step} onClose={() => setClosing(true)} />}
          {item.kind === 'task' && <TaskView item={item} step={step} run={run} act={act} />}
        </div>
      </div>
      {inspector.open && <Inspector item={item} act={act} run={run} label={label} onStop={() => act(() => stopWork(item.id, false))} onClose={inspector.toggle} />}
    </Page>
  )
}
