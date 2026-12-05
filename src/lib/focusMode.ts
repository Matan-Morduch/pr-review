import { useSyncExternalStore } from 'react'
import { keyPressed } from './settings'

const KEY = 'pr-review.focus-mode'
const listeners = new Set<() => void>()
let on = typeof window !== 'undefined' && window.localStorage.getItem(KEY) === 'true'

const apply = () => document.body.classList.toggle('focus-mode', on)

export const setFocusMode = (next: boolean) => {
  on = next
  window.localStorage.setItem(KEY, String(next))
  apply()
  listeners.forEach((listener) => listener())
}

let listening = false
const listen = () => {
  if (listening) return
  listening = true
  apply()
  window.addEventListener('keydown', (event) => {
    if (!keyPressed('focusMode', event, 'always')) return
    event.preventDefault()
    setFocusMode(!on)
  })
}

export const useFocusMode = () => {
  listen()
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => on,
  )
}
