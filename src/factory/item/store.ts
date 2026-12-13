import { useState } from 'react'
import { readText, saveText } from '../../work/localText'

const ORCHESTRATOR_DRAFTS = 'pr-review.orchestrator-drafts'
const BUG_DRAFTS = 'pr-review.bug-drafts'
export const VIEW_KEY = 'pr-review.item-view'

// The same keys the old pages use, so a half-written text shows on both.
export const chatDraft = (chat: { via: string; work: string | null; project: string | null; bug: string | null }): [string, string] =>
  chat.via === 'work' && chat.work ? ['pr-review.work-drafts', chat.work] : chat.via === 'bug' ? [BUG_DRAFTS, `${chat.project}:${chat.bug}`] : [ORCHESTRATOR_DRAFTS, chat.project ?? '']

export const useKeptText = (key: string, id: string, initial = ''): [string, (text: string) => void] => {
  const [text, setText] = useState(() => readText(window.localStorage, key, id) || initial)
  return [
    text,
    (next) => {
      setText(next)
      saveText(window.localStorage, key, id, next)
    },
  ]
}

// Filters and switches of one item: `<item>:<what>`.
export const useKept = (item: string, what: string, initial: string) => useKeptText(VIEW_KEY, `${item}:${what}`, initial)
