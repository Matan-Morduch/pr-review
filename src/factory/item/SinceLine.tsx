import { useEffect, useState } from 'react'
import type { TimelineRow } from '../itemTimeline'
import { historyLink } from '../shell/routes'
import { readLooked, saveLooked } from './looked'
import { sinceLooked } from './sinceLooked'

export const SinceLine = ({ item, rows }: { item: string; rows: readonly TimelineRow[] }) => {
  const [seenAt] = useState(() => readLooked(window.localStorage, item))
  useEffect(() => saveLooked(window.localStorage, item, new Date().toISOString()), [item])
  const text = sinceLooked(rows, seenAt, new Date())
  if (!text) return null
  return (
    <p className="sf-since" aria-label="Since you last looked">
      <span>{text}</span> <a href={historyLink(item)}>Show</a>
    </p>
  )
}
