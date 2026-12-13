import { GearIcon, InboxIcon, PulseIcon, TasklistIcon, ThreeBarsIcon } from '@primer/octicons-react'
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { AgentCounts } from '../../hub/agentsView'
import { STATUS_LABEL } from '../../hub/hub'
import { useInbox } from '../../hub/useDesk'
import { useHub } from '../../hub/useHub'
import { canGoBack, canGoForward, openPage } from '../../lib/pageHistory'
import { keyLabel, keyPressed, useSettings } from '../../lib/settings'
import { Toasts } from '../ui/kit'
import { useAskAgain } from '../activity/parts'
import { PauseFooter } from '../activity/PauseFooter'
import { useResource } from './api'
import { listenToMacApp } from './macApp'
import { Palette } from './Palette'
import type { PaletteEntry } from './palette'
import { Pinned, toneOfPr } from './Pinned'
import { itemLink, type Place, placeLink, placeOf, prLink, type Route } from './routes'
import { NEW_KINDS } from '../new/newWork'
import { NewSheet } from '../new/NewSheet'
import { askedNew, closeNew, openNew, subscribeToNew } from '../new/openNew'
import './shell.css'

const NAMES: Record<Place, string> = { inbox: 'Inbox', work: 'Work', activity: 'Activity', settings: 'Settings' }
const ICONS: Record<Place, ReactNode> = { inbox: <InboxIcon />, work: <TasklistIcon />, activity: <PulseIcon />, settings: <GearIcon /> }

interface TimersAnswer {
  timers: { running: boolean; error: string | null }[]
  missed: unknown[]
}

const placeEntries: PaletteEntry[] = [
  { id: 'new', title: 'New…', words: 'n create start', detail: 'Feature, bug, task or idea', run: () => openNew(), rank: 0 },
  ...NEW_KINDS.map((kind) => ({ id: `new-${kind}`, title: `New ${kind}`, words: 'n create start new', run: () => openNew(kind), rank: 1 })),
  { id: 'go-inbox', title: 'Inbox', words: 'home today desk', href: placeLink('inbox'), rank: 1 },
  { id: 'go-work', title: 'Work', words: 'items projects features bugs tasks ideas', href: placeLink('work'), rank: 1 },
  { id: 'go-prs', title: 'Pull requests', words: 'open prs', href: placeLink('work', { view: 'pulls' }), rank: 1 },
  { id: 'go-activity', title: 'Activity', words: 'agents runs log machines timers', href: placeLink('activity'), rank: 1 },
  { id: 'go-merging', title: 'Merge queue', words: 'merging activity', href: placeLink('activity', { view: 'merging' }), rank: 1 },
  { id: 'go-settings', title: 'Settings', words: 'preferences keyboard machines linear', href: placeLink('settings'), rank: 1 },
]

export const Shell = ({ route, children, commands = [] }: { route: Route; children: ReactNode; commands?: PaletteEntry[] }) => {
  useSettings()
  const { hub } = useHub()
  const inbox = useInbox()
  const agents = useResource<{ counts: AgentCounts }>('/agents/counts', 15_000)
  const timers = useResource<TimersAnswer>('/timers', 60_000)
  useAskAgain(timers.reload, 60_000)
  const [palette, setPalette] = useState(false)
  const [side, setSide] = useState(false)
  const asked = useSyncExternalStore(subscribeToNew, askedNew)
  const place = placeOf(route)
  const count = inbox?.count ?? 0
  useEffect(() => {
    // The count in front of it is added by DeskWatch, on every page.
    document.title = 'Software Factory'
  }, [])
  useEffect(listenToMacApp, [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const step = keyPressed('newWork', event) ? () => openNew() : keyPressed('palette', event) ? () => setPalette((open) => !open) : keyPressed('pageBack', event) && canGoBack() ? () => window.history.back() : keyPressed('pageForward', event) && canGoForward() ? () => window.history.forward() : null
      if (!step) return
      event.preventDefault()
      step()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const entries = useMemo<PaletteEntry[]>(
    () => [
      ...commands,
      ...placeEntries,
      ...(hub?.projects ?? []).map((project) => ({ id: `feature-${project.ticket}`, title: `${project.ticket} ${project.title}`, kind: 'Feature', words: '', detail: `${project.prs.length} PRs`, href: itemLink(`feature:${project.ticket}`), rank: 2 })),
      ...(hub?.projects ?? []).flatMap((project) =>
        project.prs.map((pr) => ({ id: `pr-${pr.repo}-${pr.number}`, title: `#${pr.number} ${pr.title}`, kind: 'PR', words: project.ticket, detail: STATUS_LABEL[pr.status], tone: toneOfPr(pr), href: prLink(pr.repo, pr.number), rank: 3 })),
      ),
    ],
    [hub, commands],
  )
  const failed = (agents.data?.counts.failed ?? 0) > 0 || (timers.data?.timers ?? []).some((timer) => timer.error !== null) || (timers.data?.missed.length ?? 0) > 0
  const end: Partial<Record<Place, ReactNode>> = {
    inbox: count > 0 && (
      <span className="sf-count" aria-label={`${count} blocked on you`}>
        {count}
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
    <div className={side ? 'sf sf-app side-open' : 'sf sf-app'}>
      <div className="sf-bar">
        <button type="button" className="sf-btn sf-side-toggle" aria-label="Places" aria-expanded={side} onClick={() => setSide(!side)}>
          <ThreeBarsIcon />
        </button>
        <b>Software Factory</b>
        <button type="button" className="sf-open" onClick={() => setPalette(true)}>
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
        <h2>Pinned</h2>
        <Pinned projects={hub?.projects ?? []} />
        <PauseFooter />
      </nav>
      <main className="sf-main" key={`${route.at}-${route.at === 'item' ? route.id : ''}`}>
        {children}
      </main>
      {palette && <Palette entries={entries} onClose={() => setPalette(false)} />}
      {asked && <NewSheet {...asked} onClose={closeNew} />}
      <Toasts />
    </div>
  )
}

export const go = (href: string) => openPage(href)
