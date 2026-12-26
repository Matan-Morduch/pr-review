import { useEffect, useSyncExternalStore } from 'react'
import { openPage, pageVisit, subscribeToPages } from '../lib/pageHistory'
import { keyPressed, useSettings } from '../lib/settings'
import { useSearch } from '../lib/urlParam'
import { type DeskItem, deskKeyOf, nextYourTurn, stepDesk } from './desk'
import { deskItems, markDesk, useDesk } from './useDesk'
import { onePerPage, onPage } from '../factory/inboxDesk'
import { countOf } from '../factory/inbox/stillReading'

const HOUR_MS = 60 * 60 * 1000

const goToDesk = (item: DeskItem) => {
  openPage(item.href)
}

const useCurrentKey = (): string | null => {
  useSyncExternalStore(subscribeToPages, pageVisit)
  return deskKeyOf(useSearch())
}

const done = (item: DeskItem) => markDesk({ key: item.key, action: 'done', sig: item.sig })
const snooze = (item: DeskItem, until: string) => markDesk({ key: item.key, action: 'snooze', until })

const COUNT_PREFIX = /^\(\d+\+?\) /

const showCount = (count: string) => {
  const base = document.title.replace(COUNT_PREFIX, '')
  const next = count ? `(${count}) ${base}` : base
  if (next !== document.title) document.title = next
}

// A row can lead to a page that does not say which row it was (a machine, a timer); the next one is then counted from here.
let lastGone: string | null = null

export const DeskWatch = () => {
  useSettings()
  const { items, inbox } = useDesk()
  const key = useCurrentKey()
  const here = items?.find((item) => onPage(item, key)) ?? null
  const yourTurn = inbox ? countOf(inbox) : ''
  const sig = here?.sig
  const fresh = here?.fresh === true
  useEffect(() => {
    if (key)
      void markDesk({
        key,
        action: 'open',
        sig: deskItems().find((item) => onPage(item, key))?.sig,
      })
  }, [key])
  useEffect(() => {
    if (key && fresh) void markDesk({ key, action: 'open', sig })
  }, [key, fresh, sig])
  useEffect(() => {
    showCount(yourTurn)
    const title = document.querySelector('title')
    if (!title) return
    const watcher = new MutationObserver(() => showCount(yourTurn))
    watcher.observe(title, { childList: true })
    return () => watcher.disconnect()
  }, [yourTurn])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const list = onePerPage(deskItems())
      const current = list.find((item) => onPage(item, deskKeyOf(window.location.search))) ?? null
      const at = current?.key ?? null
      const go = (item: DeskItem | null) => {
        event.preventDefault()
        if (!item) return
        lastGone = item.key
        goToDesk(item)
      }
      if (keyPressed('deskNext', event, 'always')) return go(nextYourTurn(list, current?.group === 'you' ? at : lastGone))
      if (keyPressed('deskDown', event, 'never')) return go(stepDesk(list, at ?? lastGone, 1))
      if (keyPressed('deskUp', event, 'never')) return go(stepDesk(list, at ?? lastGone, -1))
      if (!current) return
      if (keyPressed('deskDone', event, 'never')) {
        event.preventDefault()
        const next = nextYourTurn(list, at)
        void done(current)
        if (next && next.key !== current.key) goToDesk(next)
        return
      }
      if (keyPressed('deskSnooze', event, 'never')) {
        event.preventDefault()
        void snooze(current, new Date(Date.now() + HOUR_MS).toISOString())
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return null
}
