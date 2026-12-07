import { describe, expect, it } from 'vitest'
import { deskKeyOf, ticketBugCandidates, ticketBugHref } from './desk'
import { inPageChange } from '../lib/urlParam'

const job = (change: Record<string, unknown>) => ({
  id: 'j1',
  ticket: 'ANCR-1',
  kind: 'fix',
  subject: 'ANCR-9',
  input: { bug: 'ANCR-9' },
  state: 'done' as const,
  createdAt: '2026-12-07T10:00:00Z',
  finishedAt: '2026-12-07T10:30:00Z',
  result: null,
  needsYou: false,
  summary: 'pull request #7 opened',
  ...change,
})

const titles = { 'ANCR-9': 'Negative bill breaks the hub' }

describe('bug tickets on the desk', () => {
  it('shows a running fix as working, under its project, with the ticket title', () => {
    expect(ticketBugCandidates([job({ state: 'running' })], new Set(), titles)).toEqual([
      {
        key: 'tbug:ANCR-9',
        kind: 'bug',
        project: 'ANCR-1',
        code: 'ANCR-9',
        title: 'Negative bill breaks the hub',
        href: '?project=ANCR-1&ticket=ANCR-9',
        state: 'working',
        note: 'Fixing',
        at: '2026-12-07T10:00:00Z',
      },
    ])
  })

  it('asks for you when the latest run needs you, and files a dev test on demo under its bug', () => {
    const verify = job({ id: 'v', kind: 'verify', subject: '#7', input: { bugs: 'ANCR-9', pr: '7' }, needsYou: true, summary: 'NOT fixed on demo: still there' })
    const [only] = ticketBugCandidates([job({}), verify], new Set(), titles)
    expect([only.key, only.state, only.note, only.at]).toEqual(['tbug:ANCR-9', 'you', 'Dev test a fix on demo: NOT fixed on demo: still there', '2026-12-07T10:30:00Z'])
  })

  it('keeps a finished run that does not need you idle, and skips finished projects and other job kinds', () => {
    expect(ticketBugCandidates([job({})], new Set(), titles).map((row) => row.state)).toEqual(['idle'])
    expect(ticketBugCandidates([job({})], new Set(['ANCR-1']), titles)).toEqual([])
    expect(ticketBugCandidates([job({ kind: 'devtest', subject: 'ANCR-1' })], new Set(), titles)).toEqual([])
  })

  it('opens the bug sheet in place and knows which desk item it is', () => {
    expect(ticketBugHref('ANCR-1', 'ANCR-9')).toBe('?project=ANCR-1&ticket=ANCR-9')
    expect(deskKeyOf('?project=ANCR-1&ticket=ANCR-9')).toBe('tbug:ANCR-9')
    expect(inPageChange('?project=ANCR-1', '?project=ANCR-1&ticket=ANCR-9')).toEqual({ bug: null, improvement: null, orchestrator: null, ticket: 'ANCR-9' })
  })
})
