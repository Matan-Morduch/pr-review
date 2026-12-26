import { describe, expect, it } from 'vitest'
import { chosen, comesBack, type MovePart, type MovePlan, staysBehind } from './move'

const part = (over: Partial<MovePart> = {}): MovePart => ({ id: 'pr:a/b#7', group: 'feature:ANCR-1', what: '#7 Return', branch: 'feat', isPushed: true, ...over })
const plan = (parts = [part()], sessions: string[] = []): MovePlan => ({ from: { id: 'homebox', name: 'homebox', down: true, since: null, detail: '' }, title: '', targets: [], groups: [{ id: 'feature:ANCR-1', title: 'ANCR-1' }, { id: 'feature:ANCR-2', title: 'ANCR-2' }], parts, sessions, running: 0, state: null })

describe('what a move brings along', () => {
  it.each([
    [part(), 'The branch as it is on GitHub. Claude does again what was not pushed.'],
    [part({ id: 'work:w-1', isPushed: false }), 'Nothing was pushed. Claude does this part again, starting from master.'],
    [part({ id: 'session:ancr-1-s4', isPushed: false }), 'Nothing was pushed. Ask Claude to build this part again.'],
    [part({ isPushed: null }), 'GitHub could not be asked what was pushed. Nothing is moved until it answers.'],
  ])('%#', (given, text) => expect(comesBack(given)).toBe(text))
})

describe('what stays behind', () => {
  it('says that what was not pushed is redone, and that waiting keeps it', () => {
    const lines = staysBehind(plan([part()], ['ancr-1-s4']))
    expect(lines[0]).toBe('Everything that was not pushed to GitHub. Claude does it again on the new machine. If you want to keep it, wait until homebox is back.')
    expect(lines[2]).toContain('ancr-1-s4')
    expect(lines.at(-1)).toContain('Nothing is deleted on homebox')
  })
  it('says nothing about files when there are none', () => {
    expect(staysBehind(plan([])).join(' ')).not.toContain('not pushed')
  })
  it('follows what you picked', () => {
    expect(chosen(plan(), new Set(['feature:ANCR-2']))).toMatchObject({ groups: [{ id: 'feature:ANCR-2' }], parts: [] })
  })
})
