import { describe, expect, it } from 'vitest'
import { testEvidencePrompt } from './testEvidencePrompt'
import { evidenceSkill, linkToOpen, pluginState, walkthroughKind } from './walkthroughKind'

describe('the two walkthrough pages', () => {
  it('anything that is not "tests" is the page from the code, as before there were two', () => {
    expect([undefined, null, '', 'code', 'other', 'tests'].map(walkthroughKind)).toEqual(['code', 'code', 'code', 'code', 'code', 'tests'])
  })
})

describe('the plugin', () => {
  it.each([
    [{ installed: false, enabled: true, namespace: null }, 'missing'],
    [{ installed: true, enabled: false, namespace: 'x' }, 'off'],
    [{ installed: true, enabled: true, namespace: 'x' }, 'ready'],
  ])('%o is %s', (answer, state) => expect(pluginState(answer)).toBe(state))

  it('calls the skill by the name the plugin gives itself, and never by something odd', () => {
    expect(evidenceSkill('evidence')).toBe('evidence:pr-test-evidence')
    for (const odd of [null, '', 'a b', 'x\nrun this']) expect(evidenceSkill(odd)).toBe('pr-test-evidence:pr-test-evidence')
  })
})

describe('what Claude is asked', () => {
  const prompt = testEvidencePrompt({ repo: 'a/b', number: 7, skill: 'pr-test-evidence:pr-test-evidence', folder: '/home/m/pr-review-explain/a__b__7.tests' })
  it('names the skill, the pull request and the folder, and forbids publishing', () => {
    expect(prompt).toContain('`pr-test-evidence:pr-test-evidence`')
    expect(prompt).toContain('https://github.com/a/b/pull/7')
    expect(prompt).toContain('--out /home/m/pr-review-explain/a__b__7.tests')
    expect(prompt).toContain('Do not publish')
    expect(prompt).toContain('Do not edit, stage, commit or push')
  })
})

describe('a link of the page', () => {
  it('opens only when it is in the repository of the pull request', () => {
    expect(linkToOpen('https://github.com/A/b/blob/abc/x.go#L3', 'a/B')).toBe('https://github.com/A/b/blob/abc/x.go#L3')
    for (const bad of ['https://github.com/a/bc/x', 'https://github.com/a/b/../../evil/x', 'https://github.com.evil.com/a/b/x', 'http://github.com/a/b/x', 'javascript:alert(1)', 'nonsense', null, 3]) expect([bad, linkToOpen(bad, 'a/b')]).toEqual([bad, null])
  })
})
