import { describe, expect, it } from 'vitest'
import type { EventRow } from '../events'
import type { Measures } from '../measures'
import { agoText, canOf, ciStat, ciToday, clockText, dailyLine, downText, everyText, filterLog, groupRuns, lastedFor, logLine, type MachineRow, machineLine, measureLines, mergeLines, moneyText, nextHour, pauseText, placeOfRun, type QueueRow, rolloutLine, type RunRow, runDetail, runTitle, runTone, runWhat, sortTimers, tierTag, timerLine, type TimerRow, waitLine, waitsForText } from './activityView'
import { jobWrite } from './jobWrites'

const at = (text: string) => new Date(`2026-12-14T${text}`)
const iso = (text: string) => at(text).toISOString()
const now = at('10:30:00').getTime()

const run = (over: Partial<RunRow> = {}): RunRow => ({
  id: 'anchor-g/mono#14737', kind: 'review', what: 'Review run', on: '#14737 Ad-hoc return flow', ticket: 'ANCR-5737', about: null, pr: null, by: 'you', tier: 'code', state: 'running', machine: 'dev-vm', startedAt: iso('10:24:00'), finishedAt: null,
  tools: 41, cost: null, activity: '', said: '', waitsFor: '', needsYou: false, seen: true, href: '?pr=1', can: { open: true, message: true, stop: true, retry: false }, ...over,
})

describe('runs', () => {
  it('says what, on what, where and for how long', () => {
    expect(runTitle(run())).toBe('Review run · #14737 Ad-hoc return flow')
    expect(runDetail(run(), now)).toBe('dev-vm · 6 min · 41 tool calls')
    expect(runDetail(run({ kind: 'job:verify', by: 'app', tools: 1 }), now)).toBe('dev-vm · 6 min · 1 tool call · Autopilot')
    expect(runDetail(run({ state: 'queued', waitsFor: 'waits for a free session on dev-vm, 4 at once' }), now)).toBe('waits for a free session on dev-vm, 4 at once')
    expect(runDetail(run({ state: 'stopped', finishedAt: iso('10:29:00'), cost: 0.12 }), now)).toBe('stopped 10:29 after 5 min · dev-vm · 41 tool calls · $0.12')
  })
  it('never says status by colour alone: each state has its own shape', () => {
    expect([runTone(run()), runTone(run({ needsYou: true })), runTone(run({ state: 'queued' })), runTone(run({ state: 'done' })), runTone(run({ state: 'failed' }))]).toEqual(['moving', 'you', 'waiting', 'done', 'stopped'])
  })
  it('names kinds in the words of the design', () => {
    expect([runWhat('job:verify'), runWhat('restack'), runWhat('ask:12'), runWhat('work:plan', 'Plan')]).toEqual(['Check on demo', 'Update the stack', 'Ask', 'Plan'])
    expect(tierTag('read')).toEqual({ text: 'read-only', tone: 'done' })
    expect(tierTag('code')?.text).toBe('writes code')
    expect(tierTag('something-new')).toBeNull()
  })
  it('groups: the longest running first, the newest end first', () => {
    const groups = groupRuns([run({ id: 'b', startedAt: iso('10:20:00') }), run({ id: 'a', startedAt: iso('10:10:00') }), run({ id: 'q', state: 'queued' }), run({ id: 'x', state: 'done', finishedAt: iso('09:00:00') }), run({ id: 'y', state: 'failed', finishedAt: iso('09:30:00') })])
    expect(groups.now.map((entry) => entry.id)).toEqual(['a', 'b'])
    expect(groups.queued).toHaveLength(1)
    expect(groups.finished.map((entry) => entry.id)).toEqual(['y', 'x'])
  })
  it('knows what a run works on from its key', () => {
    expect(placeOfRun('job:j-1')).toEqual({ type: 'job', id: 'j-1' })
    expect(placeOfRun('anchor-g/mono#14737')).toEqual({ type: 'pr', ref: 'anchor-g/mono#14737' })
    expect(placeOfRun('work-team:w-abc123')).toEqual({ type: 'work', id: 'w-abc123', team: true })
    expect(placeOfRun('orchestrator:ancr-1')).toEqual({ type: 'feature', ticket: 'ANCR-1' })
    expect(placeOfRun('explain:anchor-g/mono#1').type).toBe('other')
  })
  it('offers only what the server can do', () => {
    const of = (key: string, kind: string, state: RunRow['state'], over = {}) => canOf({ key, kind, state, hasSession: true, mayStartAgain: true, ...over })
    expect(of('a/b#1', 'review', 'running')).toEqual({ open: true, message: true, stop: true, retry: false })
    expect(of('a/b#1', 'review', 'stopped')).toEqual({ open: true, message: true, stop: false, retry: true })
    expect(of('a/b#1', 'review', 'failed', { mayStartAgain: false }).retry).toBe(false)
    expect(of('a/b#1', 'chat', 'running').message).toBe(false)
    expect(of('job:1', 'job:fix', 'queued')).toEqual({ open: false, message: false, stop: true, retry: false })
    expect(of('job:1', 'job:fix', 'done')).toEqual({ open: true, message: true, stop: false, retry: false })
    expect(of('herdr:dev-vm:x', 'herdr', 'running')).toEqual({ open: false, message: false, stop: false, retry: false })
  })
  it('says why queued work waits', () => {
    const job = { id: 'b', lane: 'ANCR-9112', what: 'Draft fix', on: 'ANCR-9112' }
    const other = (lane: string) => ({ id: lane, lane, what: 'Investigate', on: lane })
    expect(waitsForText(job, [other('ANCR-9112')], 4, null)).toBe('starts when "Investigate · ANCR-9112" ends')
    expect(waitsForText(job, ['1', '2', '3', '4'].map(other), 4, { name: 'dev-vm', down: false })).toBe('waits for a free session on dev-vm, 4 at once')
    expect(waitsForText(job, [], 4, { name: 'homebox', down: true })).toBe('waits for homebox, which does not answer')
    expect(waitsForText(job, [], 4, { name: 'dev-vm', down: false })).toBe('starts within a minute')
  })
})

