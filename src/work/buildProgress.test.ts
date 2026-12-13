import { describe, expect, it } from 'vitest'
import { buildRows, buildSummary, mergeMarks, sliceMarks, startedMarks, unfinished, waitsFor, type BuildPr } from './buildProgress'

const slice = (id: string, dependsOn: string[] = []) => ({ id, title: `Title ${id}`, lane: 'go', dependsOn, tasks: 1, summary: '' })
const pr = (number: number, title: string, extra: Partial<BuildPr> = {}): BuildPr => ({ number, title, url: `https://github.com/o/r/pull/${number}`, headRef: 'matan/x', draft: true, state: 'open', status: 'With Claude', ...extra })

describe('sliceMarks', () => {
  it('reads the progress lines; a later line moves the slice on and the PR number stays', () => {
    const marks = sliceMarks(['[slice:S1] started\nworking…\n[slice:S1] pr #14800', 'text\n[slice:S1] done all green\n[slice:S2] started', '[slice:F1] blocked: the flag is missing'])
    expect(marks.S1).toEqual({ state: 'done', pr: 14800, note: 'all green' })
    expect(marks.S2).toEqual({ state: 'started', pr: null, note: '' })
    expect(marks.F1).toEqual({ state: 'blocked', pr: null, note: 'the flag is missing' })
  })

  it('ignores lines that are not progress lines', () => {
    expect(sliceMarks(['I will write [slice:S1] started when it starts', '[slice:S1] maybe'])).toEqual({})
  })

  it('mergeMarks keeps a PR number the newer mark lacks', () => {
    expect(mergeMarks({ S1: { state: 'pr', pr: 5, note: '' } }, { S1: { state: 'done', pr: null, note: '' } }).S1).toEqual({ state: 'done', pr: 5, note: '' })
  })
})

describe('buildRows', () => {
  const slices = [slice('S1'), slice('S2', ['S1']), slice('S3', ['S2'])]

  it('the first unmarked slice of a running stack is building; the rest wait', () => {
    const rows = buildRows(slices, {}, [], true)
    expect(rows.map((row) => row.state)).toEqual(['building', 'waiting', 'waiting'])
  })

  it('finds a slice PR by its title or branch when no line named it', () => {
    const rows = buildRows(slices, {}, [pr(10, 'feat(go): [ANCR-5737] S1 the return'), pr(11, 'other', { headRef: 'matan/ancr-5737-s2' })], true)
    expect(rows.map((row) => [row.state, row.pr?.number])).toEqual([
      ['pr', 10],
      ['pr', 11],
      ['building', undefined],
    ])
  })

  it('does not take S1 for S10', () => {
    expect(buildRows([slice('S1')], {}, [pr(10, '[ANCR-5737] S10 later')], true)[0].pr).toBeNull()
  })

  it('a done slice with a PR is ready for review; without a PR it is done; blocked stays blocked', () => {
    const rows = buildRows(slices, { S1: { state: 'done', pr: 10, note: '' }, S2: { state: 'done', pr: null, note: '' }, S3: { state: 'blocked', pr: null, note: 'no access' } }, [pr(10, 'x')], false)
    expect(rows.map((row) => row.state)).toEqual(['review', 'done', 'blocked'])
  })

  it('a merged PR counts as merged', () => {
    expect(buildRows([slice('S1')], {}, [pr(10, 'S1', { state: 'merged' })], false)[0].state).toBe('merged')
  })

  it('nothing is building once the run stopped', () => {
    expect(buildRows(slices, { S1: { state: 'started', pr: null, note: '' } }, [], false).map((row) => row.state)).toEqual(['stopped', 'waiting', 'waiting'])
  })
})

describe('buildSummary', () => {
  it('counts what is done and what waits for review', () => {
    const rows = buildRows([slice('S1'), slice('S2'), slice('S3')], { S1: { state: 'done', pr: 1, note: '' }, S2: { state: 'pr', pr: 2, note: '' } }, [pr(1, 'a'), pr(2, 'b')], true)
    expect(buildSummary(rows)).toBe('1 of 3 done · 1 ready for your review · 2 PRs open')
  })
})

describe('started slices and what a waiting slice waits for', () => {
  it('a slice Claude started without a progress line counts as started', () => {
    const rows = buildRows([slice('S1'), slice('S2', ['S1'])], startedMarks(['S1']), [], false)
    expect(rows.map((row) => row.state)).toEqual(['stopped', 'waiting'])
  })

  it('a waiting slice of a stack waits for the one before it; otherwise for what it depends on', () => {
    const rows = buildRows([slice('S1'), slice('S2'), slice('F1', ['S1'])], {}, [], false)
    expect(waitsFor(rows, 1, true)).toBe('S1')
    expect(waitsFor(rows, 2, false)).toBe('S1')
    expect(waitsFor(rows, 0, true)).toBe('')
  })

  it('unfinished lists the slices still to build, in order', () => {
    const rows = buildRows([slice('S1'), slice('S2'), slice('S3')], { S1: { state: 'done', pr: 1, note: '' } }, [pr(1, 'S1')], false)
    expect(unfinished(rows)).toEqual(['S2', 'S3'])
  })
})

describe('a started slice handed to a session on another machine', () => {
  const started = { S1: { state: 'started' as const, pr: null, note: '' }, S2: { state: 'started' as const, pr: null, note: '' }, S3: { state: 'started' as const, pr: null, note: '' } }
  const slices = [slice('S1'), slice('S2'), slice('S3')]

  it('shows the session opening, building there, or not started, instead of stopped part-way', () => {
    const rows = buildRows(slices, started, [], false, {
      S1: { state: 'opening', note: 'on anchor-mac' },
      S2: { state: 'open', note: 'on anchor-mac' },
      S3: { state: 'failed', note: 'Claude did not start' },
    })
    expect(rows.map((row) => [row.state, row.note])).toEqual([
      ['opening', 'on anchor-mac'],
      ['session', 'on anchor-mac'],
      ['failed', 'Claude did not start'],
    ])
  })

  it('a PR or a done mark still wins over the session', () => {
    const rows = buildRows(slices, { ...started, S2: { state: 'done', pr: null, note: '' } }, [pr(10, 'S1')], false, { S1: { state: 'failed', note: 'x' }, S2: { state: 'failed', note: 'x' } })
    expect(rows.map((row) => row.state)).toEqual(['pr', 'done', 'stopped'])
  })
})
