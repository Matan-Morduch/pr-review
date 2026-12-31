import type { DevtestQuestionCard } from '../../hub/devtestQuestions'
import type { ChildItem, ItemTone, TodoRow } from '../itemTypes'

const TONES: ItemTone[] = ['stopped', 'you', 'moving', 'waiting', 'done']
const STATES: DevtestQuestionCard['state'][] = ['asked', 'answered', 'settled']

export type Step = Extract<TodoRow, { title: string }>
export type Line<Card> = { child: ChildItem } | { card: Card } | { step: Step }

// Every line that waits on you, in the order of the Next card. What the order does not name comes last, so nothing is left out.
export const waitingOn = <Card extends Pick<DevtestQuestionCard, 'state'>>(children: readonly ChildItem[], cards: readonly Card[], leadQuestions: number, todo: readonly TodoRow[] = []) => {
  const open = children.filter((child) => child.stage !== 'done').sort((left, right) => TONES.indexOf(left.tone) - TONES.indexOf(right.tone))
  const yours = open.filter((child) => child.tone === 'you' || child.tone === 'stopped')
  const questions = cards.filter((card) => card.state === 'open')
  const told = cards.filter((card) => card.state === 'asked' || card.state === 'answered' || card.state === 'settled').sort((left, right) => STATES.indexOf(left.state) - STATES.indexOf(right.state))
  const found = (child: ChildItem) => child.ticket === null && child.kind === 'bug'
  const ordered = [
    ...todo.flatMap((row): Line<Card>[] => {
      if ('title' in row) return [{ step: row }]
      if ('child' in row) return yours.filter((child) => child.id === row.child).map((child) => ({ child }))
      return [...yours.filter(found).map((child) => ({ child })), ...questions.map((card) => ({ card }))]
    }),
    ...yours.map((child) => ({ child })),
    ...questions.map((card) => ({ card })),
  ]
  const seen = new Set<unknown>()
  const lines = ordered.filter((line) => {
    const about = 'child' in line ? line.child : 'card' in line ? line.card : line.step
    return !seen.has(about) && seen.add(about)
  })
  return { lines, others: open.filter((child) => !yours.includes(child)), closed: children.filter((child) => child.stage === 'done'), told, count: lines.length + leadQuestions }
}