describe('times', () => {
  it('reads like a person would say it', () => {
    expect([lastedFor(20_000), lastedFor(4 * 60_000), lastedFor(3_600_000), lastedFor(80 * 60_000)]).toEqual(['20 s', '4 min', '1 h', '1 h 20 min'])
    expect([agoText(iso('10:29:40'), now), agoText(iso('08:00:00'), now), agoText(new Date(now - 25 * 3_600_000).toISOString(), now)]).toEqual(['20 s ago', '2 h ago', '1 day ago'])
    expect(clockText(iso('09:05:00'), now)).toBe('09:05')
    expect(clockText(new Date(now - 24 * 3_600_000).toISOString(), now)).toBe('Sun 10:30')
    expect(clockText(new Date(now - 10 * 24 * 3_600_000).toISOString(), now)).toBe('Dec 4 10:30')
    expect([everyText(20_000), everyText(60_000), everyText(600_000), everyText(6 * 3_600_000)]).toEqual(['every 20 s', 'every minute', 'every 10 minutes', 'every 6 hours'])
    expect([moneyText(0), moneyText(0.004), moneyText(14.5), moneyText(140)]).toEqual(['$0', 'under $0.01', '$14.50', '$140'])
  })
})

describe('timers', () => {
  const timer = (over: Partial<TimerRow> = {}): TimerRow => ({ name: 'jobs', label: 'Jobs', everyMs: 60_000, running: true, startedAt: iso('09:00:00'), lastAt: iso('10:29:40'), nextAt: iso('10:30:40'), error: null, ...over })
  it('says the last and the next tick', () => {
    expect(timerLine(timer(), now, '#14736 checks are running')).toEqual({ tone: 'done', title: 'Jobs', detail: 'last tick 20 s ago · next in 40 s · #14736 checks are running' })
    expect(timerLine(timer({ lastAt: null, startedAt: iso('10:29:50'), nextAt: iso('10:30:50') }), now).detail).toBe('no tick yet · next in 50 s')
  })
  it('a timer that stopped ticking is red and says since when', () => {
    expect(timerLine(timer({ lastAt: iso('10:26:30') }), now)).toEqual({ tone: 'stopped', title: 'Jobs timer missed 3 ticks', detail: 'last tick 3 min ago · should tick every minute · also in the Inbox' })
  })
  it('an error and an off timer are their own states', () => {
    expect(timerLine(timer({ error: 'no ssh' }), now).title).toBe('Jobs: the last tick failed')
    expect(timerLine(timer({ running: false, nextAt: null, lastAt: null }), now)).toEqual({ tone: 'waiting', title: 'Jobs', detail: 'off on this server' })
  })
  it('puts trouble first', () => {
    expect(sortTimers([timer({ name: 'off', running: false }), timer({ name: 'ok' }), timer({ name: 'late', lastAt: iso('10:10:00') })], now).map(({ name }) => name)).toEqual(['late', 'ok', 'off'])
  })
})

