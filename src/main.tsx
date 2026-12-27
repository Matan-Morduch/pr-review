import './ui/tokens.css'
import { StrictMode, useEffect, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { factoryPage } from './factory/Factory'
import { MoveHost } from './factory/move/MoveSheet'
import { redirectOf } from './factory/shell/redirects'
import { restorePaneWidths } from './lib/paneWidth'
import { refreshHub } from './hub/useHub'
import { listenForPages, pageVisit, subscribeToPages } from './lib/pageHistory'
import { loadPr, prefetchPr } from './lib/prCache'
import { SecureAddressWatch } from './components/SecureAddressWatch'
import { SetupWatch } from './factory/setup/SetupWatch'
import { NewVersionWatch } from './components/NewVersionWatch'
import { VmWatch } from './components/VmBanner'
import { MergeWatch } from './lib/mergeQueue'
import { AutomationWatch } from './hub/AutomationWatch'
import { DeskWatch } from './hub/DeskPanel'
import { installClickGuard } from './lib/clickGuard'
import { installMovedRowGuard } from './lib/movedRow'
import { showToast } from './factory/ui/kit'
import { startOwnerOnPage } from './lib/ownerPage'
import { startSettingsSync } from './lib/settings'
import { installClickCount } from './lib/countClicks'
import './components/actionButton.css'
import './styles.css'
import './components/changes.css'

listenForPages(prefetchPr)
installClickGuard(document)
installMovedRowGuard(document, () => showToast('The list just moved, so nothing was pressed. Look again.'))
installClickCount(document)
startSettingsSync()
startOwnerOnPage()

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
  }, [visit])
  const page = factoryPage(window.location.search) ?? <App key={visit} />
  return (
    <>
      <VmWatch />
      <SecureAddressWatch />
      <NewVersionWatch />
      <SetupWatch />
      <MergeWatch />
      <AutomationWatch />
      <DeskWatch />
      {page}
      <MoveHost />
    </>
  )
}

// GitHub is the slowest part of a PR page, so it is asked before anything is drawn; the page takes over this request.
const openedPr = new URLSearchParams(window.location.search).get('pr')
if (openedPr) void loadPr(openedPr).catch(() => undefined)

restorePaneWidths()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
