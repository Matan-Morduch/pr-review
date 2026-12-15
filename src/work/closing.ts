export interface ClosePr {
  number: number
  title: string
  merged: boolean
  open: boolean
  devTested: boolean
}

export interface CloseFlag {
  name: string
  inCode: boolean
}

export interface CloseFacts {
  ticketState: { name: string; type: string } | null
  prs: ClosePr[]
  flags: CloseFlag[]
  ticked: string[]
  replySent: boolean
}

export interface CloseItem {
  id: string
  label: string
  state: 'done' | 'todo' | 'you'
  note: string
  tick?: boolean
  blocking: boolean
}

export interface CloseChecklist {
  items: CloseItem[]
  ready: boolean
  ticketDone: boolean
}

export interface ClosingView extends CloseChecklist {
  ticket: string
  ticketState: { name: string; type: string } | null
  resolvedAt: string | null
}

const FLAG_NAME = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+){2,}\b/g
const REPAIR = /\b(repair|migration|migrate|backfill|data fix)/i

export const flagNamesIn = (texts: readonly string[]): string[] => [...new Set(texts.flatMap((text) => text.match(FLAG_NAME) ?? []))]

// Error codes and secrets look like flag names too; only a file that registers feature flags tells them apart.
const FLAG_FILE = /feature[-_]?flags?/i
const NOT_CODE = /\.md$|[._-]test\.[a-z]+$|_test\.go$|\.cytest\./i
export const isFlagFile = (path: string): boolean => FLAG_FILE.test(path) && !NOT_CODE.test(path)
export const registeredFlags = (found: Record<string, readonly string[]>): Record<string, boolean> => Object.fromEntries(Object.entries(found).map(([name, paths]) => [name, paths.some(isFlagFile)]))

export const repairPrs =(prs: readonly ClosePr[]): ClosePr[] => prs.filter((pr) => pr.merged && REPAIR.test(pr.title))

const list = (numbers: number[]) => numbers.map((number) => `#${number}`).join(', ')

export const closeChecklist = (facts: CloseFacts): CloseChecklist => {
  const open = facts.prs.filter((pr) => pr.open).map((pr) => pr.number)
  const merged = facts.prs.filter((pr) => pr.merged)
  const repairs = repairPrs(facts.prs)
  const fixes = merged.filter((pr) => !repairs.includes(pr))
  const untested = fixes.filter((pr) => !pr.devTested).map((pr) => pr.number)
  const ticked = (id: string) => facts.ticked.includes(id)
  const items: CloseItem[] = [
    {
      id: 'merged',
      label: 'All fix pull requests merged',
      state: open.length === 0 && merged.length > 0 ? 'done' : 'todo',
      note: open.length > 0 ? `${list(open)} still open` : merged.length > 0 ? list(merged.map((pr) => pr.number)) : 'Nothing merged yet',
      blocking: true,
    },
    {
      id: 'devtest',
      label: 'Dev test on demo passed',
      state: fixes.length > 0 && untested.length === 0 ? 'done' : 'todo',
      note: fixes.length === 0 ? 'No passed dev test on demo yet' : untested.length > 0 ? (untested.length === fixes.length ? 'No passed dev test on demo yet' : `Not yet for ${list(untested)}`) : 'Passed',
      blocking: true,
    },
    ...facts.flags.map((flag): CloseItem => {
      const id = `flag:${flag.name}`
      return flag.inCode
        ? { id, label: `Open the flag ${flag.name} in production`, state: ticked(id) ? 'done' : 'you', note: ticked(id) ? 'You said it is open' : 'The fix is in the code behind this flag: customers get it only once it is open. Your call', tick: true, blocking: true }
        : { id, label: `Flag ${flag.name}`, state: 'done', note: 'Named by the fix, but not in the code on master: nothing to open', blocking: false }
    }),
    ...repairs.map((pr): CloseItem => {
      const id = `repair:${pr.number}`
      return { id, label: `Run the data repair of #${pr.number}`, state: ticked(id) ? 'done' : 'you', note: ticked(id) ? 'You said it ran' : `${pr.title}. Tick it once it ran in production`, tick: true, blocking: true }
    }),
    { id: 'reply', label: 'Tell CS in the alert thread', state: facts.replySent ? 'done' : 'you', note: facts.replySent ? 'Sent' : 'Draft the reply, read it, then send it', blocking: false },
  ]
  return { items, ready: items.every((item) => !item.blocking || item.state === 'done'), ticketDone: facts.ticketState?.type === 'completed' }
}