describe('merging', () => {
  const entry = (number: number, over: Partial<QueueRow> = {}): QueueRow => ({ key: `a/b#${number}`, owner: 'a', repo: 'b', number, title: 'T', queuedAt: iso('10:20:00'), state: 'queued', note: 'queued', needsYou: false, ...over })
  it('shows one PR at work with its step, then the ones behind it, then what stopped', () => {
    const { lines, merged } = mergeLines([entry(3, { state: 'stopped', note: 'conflict', needsYou: true }), entry(2, { queuedAt: iso('10:21:00'), note: 'waits for #1 to merge first' }), entry(1, { note: 'checks are running' }), entry(0, { state: 'merged', mergedAt: iso('08:30:00') })], now)
    expect(lines.map((line) => [line.entry.number, line.pill])).toEqual([[1, 'Merging'], [2, 'Queued'], [3, 'Stopped']])
    expect(lines[0].steps.map((step) => step.state)).toEqual(['done', 'now', 'next'])
    expect(lines[1].detail).toBe('Approved 10:21 · waits for #1 to merge first')
    expect(lines[2].detail).toBe('Merge stopped · conflict')
    expect(merged[0].detail).toBe('merged 08:30')
  })
  it('bringing master in is the first step, the merge itself the last', () => {
    const step = (note: string) => mergeLines([entry(1, { note })], now).lines[0].steps.find(({ state }) => state === 'now')?.name
    expect([step('Claude is merging master in (behind)'), step('has conflicts with its base branch; Claude is busy on this PR'), step('checks failed; Claude is working on them (try 1 of 3)'), step('GitHub does not allow the merge yet (unstable)')]).toEqual(['Rebase', 'Rebase', 'Checks', 'Merge'])
  })
  it('a PR that waits for you is not the one merging', () => {
    expect(mergeLines([entry(1, { needsYou: true, note: 'waits for your approval' }), entry(2, { note: 'checks are running' })], now).lines.map((line) => line.pill)).toEqual(['Merging', 'Needs you'])
  })
})

describe('watching', () => {
  it('rollouts', () => {
    const rollout = { id: 'r', ticket: 'ANCR-1', repo: 'a/b', number: 14734, title: 'S1', bugTickets: ['ANCR-5790'], state: 'waiting', note: '', mergedAt: iso('09:00:00'), lastCheckAt: null, nextCheckAt: iso('10:40:00') }
    expect(rolloutLine(rollout, now)).toEqual({ tone: 'moving', title: '#14734 · S1', detail: 'not on demo yet · merged 09:00 · next check 10:40' })
    expect(rolloutLine({ ...rollout, state: 'on-demo' }, now).detail).toBe('on demo · merged 09:00')
    expect(rolloutLine({ ...rollout, state: 'gave-up', note: 'never seen on demo' }, now).tone).toBe('stopped')
  })
  it('waits', () => {
    const wait = { ticket: 'ANCR-8052', reason: 'Product, copy', thread: null, since: new Date(now - 25 * 3_600_000).toISOString(), until: iso('12:00:00'), state: 'waiting' as const, reply: null }
    expect(waitLine(wait, now)).toEqual({ tone: 'waiting', title: 'Product, copy', detail: 'asked 1 day ago · until 12:00' })
    expect(waitLine({ ...wait, state: 'answered', reply: { who: 'Pat', text: 'ok' } }, now).detail).toBe('Pat answered: ok')
  })
  it('scheduled reads', () => {
    expect(nextHour([10, 18], now)).toBe(at('18:00:00').getTime())
    expect(dailyLine({ kind: 'spec-sync', ticket: 'ANCR-1', hours: [10, 18], lastAt: iso('10:00:00'), said: 'the spec matches the channel', on: true }, now)).toEqual({ tone: 'done', title: 'Spec check', detail: 'daily at 10:00 and 18:00 · next 18:00 · last 10:00: the spec matches the channel' })
    expect(dailyLine({ kind: 'improvements', ticket: 'ANCR-1', hours: [6], lastAt: null, said: '', on: true }, now).detail).toMatch(/^daily at 06:00 · next /)
    expect(dailyLine({ kind: 'improvements', ticket: 'ANCR-1', hours: [0, 6, 12, 18], lastAt: null, said: '', on: false }, now).tone).toBe('waiting')
  })
})

