import { StrictMode, useEffect, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ImprovePage } from './hub/ImprovePage'
import { HubPage, ProjectPage } from './hub/Pages'
import { TICKET_ID } from './hub/hub'
import { refreshHub } from './hub/useHub'
import { listenForPages, pageVisit, subscribeToPages } from './lib/pageHistory'
import { prefetchPr } from './lib/prCache'
import { NotificationCenter } from './components/NotificationCenter'
import { VmWatch } from './components/VmBanner'
import { MergeWatch } from './lib/mergeQueue'
import { AutomationWatch } from './hub/AutomationWatch'
import './styles.css'

listenForPages(prefetchPr)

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
  useEffect(() => {
    if (visit > 0) void refreshHub(false)
  }, [visit])
  const params = new URLSearchParams(window.location.search)
  const project = (params.get('project') ?? '').toUpperCase()
  const page = params.get('pr') ? (
    <App key={visit} />
  ) : params.get('improve') ? (
    <ImprovePage key={visit} />
  ) : TICKET_ID.test(project) ? (
    <ProjectPage key={visit} ticket={project} />
  ) : (
    <HubPage key={visit} />
  )
  return (
    <>
      <VmWatch />
      <MergeWatch />
      <AutomationWatch />
      <NotificationCenter />
      {page}
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
