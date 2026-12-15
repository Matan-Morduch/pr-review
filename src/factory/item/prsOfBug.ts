import type { BugPr } from '../itemTypes'

// A pull request closed without merging changed nothing, so it waits behind a click unless it is all there is.
export const splitBugPrs = (prs: readonly BugPr[]): { shown: BugPr[]; closed: BugPr[] } => {
  const shown = prs.filter((pr) => pr.state !== 'closed')
  const closed = prs.filter((pr) => pr.state === 'closed')
  return shown.length === 0 ? { shown: closed, closed: [] } : { shown, closed }
}