describe('machines', () => {
  const machine: MachineRow = { id: 'homebox', name: 'homebox', reachable: true, problem: '', downSince: null, cpu: 0.62, freeMemGb: 12, freeDiskGb: null, sessions: 0, forInvestigations: false, waits: [], takesNew: false }
  it('an unreachable machine is its own state and says what waits for it', () => {
    const line = machineLine({ ...machine, reachable: false, downSince: iso('09:52:00'), waits: ['ANCR-8052'] }, [run({ machine: 'homebox', state: 'queued' }), run({ machine: 'homebox', state: 'queued' })], now)
    expect(line).toMatchObject({ tone: 'stopped', pill: 'Unreachable', detail: 'Unreachable since 09:52 · ANCR-8052 waits for it · 2 queued runs wait for it' })
    expect(downText({ ...machine, problem: 'ssh timed out', downSince: iso('09:52:00') }, [run({ machine: 'homebox' })], now)).toEqual({ title: 'homebox is not answering', sub: 'since 09:52 · ssh timed out · 1 run cut off · its work waits until it is back' })
  })
  it('a machine that answers says its load', () => {
    expect(machineLine({ ...machine, forInvestigations: true }, [run({ machine: 'homebox' })], now)).toMatchObject({ pill: 'Up', detail: '1 run · CPU 62% · 12 GB memory free · investigations run here' })
  })
})

describe('log', () => {
  const event = (over: Partial<EventRow>): EventRow => ({ id: '1', at: iso('10:05:00'), type: 'ticket.moved', by: 'app', text: 'Moved ANCR-5790 to Ready for QA', undoneAt: null, ...over })
  const move = event({ where: 'linear', ticket: 'ANCR-5790', undo: { kind: 'ticket-state', data: {} } })
  it('says who wrote, where and when, and offers Undo once', () => {
    expect(logLine(move, now)).toMatchObject({ title: 'Moved ANCR-5790 to Ready for QA', detail: 'Autopilot · Linear · 10:05', undo: true })
    expect(logLine({ ...move, undoneAt: iso('10:10:00') }, now)).toMatchObject({ detail: 'Autopilot · Linear · 10:05 · undone 10:10', undo: false })
    expect(logLine(event({ type: 'merge.merged', text: 'Merged #14734 into master', pr: 'a/b#14734', where: 'github' }), now).detail).toBe('Merge queue · GitHub · 10:05')
  })
  it('a job that wrote outside is told by what it wrote', () => {
    expect(logLine(event({ type: 'job.done', text: 'Fix a backend bug · ANCR-9112: done', ticket: 'ANCR-5737', where: 'github', data: { wrote: 'Opened draft PR #14790 for ANCR-9112' } }), now)).toMatchObject({ title: 'Opened draft PR #14790 for ANCR-9112', detail: 'Autopilot · GitHub · 10:05' })
  })
  it('filters by item and by what left the app, newest first', () => {
    const all = [move, event({ id: '2', type: 'autopilot', text: 'New bug ticket ANCR-9112', ticket: 'ANCR-5737' }), event({ id: '3', type: 'merge.merged', text: 'Merged #14734', pr: 'a/b#14734', where: 'github' })]
    expect(filterLog(all, '', true).map(({ id }) => id)).toEqual(['3', '1'])
    expect(filterLog(all, 'ancr-9112', false).map(({ id }) => id)).toEqual(['2'])
    expect(filterLog(all, '#14734', true).map(({ id }) => id)).toEqual(['3'])
  })
  it('reads where a job wrote from its answer', () => {
    const job = (kind: 'fix' | 'ticket' | 'handover' | 'ask' | 'verify' | 'investigate' | 'revert', result: Record<string, unknown>) => jobWrite({ kind, state: 'done', subject: 'ANCR-9112', result })
    expect(job('fix', { prUrl: 'https://github.com/a/b/pull/14790' })).toEqual({ where: 'github', url: 'https://github.com/a/b/pull/14790', wrote: 'Opened draft PR #14790 for ANCR-9112' })
    expect(job('revert', { prUrl: 'https://github.com/a/b/pull/14791' }).wrote).toBe('Opened revert PR #14791')
    expect(job('fix', { prUrl: '' })).toEqual({})
    expect(job('ticket', { id: 'ANCR-9131', url: 'javascript:1', existed: false })).toEqual({ where: 'linear', url: undefined, wrote: 'Created ANCR-9131' })
    expect(job('ticket', { id: 'ANCR-9131', existed: true })).toEqual({})
    expect(jobWrite({ kind: 'ticket', state: 'done', subject: 'Client gets two receipts', result: { id: 'ANCR-9131' } }).wrote).toBe('Created ANCR-9131 · Client gets two receipts')
    expect(job('handover', { done: true }).where).toBe('slack')
    expect(job('ask', { sent: [{}, {}] }).wrote).toBe('Posted 2 questions to Slack')
    expect(job('verify', { fixed: true, moved: ['ANCR-1 -> Ready for QA'] })).toEqual({ fixed: true })
    expect(job('verify', { fixed: false, moved: [] })).toEqual({ fixed: false })
    expect(job('investigate', { area: 'backend' })).toEqual({})
  })
})

