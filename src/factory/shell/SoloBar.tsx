import { ChevronLeftIcon, ChevronRightIcon, ThreeBarsIcon } from '@primer/octicons-react'
import { Fragment, useRef } from 'react'
import { canGoBack, canGoForward } from '../../lib/pageHistory'
import { keyHint, keyLabel } from '../../lib/settings'
import { useFavorites } from '../../hub/useFavorites'
import type { PaletteEntry } from './palette'
import { ProjectsDrawer, useProjectsDrawer } from './ProjectsDrawer'
import { useShellTools } from './tools'
import './shell.css'

export interface SoloCrumb {
  label: string
  title?: string
  href: string
}

// The bar of a page that needs the whole width, such as a pull request: no sidebar, but the projects over the page when you ask for them, the way back and ⌘K.
const Pin = ({ pr }: { pr: string }) => {
  const favorites = useFavorites()
  const on = favorites.has({ kind: 'pr', ref: pr })
  return (
    <button type="button" className="sf-btn ghost" aria-pressed={on} title={on ? 'Take it off Pinned' : 'Keep it under Pinned in the projects on the left'} onClick={() => favorites.toggle({ kind: 'pr', ref: pr })}>
      {on ? 'Unpin' : 'Pin'}
    </button>
  )
}

export const SoloBar = ({ crumbs, commands, pin = null }: { crumbs: SoloCrumb[]; commands: PaletteEntry[]; pin?: string | null }) => {
  const { openPalette, overlays } = useShellTools(commands)
  const opener = useRef<HTMLButtonElement>(null)
  const { open, toggle, close } = useProjectsDrawer(opener)
  return (
    <div className="sf">
      <header className="sf-bar sf-solo">
        <button type="button" className="sf-btn" ref={opener} aria-label="Projects" title={`Show or hide the projects${keyHint('drawer')}`} aria-expanded={open} onClick={toggle}>
          <ThreeBarsIcon />
        </button>
        <button type="button" className="sf-btn" data-repeat disabled={!canGoBack()} onClick={() => window.history.back()} aria-label="Back" title={`Back${keyHint('pageBack')}`}>
          <ChevronLeftIcon />
        </button>
        <button type="button" className="sf-btn" data-repeat disabled={!canGoForward()} onClick={() => window.history.forward()} aria-label="Forward" title={`Forward${keyHint('pageForward')}`}>
          <ChevronRightIcon />
        </button>
        <b>Software Factory</b>
        <nav className="sf-solo-crumbs" aria-label="Places">
          {crumbs.map((crumb, at) => (
            <Fragment key={crumb.href}>
              {at > 0 && <span aria-hidden="true">›</span>}
              <a href={crumb.href} title={crumb.title}>{crumb.label}</a>
            </Fragment>
          ))}
        </nav>
        {pin && <Pin pr={pin} />}
        <button type="button" className="sf-open" onClick={openPalette}>
          {keyLabel('palette')} Open anything or run a command…
        </button>
      </header>
      {open && <ProjectsDrawer pr={pin} onClose={close} />}
      {overlays}
    </div>
  )
}
