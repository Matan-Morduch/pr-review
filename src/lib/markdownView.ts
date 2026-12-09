import { useSyncExternalStore } from 'react'

export const isMarkdownPath = (path: string) => /\.(md|mdx|markdown)$/i.test(path)

export const newTextOf = (lines: readonly { kind: string; text: string }[]) =>
  lines
    .filter((line) => line.kind === 'add' || line.kind === 'ctx')
    .map((line) => line.text)
    .join('\n')

const KEY = 'pr-review.markdown-view'
const listeners = new Set<() => void>()
const read = (): 'read' | 'changes' => (typeof window !== 'undefined' && window.localStorage.getItem(KEY) === 'changes' ? 'changes' : 'read')

export const setMarkdownView = (next: 'read' | 'changes') => {
  window.localStorage.setItem(KEY, next)
  listeners.forEach((listener) => listener())
}

export const useMarkdownView = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    read,
  )
