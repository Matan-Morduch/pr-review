import type { DiffLine } from '../lib/diff'
import type { PrEnd } from './prOver'

const count = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? '' : 's'}`

export const unorderedText = (files: number, left: number, end: PrEnd | null): string =>
  end ? `${count(files, 'file')}. No steps: the files in their own order.` : left === 0 ? `${count(files, 'file')}. You viewed every changed line.` : `${count(files, 'file')}, ${count(left, 'changed line')} left to read. No steps: the files in their own order.`

export const noStepsText = (left: number, end: PrEnd | null): string => {
  if (end) return `This PR was ${end} before its review was prepared. Its files are on the right.`
  return left === 0 ? 'No steps: nothing is left to read.' : 'No steps yet. When Claude prepares the review, it splits what you have not read into small steps.'
}

export const stepStat = (lines: readonly DiffLine[]) => ({
  additions: lines.filter((line) => line.kind === 'add').length,
  deletions: lines.filter((line) => line.kind === 'del').length,
})

export const cycleText = (requests: number, isPast: boolean): string => (requests > 0 ? count(requests, 'request') : isPast ? 'Nothing was asked' : 'Nothing asked yet')

// Two columns of five digits need more room than the usual ones.
export const hasWideNumbers = (lines: readonly DiffLine[]): boolean => lines.some((line) => Math.max(line.oldNo ?? 0, line.newNo ?? 0) > 9999)
