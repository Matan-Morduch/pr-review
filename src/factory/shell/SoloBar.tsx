import { ChevronLeftIcon, ChevronRightIcon } from '@primer/octicons-react'
import { Fragment } from 'react'
import { canGoBack, canGoForward } from '../../lib/pageHistory'
import { keyHint, keyLabel } from '../../lib/settings'
import type { PaletteEntry } from './palette'
import { useShellTools } from './tools'
import './shell.css'

export interface SoloCrumb {
  label: string
  href: string
}

// The bar of a page that needs the whole width, such as a pull request: no sidebar, but the way back and ⌘K.
export const SoloBar = ({ crumbs, commands }: { crumbs: SoloCrumb[]; commands: PaletteEntry[] }) => {
  const { openPalette, overlays } = useShellTools(commands)
  return (
    <div className="sf">
      <header className="sf-bar sf-solo">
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
              <a href={crumb.href}>{crumb.label}</a>
            </Fragment>
          ))}
        </nav>
        <button type="button" className="sf-open" onClick={openPalette}>
          {keyLabel('palette')} Open anything or run a command…
        </button>
      </header>
      {overlays}
    </div>
  )
}
