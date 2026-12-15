import { type ReactNode, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { STATUS_LABEL } from '../../hub/hub'
import { useHub } from '../../hub/useHub'
import { canGoBack, canGoForward, isInAppLink, subscribeToPages } from '../../lib/pageHistory'
import { keyPressed, useSettings } from '../../lib/settings'
import { NEW_KINDS } from '../new/newWork'
import { NewSheet } from '../new/NewSheet'
import { askedNew, closeNew, openNew, subscribeToNew } from '../new/openNew'
import { askedRun, closeRun, openRun, runOfHref, subscribeToRun } from '../activity/openRun'
import { RunSheet } from '../activity/RunSheet'
import { Toasts } from '../ui/kit'
import type { WorkItemView } from '../itemTypes'
import { placesOf, placeText } from '../projectOf'
import { useResource } from './api'
import { commandsOf } from './commands'
import { listenToMacApp } from './macApp'
import { Palette } from './PaletteSheet'
import type { PaletteEntry } from './palette'
import { groupOfPr, itemEntries } from './paletteItems'
import { toneOfPr } from '../prTone'
import { itemLink, placeLink, prLink } from './routes'

const placeEntries: PaletteEntry[] = [
  { id: 'new', title: 'New…', words: 'n create start', detail: 'Feature, bug, task or idea', run: () => openNew(), rank: 0 },
  ...NEW_KINDS.map((kind) => ({ id: `new-${kind}`, title: `New ${kind}`, words: 'n create start new', run: () => openNew(kind), rank: 1 })),
  { id: 'go-inbox', title: 'Inbox', words: 'home today desk', href: placeLink('inbox'), rank: 1 },
  { id: 'go-work', title: 'Work', words: 'items projects features bugs tasks ideas', href: placeLink('work'), rank: 1 },
  { id: 'go-prs', title: 'Pull requests', words: 'open prs', href: placeLink('work', { view: 'pulls' }), rank: 1 },
  { id: 'go-activity', title: 'Activity', words: 'agents runs log machines timers', href: placeLink('activity'), rank: 1 },
  { id: 'go-merging', title: 'Merge queue', words: 'merging activity', href: placeLink('activity', { view: 'merging' }), rank: 1 },
  { id: 'go-settings', title: 'Settings', words: 'preferences keyboard machines linear', href: placeLink('settings'), rank: 1 },
  { id: 'go-keys', title: 'Keyboard shortcuts', words: 'help keys ? change', detail: 'Every key, and change it', href: placeLink('settings', { section: 'keyboard' }), rank: 1 },
]

const noChange = () => undefined

// What every page has, with the sidebar or without: ⌘K, New…, back and forward, and the toasts.
export const useShellTools = (commands: PaletteEntry[]): { openPalette: () => void; overlays: ReactNode } => {
  useSettings()
  const { hub } = useHub()
  const [palette, setPalette] = useState(false)
  const asked = useSyncExternalStore(subscribeToNew, askedNew)
  const run = useSyncExternalStore(subscribeToRun, askedRun)
  const items = useResource<{ items: WorkItemView[] }>(palette ? '/items' : null)
  useEffect(listenToMacApp, [])
  useEffect(() => {
    const stop = subscribeToPages(closeRun)
    return () => void stop()
  }, [])
  useEffect(() => {
    // Before the page links of pageHistory: a run opens over the page, so closing it leaves him where he was.
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = (event.target as Element | null)?.closest?.('a[href]')
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target) return
      const search = isInAppLink(anchor.href, window.location)
      const run = search === null ? null : runOfHref(search)
      if (!run) return
      event.preventDefault()
      openRun(run)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])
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
    () => {
      if (!palette) return []
      const places = placesOf(hub?.projects ?? [])
      const projects = (hub?.projects ?? []).map((project) => ({ id: `feature-${project.ticket}`, title: project.title, kind: 'Project', words: project.tickets.map((ticket) => `${ticket.id} ${ticket.title}`).join(' '), detail: `${project.ticket} · ${project.prs.length} PR${project.prs.length === 1 ? '' : 's'}`, href: itemLink(`feature:${project.ticket}`), ticket: project.ticket, rank: 2, group: 'project' as const }))
      return [
      ...commands,
      ...placeEntries,
      ...commandsOf(hub?.projects ?? []),
      ...projects,
      ...itemEntries(items.data?.items ?? [], new Set(projects.map((project) => project.href)), places),
      ...(hub?.projects ?? []).flatMap((project) =>
        project.prs.map((pr) => ({ id: `pr-${pr.repo}-${pr.number}`, title: `#${pr.number} ${pr.title}`, kind: 'PR', words: `${placeText(places.ofPr(pr))} ${pr.tickets.join(' ')}`, detail: `${STATUS_LABEL[pr.status]} · ${placeText(places.ofPr(pr))}`, tone: toneOfPr(pr), href: prLink(pr.repo, pr.number), rank: 3, group: groupOfPr(pr.status) })),
      ),
      ]
    },
    [palette, hub, commands, items.data],
  )
  return {
    openPalette: useCallback(() => setPalette(true), []),
    overlays: (
      <>
        {palette && <Palette entries={entries} onClose={() => setPalette(false)} />}
        {asked && <NewSheet {...asked} onClose={closeNew} />}
        {run && <RunSheet key={run} id={run} onChange={noChange} onClose={closeRun} />}
        <Toasts />
      </>
    ),
  }
}
