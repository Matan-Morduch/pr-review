import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appMode, createTimers, mayRun } from '../../server/timers.ts'

const spec = (over: Partial<Parameters<ReturnType<typeof createTimers>['register']>[0]> = {}) => ({ name: 'jobs', label: 'Jobs', everyMs: 1000, safety: 'outward' as const, run: () => undefined, ...over })

describe('which timers may run', () => {
  it('runs everything live, only harmless ones in a sandbox or on a scratch data folder, nothing in tests', () => {
    expect(appMode({})).toBe('live')
    expect(appMode({ PR_REVIEW_SANDBOX: '/tmp/x' })).toBe('sandbox')
    expect(appMode({ PR_REVIEW_DATA_DIR: '/tmp/x' })).toBe('sandbox')
    expect(appMode({ VITEST: 'true' })).toBe('test')
    expect(mayRun('outward', 'live', {})).toBe(true)
    expect(mayRun('outward', 'sandbox', {})).toBe(false)
    expect(mayRun('harmless', 'sandbox', {})).toBe(true)
    expect(mayRun('harmless', 'test', {})).toBe(false)
  })

  it('has one switch that stops all', () => {
    expect(mayRun('harmless', 'live', { PR_REVIEW_TIMERS: 'off' })).toBe(false)
  })
})

describe('the timer guard', () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-13T10:00:00Z') }))
  afterEach(() => void vi.useRealTimers())

  it('does not tick before the app serves', async () => {
    let ticks = 0
    const timers = createTimers({})
    timers.register(spec({ run: () => (ticks += 1) }))
    await vi.advanceTimersByTimeAsync(5000)
    expect(ticks).toBe(0)
    timers.startAll()
    await vi.advanceTimersByTimeAsync(2500)
    expect(ticks).toBe(2)
    timers.stopAll()
    await vi.advanceTimersByTimeAsync(5000)
    expect(ticks).toBe(2)
  })

  it('remembers the last and next tick', async () => {
    const timers = createTimers({})
    timers.register(spec())
    timers.startAll()
    expect(timers.states()[0]).toMatchObject({ running: true, lastAt: null, nextAt: '2026-12-13T10:00:01.000Z' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(timers.states()[0]).toMatchObject({ lastAt: '2026-12-13T10:00:01.000Z', nextAt: '2026-12-13T10:00:02.000Z', error: null })
  })

  it('keeps ticking after a failure and says what failed', async () => {
    const quiet = console.error
    console.error = () => undefined
    let ticks = 0
    const timers = createTimers({})
    timers.register(
      spec({
        run: () => {
          ticks += 1
          if (ticks === 1) throw new Error('no network')
        },
      }),
    )
    timers.startAll()
    await vi.advanceTimersByTimeAsync(1000)
    expect(timers.states()[0]?.error).toBe('no network')
    await vi.advanceTimersByTimeAsync(1000)
    expect(timers.states()[0]?.error).toBeNull()
    console.error = quiet
  })

  it('replaces a timer registered again instead of running it twice', async () => {
    const ticks: string[] = []
    const timers = createTimers({})
    timers.register(spec({ run: () => ticks.push('old') }))
    timers.startAll()
    timers.register(spec({ run: () => ticks.push('new') }))
    await vi.advanceTimersByTimeAsync(1000)
    expect(ticks).toEqual(['new'])
    expect(timers.states()).toHaveLength(1)
  })
})
