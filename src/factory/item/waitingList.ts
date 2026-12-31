import type { DevtestQuestionCard } from '../../hub/devtestQuestions'
import type { ChildItem, ItemTone } from '../itemTypes'

const TONES: ItemTone[] = ['stopped', 'you', 'moving', 'waiting', 'done']
const STATES: DevtestQuestionCard['state'][] = ['asked', 'answered', 'settled']

export const waitingOn = <Card extends Pick<DevtestQuestionCard, 'state'>>(children: readonly ChildItem[], cards: readonly Card[], leadQuestions: number) => {
  const open = children.filter((child) => child.stage !== 'done').sort((left, right) => TONES.indexOf(left.tone) - TONES.indexOf(right.tone))
  const yours = open.filter((child) => child.tone === 'you' || child.tone === 'stopped')
  const questions = cards.filter((card) => card.state === 'open')
  const told = cards.filter((card) => card.state === 'asked' || card.state === 'answered' || card.state === 'settled').sort((left, right) => STATES.indexOf(left.state) - STATES.indexOf(right.state))
  return { yours, others: open.filter((child) => !yours.includes(child)), closed: children.filter((child) => child.stage === 'done'), questions, told, count: yours.length + questions.length + leadQuestions }
}
