import { describe, expect, it } from 'vitest'
import { fixPrompt, parseFixAnswer } from './mergeDecision'
import { answerHint, decisionOf, hookCommitMessage, hookCommitRefusal, lastJson, noteOf, toolingHint, type HookDecision, type QuestionDecision } from './mergeDecisions'

const SHA = (letter: string) => letter.repeat(40)
const question = {
  result: 'stopped',
  logicChanged: false,
  summary: 'Master falls back to the default card; this PR throws.',
  question: {
    summary: 'Keep the throw, or take master’s fallback?',
    conflicts: [{ file: 'billing/pay.go', base: 'falls back to the default card when a method is missing', pr: 'throws MissingMethod instead' }],
    options: [
      { id: 'A', label: 'Keep this PR’s throw', detail: 'Master’s fallback goes away for this path.' },
      { id: 'B', label: 'Take master’s fallback', detail: 'Drop the throw and its test.' },
    ],
    recommended: 'A',
    why: 'The ticket asks for the throw.',
  },
}
const hook = {
  result: 'hook-blocked',
  logicChanged: false,
  summary: 'Conflicts resolved, build and tests passed; lint-staged fails before linting.',
  hook: 'commit-msg: lint-staged',
  failure: "error: '.claude/skills/a/SKILL.md' is beyond a symbolic link\nfatal: Unable to process path .claude/skills/a/SKILL.md",
  paths: ['.claude/skills/a/SKILL.md'],
  tried: 'yarn install, ran the hook again',
  tree: SHA('c'),
  head: SHA('a'),
  base: SHA('b'),
}
const line = (value: unknown) => `I did things.\n${JSON.stringify(value)}`

describe('reading Claude’s answer when it carries a question or a hook report', () => {
  it('reads the last JSON line even when it has nested objects, and the old flat form still works', () => {
    expect(lastJson(line(question), 'result')).toMatchObject({ result: 'stopped', question: { recommended: 'A' } })
    expect(lastJson('```json\n{"result": "pushed", "logicChanged": false, "summary": "ok"}\n```', 'result')).toMatchObject({ result: 'pushed' })
    expect(lastJson('no json here', 'result')).toBeNull()
    expect(parseFixAnswer(line(question))).toEqual({ result: 'stopped', logicChanged: false, summary: question.summary })
    expect(parseFixAnswer(line(hook))?.result).toBe('hook-blocked')
  })

  it('makes a question with options and Claude’s recommendation', () => {
    const decision = decisionOf(line(question), 'master') as QuestionDecision
    expect(decision).toEqual({ kind: 'question', summary: question.question.summary, conflicts: question.question.conflicts, options: question.question.options, recommended: 'A', why: 'The ticket asks for the throw.', baseRef: 'master' })
  })

  it('drops a question without at least two usable options, and a recommendation that names no option', () => {
    expect(decisionOf(line({ ...question, question: { ...question.question, options: [question.question.options[0]] } }), 'master')).toBeNull()
    expect((decisionOf(line({ ...question, question: { ...question.question, recommended: 'Z' } }), 'master') as QuestionDecision).recommended).toBeNull()
    expect(decisionOf(line({ result: 'stopped', logicChanged: false, summary: 'x' }), 'master')).toBeNull()
  })

  it('makes a hook report with what failed, on which files, and the merge Claude prepared', () => {
    expect(decisionOf(line(hook), 'master')).toEqual({ kind: 'hook', summary: hook.summary, hook: hook.hook, failure: hook.failure, paths: hook.paths, tried: hook.tried, tree: SHA('c'), head: SHA('a'), base: SHA('b'), baseRef: 'master', offer: null })
  })
})

describe('when the app may offer to commit the merge past the hook', () => {
  const decision = decisionOf(line(hook), 'master') as HookDecision
  it('offers it for a hook that fails on files the merge brings in unchanged', () => {
    expect(hookCommitRefusal(decision)).toBeNull()
  })
  it('never for the repository’s external-api hook hints: they have a documented fix', () => {
    expect(hookCommitRefusal({ ...decision, failure: '[external-api] Swagger regen produced a 4200-line diff (threshold: 2000).' })).toMatch(/documented fix/)
    expect(hookCommitRefusal({ ...decision, failure: "[external-api] 'yarn update-docs' failed. Run it manually" })).toMatch(/documented fix/)
  })
  it('never without the failing files or the exact merge Claude prepared', () => {
    expect(hookCommitRefusal({ ...decision, paths: [] })).toMatch(/did not name the files/)
    expect(hookCommitRefusal({ ...decision, tree: 'abc' })).toMatch(/exactly/)
    expect(hookCommitRefusal({ ...decision, head: '' })).toMatch(/exactly/)
  })
  it('never for a path that could step outside the checkout', () => {
    expect(hookCommitRefusal({ ...decision, paths: ['../x'] })).toMatch(/file names/)
    expect(hookCommitRefusal({ ...decision, paths: ['-x'] })).toMatch(/file names/)
  })
  it('writes what was skipped and why into the merge commit', () => {
    const message = hookCommitMessage(decision, 'me/branch')
    expect(message).toMatch(/^Merge remote-tracking branch 'origin\/master' into me\/branch\n\n/)
    expect(message).toContain('without running the repository’s commit hooks')
    expect(message).toContain('commit-msg: lint-staged')
    expect(message).toContain('.claude/skills/a/SKILL.md')
  })
})

describe('what is sent back to Claude', () => {
  const asked = decisionOf(line(question), 'master') as QuestionDecision
  it('an option, with the note, says which option and what it means', () => {
    const hint = answerHint(asked, 'B', 'and keep the log line')
    expect(hint).toContain('Keep the throw, or take master’s fallback?')
    expect(hint).toContain('The reviewer chose B: Take master’s fallback. Drop the throw and its test.')
    expect(hint).toContain('and keep the log line')
  })
  it('only a note when no option was picked', () => {
    expect(answerHint(asked, null, 'Keep both')).toContain('The reviewer answers: Keep both')
  })
  it('Ask Claude to fix the tooling names the failure and keeps hooks on', () => {
    const hint = toolingHint(decisionOf(line(hook), 'master') as HookDecision, '')
    expect(hint).toContain('beyond a symbolic link')
    expect(hint).toContain('Never skip a hook')
  })
})

describe('the short line on the bar', () => {
  it('says what kind of decision waits', () => {
    expect(noteOf(decisionOf(line(question), 'master')!)).toBe('Claude needs your choice: Keep the throw, or take master’s fallback?')
    expect(noteOf(decisionOf(line(hook), 'master')!)).toBe('The code merge is fine; the commit hook (commit-msg: lint-staged) fails on files from master')
  })
})

describe('the merge prompt', () => {
  const prompt = fixPrompt({ number: 1, headRef: 'me/x', baseRef: 'master' }, 'conflicts')
  it('asks a real question with options for a logic conflict', () => {
    expect(prompt).toContain('"question"')
    expect(prompt).toContain('"recommended"')
  })
  it('makes Claude try the normal fix for a failing hook first, never skip it, and report the prepared merge', () => {
    expect(prompt).toContain('hook-blocked')
    expect(prompt).toContain('git write-tree')
    expect(prompt).toContain('never `--no-verify`')
    expect(prompt).toContain('yarn install')
  })
})
