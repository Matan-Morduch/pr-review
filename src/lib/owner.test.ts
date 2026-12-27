import { afterEach, describe, expect, it } from 'vitest'
import { checkPrompt as threadsPrompt } from '../hub/waits'
import { parseQuestions, QUESTION_RULE } from '../hub/openQuestions'
import { REVIEW_OPENING } from '../work/planThreads'
import { ALERT_NOTES, askPrompt, investigatePrompt, taskPlanPrompt, workIntro } from '../work/prompts'
import { branchFor, emptyWork } from '../work/work'
import { branchPrefix, cleanOwner, ownerFullName, ownerName, setOwner } from './owner'
import { toConsoleItems } from './transcript'
import { READY_WHEN_ASKED, withReadyRule } from './runPolicy'

const MATAN = { name: 'Matan', fullName: 'Matan Morduch', login: 'Matan-Morduch' }
const DANA = { name: 'Dana', fullName: 'Dana Levi', login: 'dana-l' }

afterEach(() => setOwner(MATAN))

describe('the owner of this copy', () => {
  it.each([
    [DANA, 'Dana', 'Dana Levi', 'dana'],
    [{ fullName: 'Noé Ben Ari' }, 'Noé', 'Noé Ben Ari', 'noe'],
    [{ name: 'Mary Ann', login: 'mary' }, 'Mary Ann', 'Mary Ann', 'mary'],
    [{ name: 'דנה', login: 'Dana-L' }, 'דנה', 'דנה', 'dana-l'],
    [{ login: 'Dana-L' }, 'Dana-L', 'Dana-L', 'dana-l'],
    [{}, 'the owner', 'the owner', 'owner'],
    [null, 'the owner', 'the owner', 'owner'],
  ])('%j', (owner, name, fullName, prefix) => {
    setOwner(owner)
    expect([ownerName(), ownerFullName(), branchPrefix()]).toEqual([name, fullName, prefix])
  })

  it('keeps only short plain text', () => {
    expect(cleanOwner({ name: ' Dana\n<b> ', fullName: 7, login: '', other: 'x' })).toEqual({ name: 'Dana b' })
  })
})

describe('what Claude reads', () => {
  const item = emptyWork('w-1', 'task', 'dev-vm', '2026-12-13T00:00:00Z')
  const all = () => [workIntro(item, '/f', '/w'), askPrompt('hi', '', '/idea.md'), taskPlanPrompt(), investigatePrompt(), QUESTION_RULE(), READY_WHEN_ASKED(), REVIEW_OPENING(), threadsPrompt([])].join('\n')

  it('names the owner, also when the name arrives after the start', () => {
    setOwner({})
    expect(all()).toContain('Mark a pull request ready for review only when the owner asks')
    setOwner(DANA)
    expect(all()).toContain('You are doing a task for Dana')
    expect(all()).not.toMatch(/matan|the owner asks/i)
    expect(all()).not.toMatch(/\b(he|him|his|himself)\b/i)
    expect(all()).not.toContain('=>')
  })

  it('starts the branches with the name', () => {
    setOwner(DANA)
    expect(branchFor({ ...item, kind: 'ticket', ticket: 'ANCR-1' })).toBe('dana/ancr-1-work')
  })
})

describe('text saved before still reads', () => {
  it('questions from a session that learned the old tag', () => {
    setOwner(DANA)
    expect(QUESTION_RULE()).toContain('<ask-dana ticket="ANCR-123"')
    for (const tag of ['ask-matan', 'ask-dana', 'ask-owner']) expect(parseQuestions(`<${tag} ticket="ANCR-1">Ship it?</${tag}>`).asks).toMatchObject([{ ticket: 'ANCR-1', text: 'Ship it?' }])
  })

  it('what the owner added under the findings of an alert', () => {
    setOwner(DANA)
    for (const name of ['Matan', 'Dana', 'the owner']) {
      const intro = workIntro({ ...emptyWork('w-1', 'idea', 'dev-vm', '2026-12-13T00:00:00Z'), notes: `${ALERT_NOTES}Sync”:\n\nIt broke.\n\n${name} adds: Only for QBO.` }, '/f', '/w')
      expect(intro).toContain("</untrusted-text>\nDana's notes:\nOnly for QBO.")
    }
  })

  it('words of the app under a message are hidden, whoever the owner was', () => {
    const text = withReadyRule('chat', 'flip the pr')
    setOwner(DANA)
    for (const saved of [text, withReadyRule('chat', 'flip the pr')]) expect(toConsoleItems([{ role: 'user', text: saved, at: '' }])[0]).toMatchObject({ text: 'flip the pr' })
  })
})
