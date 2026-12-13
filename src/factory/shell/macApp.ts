import { setUrlParams } from '../../lib/urlParam'
import { openNew } from '../new/openNew'

// The Mac app's ⌘N and its menu bar. With no page of the new shell open it loads one with ?new=1 instead.
export const listenToMacApp = (): (() => void) => {
  const ask = () => openNew()
  if (new URLSearchParams(window.location.search).get('new') === '1') {
    setUrlParams({ new: null })
    ask()
  }
  window.addEventListener('software-factory:new', ask)
  return () => window.removeEventListener('software-factory:new', ask)
}
