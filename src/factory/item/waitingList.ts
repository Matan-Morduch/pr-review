import type { DevtestQuestionCard } from '../../hub/devtestQuestions'
import type { ChildItem, ItemTone } from '../itemTypes'

const TONES: ItemTone[] = ['stopped', 'you', 'moving', 'waiting', 'done']
const STATES: DevtestQuestionCard['state'][] = ['open', 'asked', 'answered']

export const waitingOn = <Card extends Pick<DevtestQuestionCard, 'state'>>(children: readonly ChildItem[], cards: readonly Card[], leadQuestions: number) => {
  const open = children.filter((child) => child.stage !== 'done').sort((left, right) => TONES.indexOf(left.tone) - TONES.indexOf(right.tone))
  const questions = cards.filter((card) => card.state !== 'skipped').sort((left, right) => STATES.indexOf(left.state) - STATES.indexOf(right.state))
  return { open, closed: children.filter((child) => child.stage === 'done'), questions, count: open.filter((child) => child.tone === 'you' || child.tone === 'stopped').length + cards.filter((card) => card.state === 'open').length + leadQuestions }
}
