import { describe, expect, it } from 'vitest'
import { FEATURE_NOTES, launchPrompt, SLICE_STAGES, takeoverPrompt, withFeatureNotes } from './prompts'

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

  it('every slice is converged, gap-reviewed and polished by fresh agents before its draft pull request', () => {
    for (const mode of ['stacked', 'subagents'] as const) {
      const text = launchPrompt([slice('S1')], mode, 2, 'ANCR-5737')
      expect(text).toContain(SLICE_STAGES())
      expect(text).not.toContain('one fresh subagent per slice')
    }
    expect(SLICE_STAGES()).toContain('invokes the polishing-a-branch skill and runs it in full')
    expect(SLICE_STAGES()).toContain('only the polish agent opens the slice\'s draft pull request')
    expect(SLICE_STAGES()).toContain('never do a review yourself in place of one')
    expect(launchPrompt([slice('S1')], 'stacked', 2, 'ANCR-5737')).toContain('"[slice:ID] done" when it is polished')
    expect(launchPrompt([slice('S1')], 'herdr', 2, 'ANCR-5737')).toContain('polishing-a-branch skill in full before it opens its draft pull request')
  })

  it('stacked over machines: the lead may hand slices to herdr sessions, keeps one straight stack and ends its answer to open them', () => {
    const text = launchPrompt([slice('S1'), slice('S2', ['S1']), slice('F1', ['S1'])], 'stacked', 3, 'ANCR-5737', [], true)
    expect(text).toContain('spread over the machines')
    expect(text).toContain('S1 (Title S1) → S2 (Title S2) → F1 (Title F1)')
    expect(text).toContain('What each slice needs: S2 on S1; F1 on S1.')
    expect(text).toContain('based on the branch of the slice before it')
    expect(text).toContain('At most 3 slices in progress at a time')
    expect(text).toContain('ancr-5737-<slice id in lower case>')
    expect(text).toContain(SLICE_STAGES())
    expect(text).toContain('Sessions open only when your answer ends')
    expect(text).toContain('rebase a session\'s branch only after its draft pull request is open')
    expect(text).toContain('Never merge')
    expect(text).not.toContain('End it only when every slice is done')
    expect(text).toContain('"blocked": ""')
  })

  it('a continued stack checks what was already done first', () => {
    const text = launchPrompt([slice('S1'), slice('S2', ['S1'])], 'stacked', 2, 'ANCR-5737', ['S1'])
    expect(text).toContain('S1 was already started')
    expect(text).toContain('keep the work already there')
  })

  it('subagents keep the parallel limit; herdr opens every slice the app counted room for', () => {
    expect(launchPrompt([slice('S1')], 'herdr', 3, 'ANCR-1')).toContain('do not hold any back')
    expect(launchPrompt([slice('S1')], 'subagents', 3, 'ANCR-1')).toContain('At most 3 at a time')
    expect(launchPrompt([slice('S1')], 'subagents', 3, 'ANCR-1')).toContain('[slice:ID] started')
    expect(launchPrompt([slice('S1')], 'herdr', 3, 'ANCR-1')).not.toContain('[slice:ID]')
  })
})

describe('feature notes', () => {
  it('the plan, split and build steps ask the lead to keep feature-notes.md', () => {
    expect(withFeatureNotes('plan', 'Step: plan.')).toBe(`Step: plan.\n\n${FEATURE_NOTES}`)
    expect(withFeatureNotes('launch', 'Step: build.')).toContain('feature-notes.md')
    expect(withFeatureNotes('understand', 'Step: understand.')).toBe('Step: understand.')
  })

  it('a fresh lead reads the notes first, and the notes win over the spec', () => {
    const text = takeoverPrompt('ANCR-5737', 'go/specs/042-adhoc-return')
    expect(text).toContain('read go/specs/042-adhoc-return/feature-notes.md, then spec.md')
    expect(text).toContain('where it and the spec differ, the notes win')
    expect(text).not.toContain('decided so far')
  })

  it('a fresh lead gets what was decided, before the message', () => {
    const text = takeoverPrompt('ANCR-5737', 'go/specs/042-adhoc-return', 'What was decided so far:\n- Round down.')
    expect(text.indexOf('- Round down.')).toBeGreaterThan(text.indexOf('feature-notes.md'))
    expect(text.indexOf('- Round down.')).toBeLessThan(text.indexOf('Then answer the message below.'))
  })
})
