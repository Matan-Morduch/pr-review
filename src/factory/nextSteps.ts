import type { NextStepFact } from './inboxTypes'
import type { ActionName, WorkItemView } from './itemTypes'

// Steps that only the item itself asks for: no pull request, run or conversation has a row for them.
const WHAT: Partial<Record<ActionName, string>> = { close: 'Ready to close', build: 'Ready to build', 'update-stack': 'Update needed' }

// Counts that move while the step stays the same. In the row they would bring back what you cleared.
const COUNT = /^(\+\d+ more for you|\d+ merged|\d+ merging|\d+ ready to start)$/
const settled = (sub: string) => sub.split(' · ').filter((part) => !COUNT.test(part)).join(' · ')

const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export const nextStepsOf = (items: readonly WorkItemView[]): NextStepFact[] =>
  items.flatMap(({ id, aliases, kind, ticket, project, title, next, group, updatedAt }) => {
    const what = next.who === 'you' && group === 'active' && next.action ? WHAT[next.action.do] : undefined
    if (!what) return []
    const said = upperFirst(next.text.replace(/^Next: you, /, ''))
    return [{ item: id, aliases, project: kind === 'feature' ? ticket : (ticket ?? project), title, what, detail: [said === 'Close it' ? '' : said, settled(next.sub)].filter(Boolean).join(' · '), at: updatedAt }]
  })
