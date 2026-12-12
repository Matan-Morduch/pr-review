import { describe, expect, it } from 'vitest'
import { launchPrompt } from './prompts'

const slice = (id: string, dependsOn: string[] = []) => ({ id, title: `Title ${id}`, lane: 'go', dependsOn, tasks: 1, summary: '' })

describe('launchPrompt', () => {
  it('stacked: one pull request per slice, each based on the one before, in the given order', () => {
    const text = launchPrompt([slice('S1'), slice('S2', ['S1']), slice('F1', ['S2'])], 'stacked', 2, 'ANCR-5737')
    expect(text).toContain('S1 (Title S1) → S2 (Title S2) → F1 (Title F1)')
    expect(text).toContain('stack of draft pull requests')
    expect(text).toContain('based on the branch of the slice before it')
    expect(text).toContain('orchestrating-speckit-subagents')
    expect(text).toContain('Never merge')
    expect(text).not.toContain('At most')
    expect(text).toContain('[slice:ID] pr #NUMBER')
    expect(text).toContain('in the foreground')
    expect(text).toContain('Do not end your answer while a slice is still being built')
    expect(text).not.toContain('already started')
    expect(text).toContain('"blocked": ""')
  })

  it('a continued stack checks what was already done first', () => {
    const text = launchPrompt([slice('S1'), slice('S2', ['S1'])], 'stacked', 2, 'ANCR-5737', ['S1'])
    expect(text).toContain('S1 was already started')
    expect(text).toContain('keep the work already there')
  })

  it('herdr and subagents keep the parallel limit', () => {
    expect(launchPrompt([slice('S1')], 'herdr', 3, 'ANCR-1')).toContain('At most 3 at a time')
    expect(launchPrompt([slice('S1')], 'subagents', 3, 'ANCR-1')).toContain('[slice:ID] started')
    expect(launchPrompt([slice('S1')], 'herdr', 3, 'ANCR-1')).not.toContain('[slice:ID]')
  })
})