describe('this week', () => {
  const week: Measures = { since: null, clicksPerPr: 23, mergedPrs: 2, blockedWaitMs: 40 * 60_000, doubleRuns: 0, runs: 9, cost: 8.2, costPerMergedPr: 4.1, demoChecks: 9, demoFailed: 1, leadMs: 9 * 24 * 60 * 60_000, proposals: { accepted: 11, offered: 12, reopened: 1, reverted: 0 } }
  it('puts every measure beside last week', () => {
    const lines = measureLines({ thisWeek: week, lastWeek: { ...week, clicksPerPr: 41, demoChecks: 0, demoFailed: 0, blockedWaitMs: null } })
    expect(lines.map(({ name, value }) => `${name}: ${value}`)).toEqual(['Ticket to merged: 9 days', 'Proposals accepted: 11 of 12', 'Clicks per PR: 23', 'Wait in the Inbox: 40 min', 'Check on demo fail rate: 11%', 'Cost per merged PR: $4.10', 'Double runs: 0'])
    expect(lines[1].detail).toContain('1 later reopened')
    expect(lines[2].detail).toContain('last week: 41')
    expect(lines[4].detail).toBe('1 of 9 checks found the bug still there · last week: nothing yet')
  })
  it('says why Autopilot stands still', () => {
    expect([pauseText(null), pauseText({ paused: null, limit: null }), pauseText({ paused: 'x', limit: null }), pauseText({ paused: null, limit: { reached: 'budget' } })]).toEqual(['', 'Autopilot on', 'Autopilot paused', 'Autopilot paused: budget reached'])
  })
  it('CI of today', () => {
    const ci = ciToday([{ status: 'queued', updated_at: iso('10:00:00') }, { status: 'completed', run_started_at: iso('09:00:00'), updated_at: iso('09:30:00') }, { status: 'in_progress', run_started_at: iso('10:22:00'), updated_at: iso('10:22:00') }], 3, now)
    expect(ci).toEqual({ waiting: 1, minutes: 38, more: false })
    // The value stays one short line; what waits goes beside the label.
    expect(ciStat(ci)).toEqual({ label: 'CI today · 1 waits', value: '38 min' })
    expect(ciStat({ ...ci, waiting: 0, more: true })).toEqual({ label: 'CI today', value: 'over 38 min' })
    expect(ciStat(null)).toBeNull()
  })
})
