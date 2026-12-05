import { describe, expect, it } from 'vitest'
import { continueCommand, CUT_OFF_BY_RESTART, detachedStartCommand, MAX_CONTINUES, reattachCommand } from '../../server/remoteRun.ts'

describe('runs on a machine', () => {
  it('a start records what is needed to continue after a restart of the machine', () => {
    const start = detachedStartCommand('run-1', '/home/me/repo', 'claude -p --resume abc')
    expect(start).toContain('> "$out.run"')
    expect(start).toContain('> "$out.boot"')
  })

  it('a reattach reports a run that the machine restarted under, and only for runs that recorded their boot', () => {
    const reattach = reattachCommand('run-1', 12)
    expect(reattach).toContain(`exit ${CUT_OFF_BY_RESTART}`)
    expect(reattach).toContain('[ ! -f "$out.exit" ] && [ -f "$out.boot" ]')
    expect(reattach).toContain('tail -n +13 -f')
  })

  it('a continue appends to the same output, gives Claude the task again, and stops after the limit', () => {
    const again = continueCommand('run-1', 12)
    expect(again).toContain('>> "$out.jsonl"')
    expect(again).toContain('cat "$out.prompt"')
    expect(again).toContain(`-lt ${MAX_CONTINUES}`)
    expect(again).toContain('tail -n +13 -f')
  })
})
