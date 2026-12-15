import './ui/tokens.css'
import { StrictMode, useEffect, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { factoryPage } from './factory/Factory'
import { MoveHost } from './factory/move/MoveSheet'
import { redirectOf } from './factory/shell/redirects'
import { routeOf } from './factory/shell/routes'
import { ImprovePage } from './hub/ImprovePage'
import { OpenPrsPage } from './hub/OpenPrsPage'
import { HubPage, ProjectPage } from './hub/Pages'
import { NewWorkPage, StartPage, WorkPage } from './work/WorkPages'
import { TodayPage } from './work/TodayPage'
import { MergeQueuePage } from './work/MergeQueuePage'
import { AgentConsolePage, AgentsPage } from './work/AgentsPage'
import { setLeadLinks, TICKET_ID } from './hub/hub'
import { fetchLeads } from './api'
import { restorePaneWidths } from './lib/paneWidth'
import { refreshHub } from './hub/useHub'
import { listenForPages, pageVisit, subscribeToPages } from './lib/pageHistory'
import { loadPr, prefetchPr } from './lib/prCache'
import { NotificationCenter } from './components/NotificationCenter'
import { SecureAddressWatch } from './components/SecureAddressWatch'
import { NewVersionWatch } from './components/NewVersionWatch'
import { VmWatch } from './components/VmBanner'
import { MergeWatch } from './lib/mergeQueue'
import { AutomationWatch } from './hub/AutomationWatch'
import { DeskWatch } from './hub/DeskPanel'
import { installClickGuard } from './lib/clickGuard'
import { installMovedRowGuard } from './lib/movedRow'
import { showToast } from './factory/ui/kit'
import { startSettingsSync } from './lib/settings'
import { installClickCount } from './lib/countClicks'
import './components/actionButton.css'
import './styles.css'
import './components/pageFit.css'
import './components/changes.css'

listenForPages(prefetchPr)
installClickGuard(document)
installMovedRowGuard(document, () => showToast('The list just moved, so nothing was pressed. Look again.'))
installClickCount(document)
startSettingsSync()

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement || (target instanceof HTMLElement && target.isContentEditable)

window.addEventListener(
  'keydown',
  (event) => {
    if (event.code !== 'KeyZ' || !event.metaKey || event.ctrlKey || event.altKey || !isEditable(event.target)) return
    event.preventDefault()
    document.execCommand(event.shiftKey ? 'redo' : 'undo')
  },
  true,
)

const Root = () => {
  const visit = useSyncExternalStore(subscribeToPages, pageVisit)
  const moved = redirectOf(window.location.search)
  if (moved) window.history.replaceState(window.history.state, '', moved)
  useEffect(() => {
    if (visit > 0) void refreshHub(false)
    if (visit > 0) void loadLeadLinks()
  }, [visit])
  const params = new URLSearchParams(window.location.search)
  const project = (params.get('project') ?? '').toUpperCase()
  const newKind = params.get('new')
  const workId = params.get('work') ?? ''
  const page = factoryPage(window.location.search) ?? (params.get('pr') ? (
    <App key={visit} />
  ) : /^w-[a-z0-9]{6,20}$/.test(workId) ? (
    <WorkPage key={visit} id={workId} />
  ) : newKind === 'ticket' || newKind === 'idea' || newKind === 'alert' || newKind === 'task' ? (
    <NewWorkPage key={visit} kind={newKind} />
  ) : params.get('prs') ? (
    <OpenPrsPage key={visit} />
  ) : params.get('merge') ? (
    <MergeQueuePage key={visit} />
  ) : /^[0-9a-f-]{36}$/.test(params.get('agent') ?? '') ? (
    <AgentConsolePage key={visit} id={params.get('agent') ?? ''} />
  ) : params.get('agents') ? (
    <AgentsPage key={visit} />
  ) : params.get('today') ? (
    <TodayPage key={visit} />
  ) : params.get('start') ? (
    <StartPage key={visit} />
  ) : params.get('improve') ? (
    <ImprovePage key={visit} />
  ) : TICKET_ID.test(project) ? (
    <ProjectPage key={visit} ticket={project} />
  ) : (
    <HubPage key={visit} />
  ))
  return (
    <>
      <VmWatch />
      <SecureAddressWatch />
      <NewVersionWatch />
      <MergeWatch />
      <AutomationWatch />
      <DeskWatch />
      {!routeOf(window.location.search) && !params.get('pr') && <NotificationCenter />}
      {page}
      <MoveHost />
    </>
  )
}

// GitHub is the slowest part of a PR page, so it is asked before anything is drawn; the page takes over this request.
const openedPr = new URLSearchParams(window.location.search).get('pr')
if (openedPr) void loadPr(openedPr).catch(() => undefined)

const loadLeadLinks = () => fetchLeads().then(({ leads }) => setLeadLinks(leads), () => undefined)

restorePaneWidths()
void Promise.race([loadLeadLinks(), new Promise((resolve) => window.setTimeout(resolve, 1500))]).then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Root />
    </StrictMode>,
  ),
)
