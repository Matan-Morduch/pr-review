import { describe, expect, it } from 'vitest'
import { orderTryFrom, orderTryView, triedSteps } from './orderTry'

const ANSWER =
  'Here it is.\n```json\n{"sections":[{"id":"a","parent":null,"tag":"logic","title":"POST /returns","what":"Entry","calledBy":[],"ranges":[{"path":"api.go","start":1,"end":9}]},{"id":"b","parent":"a","tag":"plumbing","title":"Ledger","what":"","calledBy":["a"],"ranges":[{"path":"ledger.go"}]}]}\n```'
const stored = { pr: 'anchor-g/mono#14738', runId: 'r1', key: 'order-try:anchor-g/mono#14738', startedAt: '2026-12-26T10:00:00Z', current: 4 }

describe('a try of unsaved ordering rules', () => {
  it('shows the steps of the answer with their depth, never applying them', () => {
    const view = orderTryView({ ...stored, result: { ok: true, text: ANSWER, at: '2026-12-26T10:03:00Z' } }, null)
    expect(view).toEqual({
      state: 'done',
      pr: 'anchor-g/mono#14738',
      startedAt: '2026-12-26T10:00:00Z',
      current: 4,
      steps: [
        { title: 'POST /returns', tag: 'logic', what: 'Entry', depth: 0, files: ['api.go:1-9'] },
        { title: 'Ledger', tag: 'plumbing', what: '', depth: 1, files: ['ledger.go'] },
      ],
    })
  })

  it('is running while its run runs, and reads a run that ended through a restart', () => {
    expect(orderTryView(stored, { id: 'r1', status: 'running', result: null }).state).toBe('running')
    expect(orderTryView(stored, { id: 'r1', status: 'done', result: ANSWER }).state).toBe('done')
  })

  it('says when the run is gone, failed or gave no order', () => {
    expect(orderTryView(stored, null)).toMatchObject({ state: 'failed', error: 'The try was lost when the app restarted. Try again.' })
    expect(orderTryView(stored, { id: 'other', status: 'running', result: null }).state).toBe('failed')
    expect(orderTryView(stored, { id: 'r1', status: 'error', result: 'ssh failed' })).toMatchObject({ state: 'failed', error: 'ssh failed' })
    expect(orderTryView({ ...stored, result: { ok: true, text: 'no json', at: 'x' } }, null)).toMatchObject({ state: 'failed', error: 'Claude did not end its reply with a valid JSON block.' })
    expect(orderTryView(null, null)).toEqual({ state: 'none' })
  })

  it('reads a broken file as no try', () => {
    expect(orderTryFrom({ pr: 3 })).toBeNull()
    expect(orderTryFrom({ ...stored, current: 'x', result: { ok: 'yes' } })).toEqual({ ...stored, current: null })
  })

  it('does not loop on a parent cycle', () => {
    const steps = triedSteps([
      { id: 'a', parent: 'b', title: 'A', calledBy: [], kind: 'code', defines: [], why: '', ranges: [] },
      { id: 'b', parent: 'a', title: 'B', calledBy: [], kind: 'code', defines: [], why: '', ranges: [] },
    ])
    expect(steps.map((step) => step.depth)).toEqual([1, 1])
  })
})
