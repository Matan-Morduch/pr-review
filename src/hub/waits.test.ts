import { describe, expect, it } from 'vitest'
import { applyCheck, applyComments, checkPrompt, dueWaits, hiddenByWait, newWait, parseCheck, pingDraft, pingPrompt, stopWaiting, waitCandidates, waitAgain, waitNote, type Wait } from './waits'

const AT = '2026-12-09T12:00:00.000Z'
const THREAD = 'https://anchor-billing.slack.com/archives/C0601301CJV/p1796799962074019'
const wait = (change: Partial<Wait> = {}): Wait => ({ ...newWait('ANCR-9150', 'Support OK to run the migration', THREAD, 7, new Date(AT)), ...change })

describe('a wait on a ticket', () => {
  it('starts waiting for a week by default', () => {
    expect(newWait('ancr-9150', '  Support OK  ', THREAD, 7, new Date(AT))).toEqual({
      ticket: 'ANCR-9150',
      reason: 'Support OK',
      thread: THREAD,
      since: AT,
      until: '2026-12-16T12:00:00.000Z',
      state: 'waiting',
      checkedAt: null,
      reply: null,
      ping: null,
      pingSentAt: null,
      onTicket: false,
    })
  })

  it('refuses a link that is not a Slack thread', () => {
    expect(() => newWait('ANCR-1', 'x', 'https://example.com', 7, new Date(AT))).toThrow('Paste the Slack thread link')
  })

  it('waits without a thread: only the days wake it, and no Claude check runs for it', () => {
    const quiet = newWait('ANCR-1', 'Support OK', '  ', 7, new Date(AT))
    expect(quiet.thread).toBeNull()
    expect(checkPrompt([quiet])).toBe('')
    expect(waitNote(quiet, new Date('2026-12-11T12:00:00.000Z'))).toBe('Support OK · 2 days, comes back on Dec 16')
    expect(dueWaits([quiet], new Date('2026-12-16T12:00:01.000Z'))[0]).toMatchObject({ state: 'timeout', ping: pingDraft(quiet) })
  })

  it('hides every desk item of that ticket while it waits', () => {
    const waits = [wait()]
    expect(hiddenByWait(waits, { project: 'ANCR-9150', code: 'Orchestrator', title: 'x' })).toBe(true)
    expect(hiddenByWait(waits, { project: '', code: 'Investigation', title: 'ANCR-9150: Service did not bill' })).toBe(true)
    expect(hiddenByWait(waits, { project: 'ANCR-8723', code: 'ANCR-8725', title: 'ANCR-91500 other' })).toBe(false)
    expect(hiddenByWait([wait({ state: 'answered' })], { project: 'ANCR-9150', code: 'x', title: 'x' })).toBe(false)
  })

  it('comes back after the week with a drafted ping', () => {
    const due = dueWaits([wait()], new Date('2026-12-16T12:00:01.000Z'))
    expect(due).toEqual([{ ...wait(), state: 'timeout', ping: pingDraft(wait()) }])
    expect(pingDraft(wait())).toBe('Hi, a friendly ping on this one: we are waiting for your OK to go on (Support OK to run the migration). Could you take a look when you have a moment? Thanks!')
    expect(dueWaits([wait()], new Date('2026-12-15T12:00:00.000Z'))).toEqual([])
  })

  it('wakes on a reply that came after the wait started', () => {
    const replies = parseCheck(`Checked.\n{"threads": [{"thread": "${THREAD}", "replies": [{"who": "Dana (support)", "at": "2026-12-10T09:00:00Z", "text": "Approved, go ahead", "label": "approved"}]}]}`)
    const after = applyCheck([wait()], replies, new Date('2026-12-10T09:30:00.000Z'))
    expect(after[0]).toMatchObject({ state: 'answered', reply: { who: 'Dana (support)', at: '2026-12-10T09:00:00Z', text: 'Approved, go ahead', label: 'approved' }, checkedAt: '2026-12-10T09:30:00.000Z' })
  })

  it('keeps waiting when the thread has nothing new', () => {
    const after = applyCheck([wait()], [{ thread: THREAD, replies: [{ who: 'Dana', at: '2026-12-08T09:00:00Z', text: 'old', label: 'other' }] }], new Date('2026-12-10T09:30:00.000Z'))
    expect(after[0]).toMatchObject({ state: 'waiting', reply: null, checkedAt: '2026-12-10T09:30:00.000Z' })
  })

  it('asks Claude to read the threads without writing and only for replies from others', () => {
    const prompt = checkPrompt([wait(), wait({ ticket: 'ANCR-1', state: 'answered' })])
    expect(prompt).toContain(THREAD)
    expect(prompt).toContain(`after ${AT}`)
    expect(prompt).toContain('Read only')
    expect(prompt).toContain('not written by Matan')
    expect(prompt.match(/archives/g)).toHaveLength(1)
  })

  it('posts exactly the approved ping, once', () => {
    expect(pingPrompt(THREAD, 'Any news?')).toContain('exactly this text')
  })

  it('waits again or stops', () => {
    expect(waitAgain(wait({ state: 'timeout', ping: 'x' }), 7, new Date('2026-12-16T13:00:00.000Z'))).toMatchObject({ state: 'waiting', until: '2026-12-23T13:00:00.000Z', reply: null, ping: null, since: AT })
    expect(stopWaiting([wait()], 'ANCR-9150')).toEqual([])
  })

  it('leaves a waiting ticket off the desk and puts a woken one on top', () => {
    expect(waitCandidates([wait()], new Date('2026-12-11T12:00:00.000Z'))).toEqual([])
    expect(waitNote(wait(), new Date('2026-12-11T12:00:00.000Z'))).toBe('Support OK to run the migration · 2 days, comes back on a reply or Dec 16')
    const [answered] = waitCandidates([wait({ state: 'answered', reply: { who: 'Dana', at: '2026-12-10T09:00:00Z', text: 'Approved, go ahead', label: 'approved' } })], new Date('2026-12-11T12:00:00.000Z'))
    expect(answered).toMatchObject({ state: 'you', note: 'Dana answered (approved): Approved, go ahead' })
    const [late] = waitCandidates([wait({ state: 'timeout' })], new Date('2026-12-16T13:00:00.000Z'))
    expect(late).toMatchObject({ state: 'you', note: '7 days without an answer: send a reminder' })
  })
})

