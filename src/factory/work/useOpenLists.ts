import { useState } from 'react'
import { readOpen } from './board'

const KEY = 'pr-review.lists-open'

// The projects you opened under Pull requests and Tickets. Everything starts closed; what you open stays open after a reload.
export const useOpenLists = (list: 'pulls' | 'tickets') => {
  const [open, setOpen] = useState(() => readOpen(window.localStorage.getItem(KEY)))
  const isOpen = (group: string) => open[`${list}:${group}`] ?? false
  const toggle = (group: string) => {
    const next = { ...readOpen(window.localStorage.getItem(KEY)), [`${list}:${group}`]: !isOpen(group) }
    window.localStorage.setItem(KEY, JSON.stringify(next))
    setOpen(next)
  }
  return { isOpen, toggle }
}
