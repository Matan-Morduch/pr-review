import { describe, expect, it } from 'vitest'
import type { Backup } from '../backup'
import { chosen, comesBack, type MovePlan, partOf, staysBehind } from './move'

const backup = (over: Partial<Backup> = {}): Backup => ({ ref: 'refs/pr-review-wip/pr-7/s', repo: 'a/b', machine: 'homebox', worktree: '/w', branch: 'feat', base: 'x', sha: 'y', tree: 't', files: 3, skipped: ['.env'], session: 's', at: '10:12', changedAt: '10:02', ...over })
const base = { id: 'pr:a/b#7', group: 'feature:ANCR-1', what: '#7 Return', branch: 'feat' }
const clock = (at: string) => at
const plan = (parts = [partOf(base, backup(), true)], sessions: string[] = []): MovePlan => ({ from: { id: 'homebox', name: 'homebox', down: true, since: null, detail: '' }, title: '', targets: [], groups: [{ id: 'feature:ANCR-1', title: 'ANCR-1' }, { id: 'feature:ANCR-2', title: 'ANCR-2' }], parts, sessions, running: 0, state: null })

describe('what a move restores', () => {
  it.each([
    [backup(), true, 'The branch and 3 unfinished files, as of 10:12'],
    [backup({ files: 1 }), true, 'The branch and 1 unfinished file, as of 10:12'],
    [backup({ files: 0 }), true, 'The branch with every commit, as of 10:12'],
    [backup({ sha: null }), true, 'The pushed branch. Everything was on GitHub at 10:12'],
    [null, true, 'The pushed branch. There is no backup, so work that was not pushed is not in it'],
    [null, false, 'Nothing was pushed or backed up. Claude starts this part again from master.'],
  ])('%#', (kept, isPushed, text) => expect(comesBack(partOf(base, kept, isPushed), clock)).toBe(text))
})

describe('what stays behind', () => {
  it('names the time of the oldest backup, the files never copied and the conversations', () => {
    const lines = staysBehind(plan([partOf(base, backup(), true), partOf({ ...base, id: 'b' }, backup({ at: '09:40', skipped: [] }), true), partOf({ ...base, id: 'c' }, null, true)], ['ancr-1-s4']), clock)
    expect(lines[0]).toBe('Work newer than the last backups (the oldest is from 09:40).')
    expect(lines[1]).toBe('Work that was not pushed of the one without a backup.')
    expect(lines[2]).toBe('Files the app never copies: .env.')
    expect(lines[4]).toContain('ancr-1-s4')
    expect(lines.at(-1)).toContain('Nothing is deleted on homebox')
  })
  it('follows what you picked', () => {
    expect(chosen(plan(), new Set(['feature:ANCR-2']))).toMatchObject({ groups: [{ id: 'feature:ANCR-2' }], parts: [] })
  })
})