describe('waiting for a comment on the Linear ticket', () => {
  const onTicket = (): Wait => ({ ...newWait('ANCR-9078', 'Nir confirms the client cleaned QuickBooks', '', 7, new Date(AT), true) })

  it('watches the ticket without a Slack thread and says so', () => {
    expect(onTicket()).toMatchObject({ thread: null, onTicket: true })
    expect(waitNote(onTicket(), new Date('2026-12-10T12:00:00.000Z'))).toBe('Nir confirms the client cleaned QuickBooks · 1 day, comes back on a comment on ANCR-9078 or Dec 16')
    expect(checkPrompt([onTicket()])).toBe('')
  })

  it('wakes on a comment from someone else after the wait started', () => {
    const [woken] = applyComments([onTicket()], 'ANCR-9078', [{ who: 'Nir Hakim', at: '2026-12-10T08:00:00.000Z', text: 'Client cleaned it up' }, { who: 'Nir Hakim', at: '2026-12-08T08:00:00.000Z', text: 'old' }], new Date('2026-12-10T09:00:00.000Z'))
    expect(woken).toMatchObject({ state: 'answered', reply: { who: 'Nir Hakim', text: 'Client cleaned it up', label: 'comment' } })
    expect(waitNote(woken, new Date('2026-12-10T09:00:00.000Z'))).toBe('Nir Hakim commented: Client cleaned it up')
  })

  it('leaves other tickets and waits without the ticket watch alone', () => {
    const slackOnly = { ...wait(), ticket: 'ANCR-9078' }
    expect(applyComments([slackOnly], 'ANCR-9078', [{ who: 'Nir', at: '2026-12-10T08:00:00.000Z', text: 'x' }], new Date('2026-12-10T09:00:00.000Z'))[0].state).toBe('waiting')
  })
})
