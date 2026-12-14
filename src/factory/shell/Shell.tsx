import { GearIcon, InboxIcon, PulseIcon, TasklistIcon, ThreeBarsIcon } from '@primer/octicons-react'
import { type ReactNode, useEffect, useState } from 'react'
import type { AgentCounts } from '../../hub/agentsView'
import { useInbox } from '../../hub/useDesk'
import { openPage } from '../../lib/pageHistory'
import { PaneResizer } from '../../lib/PaneResizer'
import { keyHint, keyLabel, keyPressed, useSettings } from '../../lib/settings'
import { useAskAgain } from '../activity/parts'
import { PauseFooter } from '../activity/PauseFooter'
import { useResource } from './api'
import type { PaletteEntry } from './palette'
import { Projects } from './Projects'
import { currentOf, type Place, placeLink, placeOf, type Route } from './routes'
import { useShellTools } from './tools'
import { countOf } from '../inbox/stillReading'
import './shell.css'

const NAMES: Record<Place, string> = { inbox: 'Inbox', work: 'Work', activity: 'Activity', settings: 'Settings' }
const ICONS: Record<Place, ReactNode> = { inbox: <InboxIcon />, work: <TasklistIcon />, activity: <PulseIcon />, settings: <GearIcon /> }

// The same width as in shell.css.
const NARROW = '(max-width: 760px)'
const HIDDEN_KEY = 'pr-review.side-hidden'

interface TimersAnswer {
  timers: { running: boolean; error: string | null }[]
  missed: unknown[]
}

export const Shell = ({ route, children, commands = [] }: { route: Route; children: ReactNode; commands?: PaletteEntry[] }) => {
  useSettings()
  const inbox = useInbox()
  const agents = useResource<{ counts: AgentCounts }>('/agents/counts', 15_000)
  const timers = useResource<TimersAnswer>('/timers', 60_000)
  useAskAgain(timers.reload, 60_000)
  const [side, setSide] = useState(false)
  const [hidden, setHidden] = useState(() => window.localStorage.getItem(HIDDEN_KEY) === '1')
  const toggleSide = () => {
    if (window.matchMedia(NARROW).matches) return setSide((open) => !open)
    window.localStorage.setItem(HIDDEN_KEY, hidden ? '0' : '1')
    setHidden(!hidden)
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && side && !event.defaultPrevented) return setSide(false)
      if (!keyPressed('drawer', event, 'always')) return
      event.preventDefault()
      toggleSide()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const place = placeOf(route)
  const count = inbox?.count ?? 0
  useEffect(() => {
    // The count in front of it is added by DeskWatch, on every page.
    document.title = 'Software Factory'
  }, [])
  const { openPalette, overlays } = useShellTools(commands)
  const failed = (agents.data?.counts.failed ?? 0) > 0 || (timers.data?.timers ?? []).some((timer) => timer.error !== null) || (timers.data?.missed.length ?? 0) > 0
  const end: Partial<Record<Place, ReactNode>> = {
    inbox: count > 0 && (
      <span className="sf-count" aria-label={`${count} blocked on you${inbox && inbox.loading.length > 0 ? ' so far' : ''}`}>
        {inbox && countOf(inbox)}
      </span>
    ),
    activity: (
      <>
        {(agents.data?.counts.working ?? 0) > 0 && <span className="sf-spin" role="img" aria-label="work is running" />}
        {failed && (
          <span className="sf-failed" role="img" aria-label="something failed">
            ■
          </span>
        )}
      </>
    ),
  }
  return (
    <div className={['sf sf-app', side ? 'side-open' : '', hidden ? 'side-hidden' : ''].filter(Boolean).join(' ')}>
      <div className="sf-bar">
        <button type="button" className="sf-btn sf-side-toggle" aria-label="Places" title={`Show or hide the places${keyHint('drawer')}`} aria-expanded={side || !hidden} onClick={toggleSide}>
          <ThreeBarsIcon />
        </button>
        <b>Software Factory</b>
        <button type="button" className="sf-open" onClick={openPalette}>
          {keyLabel('palette')} Open anything or run a command…
        </button>
      </div>
      <nav className="sf-side" aria-label="Places" onClick={(event) => (event.target as Element).closest('a') && setSide(false)}>
        {(Object.keys(NAMES) as Place[]).map((name) => (
          <a key={name} href={placeLink(name)} className={`sf-place-${name}`} aria-current={place === name ? 'page' : undefined}>
            {ICONS[name]}
            {NAMES[name]}
            <span className="sf-end">{end[name]}</span>
          </a>
        ))}
        <Projects {...currentOf(route)} />
        <PauseFooter />
      </nav>
      {side && <div className="sf-side-back" onClick={() => setSide(false)} />}
      <PaneResizer pane="side" />
      <main className="sf-main" key={`${route.at}-${route.at === 'item' ? route.id : ''}`}>
        {children}
      </main>
      {overlays}
    </div>
  )
}

export const go = (href: string) => openPage(href)
