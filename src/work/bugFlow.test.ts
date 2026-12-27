import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { BUG_SKILLS } from '../hub/bugSkills'
import { jobPrompt } from '../hub/jobs'
import { fixPrompt, investigatePrompt } from './prompts'

const settings = { fullstack: null, slackChannel: null, readChannels: [], auto: true }
const job = (kind: 'fix' | 'investigate', input = {}) => jobPrompt({ ticket: 'SHOP-1', kind, input: { bug: 'SHOP-9', ...input } }, settings)
const inOrder = (text: string, words: readonly string[]) => {
  const places = words.map((word) => text.indexOf(word))
  expect(places).not.toContain(-1)
  expect(places).toEqual([...places].sort((left, right) => left - right))
}

describe('the fix of a bug ticket under a project', () => {
  it('goes through the three steps of the bug flow, in a folder named after the ticket', () => {
    inOrder(job('fix'), ['new git worktree', ...BUG_SKILLS, 'Open the pull request as a draft'])
    expect(job('fix')).toContain('.specify/bugs/shop-9/')
    expect(job('fix')).toContain('a failing test first')
  })

  it('assesses with what is known already, and keeps that marked as text of others', () => {
    inOrder(job('fix', { context: 'Rounding is wrong in fee.go' }), ['Rounding is wrong in fee.go', 'speckit-bug-assess'])
  })

  it('keeps the answer the app reads, and opens no pull request for what is not a bug', () => {
    for (const field of ['"prUrl"', '"branch"', '"worktree"', '"summary"', '"example"', '"tested"', '"media"']) expect(job('fix')).toContain(field)
    expect(job('fix')).toContain('leave "prUrl" empty')
  })

  it('looking into the bug still changes nothing', () => {
    expect(job('investigate')).not.toContain('speckit')
    expect(job('investigate')).toContain('Change nothing')
  })
})

describe('a machine without the skills', () => {
  it('follows the same steps, and never installs or stops for them', () => {
    for (const prompt of [job('fix'), fixPrompt('late-fee'), investigatePrompt()]) {
      expect(prompt).toMatch(/not on this machine/)
      expect(prompt).toContain('Install nothing and do not stop for it.')
    }
    expect(fixPrompt('late-fee')).toMatch(/failing test/)
  })

  it('never commits the notes of the flow', () => {
    for (const prompt of [job('fix'), fixPrompt('late-fee')]) expect(prompt).toContain('Do not commit the .specify/bugs folder.')
  })
})

describe('the skills the app brings', () => {
  const folder = path.resolve('skills/spec-kit')
  it('are the ones the prompts name, each a skill under its own name', () => {
    expect(readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()).toEqual([...BUG_SKILLS].sort())
    for (const name of BUG_SKILLS) {
      const text = readFileSync(path.join(folder, name, 'SKILL.md'), 'utf8')
      expect(text.startsWith(`---\nname: "${name}"\ndescription: "`)).toBe(true)
      expect(text).not.toContain('__SPECKIT_COMMAND')
    }
  })
})
