import { describe, expect, it } from 'vitest'
import { aliveLine, latestUpdate, STUCK_MS } from './runStatus'

const START = Date.parse('2026-12-15T10:00:00Z')
const iso = (ms: number) => new Date(START + ms).toISOString()
const MIN = 60_000

describe('how alive a run looks', () => {
  const running = { state: 'running' as const, startedAt: iso(0), finishedAt: null }

  it('says how long it runs and when it last did something', () => {
    expect(aliveLine(START + 44 * MIN, running, iso(44 * MIN - 20_000))).toEqual({ text: 'Working for 44 min · last did something 20 s ago', stuck: false })
  })

  it('counts from the start while nothing happened yet', () => {
    expect(aliveLine(START + 2 * MIN, running, null)).toEqual({ text: 'Working for 2 min · last did something 2 min ago', stuck: false })
  })

  it('says plainly when it looks stuck', () => {
    expect(aliveLine(START + 60 * MIN, running, iso(60 * MIN - STUCK_MS))).toEqual({ text: 'Working for 1 h · looks stuck: nothing happened for 15 min', stuck: true })
    expect(aliveLine(START + 60 * MIN, running, iso(60 * MIN - STUCK_MS + 1000)).stuck).toBe(false)
  })

  it('says how long an ended run took, and that a queued one waits', () => {
    expect(aliveLine(START + 99 * MIN, { state: 'done', startedAt: iso(0), finishedAt: iso(30 * MIN) }, iso(30 * MIN))).toEqual({ text: 'Worked for 30 min', stuck: false })
    expect(aliveLine(START, { state: 'queued', startedAt: null, finishedAt: null }, null)).toEqual({ text: 'Waiting for its turn', stuck: false })
  })
})

describe('the latest update of a run', () => {
  it('is the last line Claude wrote, without step marks and never a tool command', () => {
    const events = [
      { t: 'text' as const, text: 'Reading the spec.' },
      { t: 'text' as const, text: 'Plan written: 9 cases.\n[step:plan] 9 cases' },
      { t: 'tool' as const, text: 'Bash cd ~/repos/pw && npx playwright test' },
    ]
    expect(latestUpdate(events)).toBe('9 cases')
    expect(latestUpdate([{ t: 'text', text: 'Waiting for CI run 2.\n\n' }])).toBe('Waiting for CI run 2.')
    expect(latestUpdate([{ t: 'text', text: 'Writing the report.' }, { t: 'text', text: '{"passed": 9, "failed": 0}' }])).toBe('Writing the report.')
  })

  it('is empty before Claude wrote anything', () => {
    expect(latestUpdate([{ t: 'tool', text: 'Read /a/b.ts' }])).toBe('')
  })
})
