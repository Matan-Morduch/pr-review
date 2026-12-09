import { describe, expect, it } from 'vitest'
import { askSteps, BUG_TALK, DAILY, dueAtHours, failureLine, followUps, type Job, jobPrompt, jobSummary, laterSteps, needsYou, parseJobResult, chatOf, chatSize, keepsSession, readableAnswer, laneOf, monitorDue, nextToStart, keepStateOf, devtestBranchRule, moveTargetOf, movesOf, devtestEnvFile } from './jobs'

const settings = { fullstack: 'Dana Levi', slackChannel: '#shop-checkout', auto: true }

const job = (change: Partial<Job>): Job => ({
  id: 'j1',
  ticket: 'SHOP-1',
  kind: 'investigate',
  subject: 'SHOP-9',
  input: { bug: 'SHOP-9' },
  state: 'done',
  by: 'app',
  createdAt: '2026-12-02T10:00:00.000Z',
  startedAt: '2026-12-02T10:00:00.000Z',
  finishedAt: '2026-12-02T10:05:00.000Z',
  result: null,
  answer: '',
  seen: false,
  ...change,
})

describe('parseJobResult', () => {
  it('reads the JSON at the end of an answer, also when it holds nested objects', () => {
    expect(parseJobResult('Done.\n{"passed": 3, "bugs": [{"title": "Totals", "area": "backend"}]}')).toEqual({ passed: 3, bugs: [{ title: 'Totals', area: 'backend' }] })
  })

  it('answers nothing when there is no JSON', () => {
    expect(parseJobResult('I could not finish.')).toBeNull()
  })
})

describe('followUps', () => {
  it('does nothing by itself while automatic actions are off', () => {
    expect(followUps(job({ result: { area: 'backend', sure: true, summary: 'nil map' } }), { ...settings, auto: false })).toEqual([])
  })

  it('starts a fix for a backend bug it is sure about', () => {
    expect(followUps(job({ result: { area: 'backend', sure: true, summary: 'nil map' } }), settings)).toEqual([{ kind: 'fix', subject: 'SHOP-9', input: { bug: 'SHOP-9', context: 'nil map' } }])
  })

  it('hands a frontend bug to the fullstack developer, when one is set', () => {
    expect(followUps(job({ result: { area: 'frontend', sure: true, summary: 'button state' } }), settings)).toEqual([{ kind: 'handover', subject: 'SHOP-9', input: { bug: 'SHOP-9', summary: 'button state' } }])
    expect(followUps(job({ result: { area: 'frontend', sure: true, summary: 'button state' } }), { ...settings, fullstack: null })).toEqual([])
  })

  it('leaves a bug it is not sure about to you', () => {
    expect(followUps(job({ result: { area: 'backend', sure: false, summary: 'maybe' } }), settings)).toEqual([])
  })

  it('turns sure dev test bugs into tickets but never sends the questions to Slack by itself', () => {
    const done = job({ kind: 'devtest', subject: 'SHOP-1', result: { bugs: [{ title: 'Totals wrong', area: 'backend', sure: true, detail: 'steps' }, { title: 'Maybe', area: 'frontend', sure: false, detail: '' }], questions: ['Is zero allowed?'] } })
    expect(followUps(done, settings)).toEqual([
      { kind: 'ticket', subject: 'Totals wrong', input: { title: 'Totals wrong', detail: '**Steps to reproduce:**\n\nsteps\n\n**Actual result:**\n(see the steps)', area: 'backend' } },
    ])
  })

  it('offers the dev test questions as a button Matan presses, even with automatic actions on', () => {
    const done = job({ kind: 'devtest', subject: 'SHOP-1', result: { questions: ['Is zero allowed?'] } })
    expect(askSteps(done, settings)).toEqual([{ kind: 'ask', subject: '1 questions', input: { questions: '1. Is zero allowed?' } }])
    expect(askSteps(done, { ...settings, slackChannel: null })).toEqual([])
  })

  it('fixes the backend bug a new ticket was made for', () => {
    expect(followUps(job({ kind: 'ticket', subject: 'Totals wrong', input: { title: 'Totals wrong', detail: 'steps', area: 'backend' }, result: { id: 'SHOP-12', url: '', existed: false } }), settings)).toEqual([
      { kind: 'fix', subject: 'SHOP-12', input: { bug: 'SHOP-12', context: 'steps' } },
    ])
  })

  it('fixes or hands over a bug ticket you asked to fix, even with automatic actions off', () => {
    const manual = { ...settings, auto: false }
    const made = (area: string) => job({ kind: 'ticket', subject: 'Totals wrong', input: { title: 'Totals wrong', detail: 'steps', area, then: 'fix' }, result: { id: 'SHOP-12', url: '', existed: false } })
    expect(followUps(made('backend'), manual)).toEqual([{ kind: 'fix', subject: 'SHOP-12', input: { bug: 'SHOP-12', context: 'steps' } }])
    expect(followUps(made('frontend'), manual)).toEqual([{ kind: 'handover', subject: 'SHOP-12', input: { bug: 'SHOP-12', summary: 'steps' } }])
    expect(followUps(job({ kind: 'ticket', subject: 'x', input: { area: 'backend', then: 'none' }, result: { id: 'SHOP-13' } }), settings)).toEqual([])
  })

  it('asks for another fix when the first one did not solve the bug on demo', () => {
    const failed = job({ kind: 'verify', subject: 'SHOP-9', input: { bugs: 'SHOP-9', pr: '7' }, result: { fixed: false, detail: 'still 0' } })
    expect(followUps(failed, settings)).toEqual([{ kind: 'fix', subject: 'SHOP-9', input: { bug: 'SHOP-9', context: 'The fix in pull request #7 did not solve it on demo: still 0' } }])
  })
})

describe('needsYou', () => {
  it('calls you for a failed job, an unsure finding and a fix that did not work', () => {
    expect(needsYou(job({ state: 'failed' }))).toBe(true)
    expect(needsYou(job({ result: { area: 'backend', sure: false } }))).toBe(true)
    expect(needsYou(job({ kind: 'verify', result: { fixed: false } }))).toBe(true)
  })

  it('stays quiet for a sure finding, a fix that works, and anything you have seen', () => {
    expect(needsYou(job({ result: { area: 'backend', sure: true } }))).toBe(false)
    expect(needsYou(job({ kind: 'verify', result: { fixed: true } }))).toBe(false)
    expect(needsYou(job({ state: 'failed', seen: true }))).toBe(false)
  })
})

describe('jobSummary and jobPrompt', () => {
  it('sums up a dev test', () => {
    expect(jobSummary(job({ kind: 'devtest', result: { passed: 12, failed: 2, bugs: [{ title: 'a', area: 'backend' }, { title: 'b', area: 'frontend' }], questions: ['a'] } }))).toBe('12 of 14 passed · 2 bugs · 1 question')
  })

  it('names the person and the channel from the project settings', () => {
    expect(jobPrompt({ ticket: 'SHOP-1', kind: 'handover', input: { bug: 'SHOP-9', summary: 'button state' } }, settings)).toContain('assign SHOP-9 to Dana Levi')
    expect(jobPrompt({ ticket: 'SHOP-1', kind: 'spec-sync', input: {} }, settings)).toContain('#shop-checkout')
  })

  it('keeps a fix from merging or marking ready', () => {
    expect(jobPrompt({ ticket: 'SHOP-1', kind: 'fix', input: { bug: 'SHOP-9' } }, settings)).toContain('Never merge a pull request, never push to a main or master branch')
  })
})

describe('dueAtHours', () => {
  const at = (hour: number, minute = 0) => new Date(2026, 11, 2, hour, minute)

  it('is due once the hour has come and it did not run since', () => {
    expect(dueAtHours([10, 18], null, at(10, 5))).toBe(true)
    expect(dueAtHours([10, 18], at(10, 6).toISOString(), at(10, 30))).toBe(false)
    expect(dueAtHours([10, 18], at(10, 6).toISOString(), at(18, 1))).toBe(true)
  })

  it('is not due before the first hour of the day, or long after a missed one', () => {
    expect(dueAtHours([10, 18], null, at(9, 59))).toBe(false)
    expect(dueAtHours([10], null, at(17))).toBe(false)
  })
})

describe('laterSteps', () => {
  it('offers to read the replies to questions that were posted', () => {
    const asked = job({ kind: 'ask', subject: '2 questions', result: { sent: [{ question: 'Is zero allowed?', link: 'https://slack/1' }, { question: 'No link', link: '' }] } })
    expect(laterSteps(asked)).toEqual([{ kind: 'replies', subject: '2 questions', input: { threads: '- Is zero allowed? https://slack/1' } }])
  })

  it('offers nothing for other jobs', () => {
    expect(laterSteps(job({ result: { area: 'backend', sure: true } }))).toEqual([])
  })
})

describe('the daily production check', () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour)

  it('starts once the ticket is done, at nine', () => {
    expect(monitorDue(true, null, null, at(3, 9))).toBe(true)
    expect(monitorDue(false, null, null, at(3, 9))).toBe(false)
    expect(monitorDue(true, null, null, at(3, 8))).toBe(false)
  })

  it('runs once a day', () => {
    expect(monitorDue(true, at(3, 9).toISOString(), at(3, 9).toISOString(), at(3, 11))).toBe(false)
    expect(monitorDue(true, at(3, 9).toISOString(), at(3, 9).toISOString(), at(4, 9))).toBe(true)
  })

  it('stops three weeks after its first run', () => {
    expect(monitorDue(true, at(1, 9).toISOString(), at(20, 9).toISOString(), at(21, 9))).toBe(true)
    expect(monitorDue(true, at(1, 9).toISOString(), at(21, 9).toISOString(), at(22, 10))).toBe(false)
  })
})

describe('the demo account script', () => {
  const settings = { fullstack: null, slackChannel: null, auto: false }

  it('is offered to the jobs that work on demo, before the closing instruction', () => {
    const prompt = jobPrompt({ ticket: 'SHOP-1', kind: 'devtest', input: {} }, settings, '/home/me/.pr-review/anchor-demo.mjs')
    expect(prompt).toContain('node /home/me/.pr-review/anchor-demo.mjs')
    expect(prompt.indexOf('anchor-demo.mjs')).toBeLessThan(prompt.indexOf('Finish with one line of JSON'))
  })

  it('is not offered to jobs that never touch demo', () => {
    expect(jobPrompt({ ticket: 'SHOP-1', kind: 'done-report', input: {} }, settings, '/x/anchor-demo.mjs')).not.toContain('anchor-demo')
  })
})

describe('running jobs side by side', () => {
  const entry = (id: string, state: Job['state'], subject: string, kind: Job['kind'] = 'investigate', input: Record<string, string> = {}): Job => ({ id, ticket: 'SHOP-1', kind, subject, input, state, by: 'you', createdAt: '', startedAt: null, finishedAt: null, result: null, answer: null, seen: false })

  it('starts one job per bug at the same time', () => {
    expect(nextToStart([entry('a', 'queued', 'SHOP-2'), entry('b', 'queued', 'SHOP-3'), entry('c', 'queued', 'SHOP-4')]).map((job) => job.id)).toEqual(['a', 'b', 'c'])
  })

  it('keeps the second job of a bug waiting until the first is finished, because they share one session', () => {
    expect(nextToStart([entry('a', 'running', 'SHOP-2'), entry('b', 'queued', 'SHOP-2', 'fix'), entry('c', 'queued', 'SHOP-3')]).map((job) => job.id)).toEqual(['c'])
    expect(nextToStart([entry('a', 'queued', 'SHOP-2'), entry('b', 'queued', 'SHOP-2', 'fix')]).map((job) => job.id)).toEqual(['a'])
  })

  it('never runs more than the limit at once', () => {
    expect(nextToStart([entry('a', 'running', 'SHOP-2'), entry('b', 'running', 'SHOP-3'), entry('c', 'queued', 'SHOP-4'), entry('d', 'queued', 'SHOP-5')], 3).map((job) => job.id)).toEqual(['c'])
  })

  it('counts a check on demo as work on the bug it checks', () => {
    expect(laneOf(entry('a', 'queued', '#7', 'verify', { bugs: 'SHOP-2, SHOP-3' }))).toBe('SHOP-2')
  })
})

describe('a check on demo that could not run', () => {
  const settings = { fullstack: null, slackChannel: null, auto: true }
  const checked = (fixed: boolean | null): Job => ({ id: 'v', ticket: 'SHOP-1', kind: 'verify', subject: '#7', input: { bugs: 'SHOP-2', pr: '7' }, state: 'done', by: 'app', createdAt: '', startedAt: null, finishedAt: null, result: { fixed, detail: 'no access' }, answer: null, seen: false })

  it('is not reported as a bug that is still there, and starts no new fix', () => {
    expect(jobSummary(checked(null))).toBe('could not check on demo: no access')
    expect(followUps(checked(null), settings)).toEqual([])
    expect(needsYou(checked(null))).toBe(true)
  })

  it('starts the new fix under the bug, so it continues in the session of that bug', () => {
    expect(followUps(checked(false), settings).map((next) => [next.kind, next.subject])).toEqual([['fix', 'SHOP-2']])
  })
})

describe('sending only the message of a hand-over', () => {
  it('leaves Linear alone when the ticket was handed over already', () => {
    const prompt = jobPrompt({ ticket: 'SHOP-1', kind: 'handover', input: { bug: 'SHOP-9', summary: 'the table drops a column', only: 'message' } }, { fullstack: 'Dana', slackChannel: null, auto: false })
    expect(prompt).toContain('change nothing in Linear')
    expect(prompt).not.toContain('assign SHOP-9')
    expect(prompt).toContain('Send Dana one short direct message')
  })
})

describe('the chat about a bug', () => {
  const turn = (id: string, state: Job['state'], message: string, answer: string | null): Job => ({ id, ticket: 'SHOP-1', kind: 'chat', subject: 'SHOP-2', input: { bug: 'SHOP-2', message }, state, by: 'you', createdAt: id, startedAt: null, finishedAt: null, result: null, answer, seen: false })

  it('continues in the session of the bug and waits for its other jobs', () => {
    expect(keepsSession('chat')).toBe(true)
    expect(laneOf(turn('a', 'queued', 'why?', null))).toBe('SHOP-2')
  })

  it('lists the questions with their answers in order, the last one still open', () => {
    expect(chatOf('SHOP-2', [turn('1', 'done', 'why?', 'Because.'), turn('2', 'running', 'and now?', null)]).map((entry) => [entry.question, entry.answer])).toEqual([['why?', 'Because.'], ['and now?', null]])
  })

  it('shows the answer itself as the summary and asks for no JSON', () => {
    expect(jobSummary(turn('1', 'done', 'why?', 'Because the sheet is stale.'))).toBe('Because the sheet is stale.')
    expect(jobPrompt({ ticket: 'SHOP-1', kind: 'chat', input: { bug: 'SHOP-2', message: 'why?' } }, { fullstack: null, slackChannel: null, auto: false })).not.toContain('Finish with one line of JSON')
  })
})

describe("Claude's answer as shown to a reader", () => {
  it('leaves out the closing line of JSON, which is only for the app', () => {
    expect(readableAnswer('The sheet is stale.\n\n{"area": "backend", "sure": true, "summary": "stale sheet"}')).toBe('The sheet is stale.')
    expect(readableAnswer('Found it.\n\n```json\n{"area": "backend"}')).toBe('Found it.')
  })

  it('turns an answer that is only JSON into plain lines', () => {
    expect(readableAnswer('{"prUrl": "https://x/pull/7", "worktree": "/home/me/w", "summary": "Refuses a stale sheet.", "tested": "go test green"}')).toBe('**Pull request:** https://x/pull/7\n\n**Summary:** Refuses a stale sheet.\n\n**Tested:** go test green')
  })

  it('keeps an answer without closing JSON as it is', () => {
    expect(readableAnswer('Just text, with {braces} inside.')).toBe('Just text, with {braces} inside.')
  })
})

describe('the size of the chat panel', () => {
  const smallest = { width: 520, height: 500 }
  const largest = { width: 1200, height: 800 }

  it('grows as far as it is dragged, up to the pop-up it sits in', () => {
    expect(chatSize({ width: 900, height: 700 }, smallest, largest)).toEqual({ width: 900, height: 700 })
    expect(chatSize({ width: 5000, height: 5000 }, smallest, largest)).toEqual(largest)
  })

  it('never gets smaller than the size it starts with', () => {
    expect(chatSize({ width: 100, height: 100 }, smallest, largest)).toEqual(smallest)
    expect(chatSize({ width: 100, height: 100 }, smallest, { width: 300, height: 300 })).toEqual(smallest)
  })
})

describe('a run you stopped', () => {
  const stopped: Job = { id: 's', ticket: 'SHOP-1', kind: 'chat', subject: 'SHOP-2', input: { bug: 'SHOP-2', message: 'do it' }, state: 'failed', by: 'you', createdAt: '', startedAt: null, finishedAt: null, result: null, answer: 'ssh noise', seen: false, stopped: true }

  it('is not reported as a failure that needs you', () => {
    expect(needsYou(stopped)).toBe(false)
    expect(jobSummary(stopped)).toBe('stopped by you')
  })

  it('is marked in the chat, so the message can be edited and sent again', () => {
    expect(chatOf('SHOP-2', [stopped])[0]).toMatchObject({ question: 'do it', stopped: true })
  })
})

describe('a check on demo while another part of the bug is still open', () => {
  const settings = { fullstack: null, slackChannel: null, auto: true }

  it('checks only this part and never moves the ticket', () => {
    const prompt = jobPrompt({ ticket: 'SHOP-1', kind: 'verify', input: { bugs: 'SHOP-2', pr: '7', hold: 'the frontend part by Dana' } }, settings)
    expect(prompt).toContain('Still open, and not yours to judge: the frontend part by Dana')
    expect(prompt).toContain('Do not move the ticket')
    expect(prompt).not.toContain('move it to "Ready for QA"')
  })

  it('moves the ticket as usual without a hold', () => {
    expect(jobPrompt({ ticket: 'SHOP-1', kind: 'verify', input: { bugs: 'SHOP-2', pr: '7', moves: 'SHOP-2 to "Ready for QA"' } }, settings)).toContain('move it to the state named here, and to no other: SHOP-2 to "Ready for QA"')
  })
})

describe('failureLine', () => {
  it('skips tool warnings and shows the first real line', () => {
    expect(failureLine('WARNING: consider installing NumPy\n\nssh: connect to host dev-vm timed out')).toBe('ssh: connect to host dev-vm timed out')
    expect(failureLine('WARNING: only this')).toBe('WARNING: only this')
    expect(failureLine(null)).toBe('no answer')
  })
})

describe('improvement requests', () => {
  const settings = { fullstack: null, slackChannel: '#shop', auto: false }
  const item = (change: Record<string, unknown>) => ({ id: 'I-1', title: 'Filter by field', detail: '', link: '', status: 'todo', update: '', ...change })
  const found = (...items: Record<string, unknown>[]) => job({ kind: 'improvements', state: 'done', result: { items } })

  it('says only what is new or changed', () => {
    expect(jobSummary(found(item({}), item({ id: null }), item({ id: 'I-2', update: 'now agreed' })))).toBe('1 new, 1 changed · 3 requests on the list')
    expect(jobSummary(found(item({})))).toBe('nothing new · 1 requests on the list')
  })

  it('needs you only when something is new or changed', () => {
    expect(needsYou(found(item({ id: null })))).toBe(true)
    expect(needsYou(found(item({})))).toBe(false)
  })

  it('gives Claude the list it already has, and asks for proof before calling something built', () => {
    const prompt = jobPrompt(job({ kind: 'improvements', input: { known: '- I-1 [todo] Filter by field' } }), settings)
    expect(prompt).toContain('- I-1 [todo] Filter by field')
    expect(prompt).toContain('Somebody saying "done" in Slack is not enough')
    expect(jobPrompt(job({ kind: 'improvements', input: {} }), settings)).toContain('It is empty')
  })

  it('researches without changing anything, and builds as a draft pull request in the same session', () => {
    const input = { id: 'I-1', title: 'Filter by field', detail: 'Moran asked', link: 'https://slack/1' }
    expect(jobPrompt(job({ kind: 'research', subject: 'I-1', input }), settings)).toContain('Change nothing')
    expect(jobPrompt(job({ kind: 'build', subject: 'I-1', input }), settings)).toContain('Open the pull request as a draft')
    expect([keepsSession('research'), keepsSession('build'), laneOf(job({ kind: 'build', subject: 'I-1' }))]).toEqual([true, true, 'I-1'])
    expect(jobSummary(job({ kind: 'research', state: 'done', result: { worth: 'yes', effort: 'small', summary: 'Cheap and useful.' } }))).toBe('worth building, small effort: Cheap and useful.')
  })
})

describe('retrying a job', () => {
  it('asks Claude to continue from where it stopped, with the full task under it', async () => {
    const { retryPrompt } = await import('./jobs')
    const prompt = retryPrompt('Build improvement I-3.', "You've hit your Fable limit")
    expect(prompt.startsWith('This task was tried before and stopped: You\'ve hit your Fable limit')).toBe(true)
    expect(prompt).toContain('continue from where it stopped')
    expect(prompt.endsWith('Build improvement I-3.')).toBe(true)
  })
})

describe('one conversation for every bug question', () => {
  it('shows each bug only its own turns from the shared session, and old per-bug chats too', () => {
    const shared = (bug: string, message: string) => ({ id: message, ticket: 'SHOP-1', kind: 'chat' as const, subject: BUG_TALK, input: { bug, message }, state: 'done' as const, by: 'you' as const, createdAt: '', startedAt: null, finishedAt: null, result: null, answer: 'a', seen: true })
    const jobs = [shared('SHOP-2', 'why?'), shared('Negative bill accepted', 'how?'), { ...shared('SHOP-2', 'old'), subject: 'SHOP-2' }]
    expect(chatOf('SHOP-2', jobs).map((turn) => turn.question)).toEqual(['why?', 'old'])
    expect(chatOf('Negative bill accepted', jobs).map((turn) => turn.question)).toEqual(['how?'])
  })

  it('tells Claude to answer only and passes what the app knows', () => {
    const prompt = jobPrompt({ ticket: 'SHOP-1', kind: 'chat', input: { bug: 'Negative bill accepted', message: 'why?', context: 'Backend. Steps: 1. click' } }, settings)
    expect(prompt).toContain('do not change code')
    expect(prompt).toContain('Steps: 1. click')
  })
})

describe('the improvements Slack scan', () => {
  it('runs every 2 hours', () => {
    const scan = DAILY.find((entry) => entry.kind === 'improvements')
    expect(scan?.hours).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22])
    expect(dueAtHours(scan?.hours ?? [], new Date(2026, 11, 7, 10, 5).toISOString(), new Date(2026, 11, 7, 12, 1))).toBe(true)
    expect(dueAtHours(scan?.hours ?? [], new Date(2026, 11, 7, 12, 1).toISOString(), new Date(2026, 11, 7, 13, 30))).toBe(false)
  })
})

describe('keepStateOf: when a passed dev test must not move the ticket', () => {
  const ticket = (id: string, labels: string[], prs: number[]) => ({ id, labels, prs })
  const pr = (number: number, state: 'open' | 'closed' | 'merged') => ({ number, state })

  it('keeps a CS escalation where it is', () => {
    expect(keepStateOf(['ANCR-9150'], 14381, [ticket('ANCR-9150', ['Bug', 'CS Escalation'], [14381])], [pr(14381, 'merged')])).toBe(
      'ANCR-9150 is a CS escalation: escalations never go to Ready for QA. They stay In Progress until Matan moves them to Done.',
    )
  })

  it('keeps a ticket whose other pull requests are still open', () => {
    expect(keepStateOf(['ANCR-1'], 2, [ticket('ANCR-1', ['Bug'], [1, 2, 3])], [pr(1, 'open'), pr(2, 'merged'), pr(3, 'closed')])).toBe('ANCR-1 has pull requests still open: #1.')
  })

  it('says both reasons', () => {
    expect(keepStateOf(['ANCR-9150'], 14381, [ticket('ANCR-9150', ['CS Escalation'], [14371, 14381])], [pr(14371, 'open'), pr(14381, 'merged')])).toBe(
      'ANCR-9150 is a CS escalation: escalations never go to Ready for QA. They stay In Progress until Matan moves them to Done. ANCR-9150 has pull requests still open: #14371.',
    )
  })

  it('lets a plain bug with nothing else open move', () => {
    expect(keepStateOf(['ANCR-1'], 2, [ticket('ANCR-1', ['Bug'], [2])], [pr(2, 'merged')])).toBeNull()
  })

  it('tells the verify prompt to leave the state alone', () => {
    const prompt = jobPrompt({ kind: 'verify', ticket: 'ANCR-9150', input: { bugs: 'ANCR-9150', pr: '14381', keep: 'ANCR-9150 is a CS escalation.' } }, { fullstack: null, slackChannel: null, auto: true })
    expect(prompt).toContain('Do not move the ticket and do not change its state, whatever you find: ANCR-9150 is a CS escalation.')
    expect(prompt).not.toContain('move it to "Ready for QA"')
  })
})

describe('accounts a dev test uses in CI', () => {
  it('signs in with the standing secrets and never adds repo secrets', () => {
    const rule = devtestBranchRule('ANCR-8725')
    expect(rule).toContain('DEVTEST_VENDOR_EMAIL')
    expect(rule).toContain('Never create, change or ask for repo secrets')
    expect(rule).not.toContain('(setup, secrets, a flaky runner)')
  })
})

describe('where a dev-tested bug moves', () => {
  const qa = ['u-guy', 'u-noa']

  it('goes to Ready for QA only when someone who QAs opened it', () => {
    expect(moveTargetOf('u-guy', qa)).toBe('Ready for QA')
    expect(moveTargetOf('u-dev', qa)).toBe('Done')
    expect(moveTargetOf(null, qa)).toBe('Done')
    expect(moveTargetOf('u-guy', [])).toBe('Done')
  })

  it('names the target of each bug of the dev test', () => {
    const tickets = [{ id: 'ANCR-1', creatorId: 'u-guy', creator: 'Guy' }, { id: 'ANCR-2', creatorId: 'u-dev', creator: 'Dana' }]
    expect(movesOf(['ANCR-1', 'ANCR-2', 'ANCR-3'], tickets, qa)).toBe('ANCR-1 to "Ready for QA" (opened by Guy, who QAs it); ANCR-2 to "Done" (opened by Dana); ANCR-3 to "Done"')
  })

  it('tells the verify prompt the exact state per ticket', () => {
    const prompt = jobPrompt({ kind: 'verify', ticket: 'ANCR-8723', input: { bugs: 'ANCR-1', pr: '7', moves: 'ANCR-1 to "Done" (opened by Dana)' } }, { fullstack: null, slackChannel: null, auto: true })
    expect(prompt).toContain('move it to the state named here, and to no other: ANCR-1 to "Done" (opened by Dana)')
    expect(prompt).not.toContain('never to "Done"')
  })

  it('moves nothing when the app could not tell where', () => {
    const prompt = jobPrompt({ kind: 'verify', ticket: 'ANCR-8723', input: { bugs: 'ANCR-1', pr: '7' } }, { fullstack: null, slackChannel: null, auto: true })
    expect(prompt).toContain('Do not move the ticket')
  })
})

describe('dev tests that do not loop in CI', () => {
  const prompt = jobPrompt({ kind: 'verify', ticket: 'ANCR-8723', input: { bugs: 'ANCR-8725', pr: '14171', moves: 'ANCR-8725 to "Done"' } }, { fullstack: null, slackChannel: null, auto: true }, '/t/anchor-demo.mjs')

  it('starts a fresh session for every dev test, while a fix keeps the bug session', () => {
    expect(keepsSession('verify')).toBe(false)
    expect(keepsSession('fix')).toBe(true)
  })

  it('runs the specs on the machine first and pushes to CI once they pass there', () => {
    expect(prompt).toContain('green on this machine first')
  })

  it('reads sign-in codes and email content from the demo testing routes, the mailbox only as a fallback', () => {
    expect(prompt).toContain('login-otp')
    expect(prompt).toContain('/testing-notification/login-otp/')
    expect(prompt).toContain('/testing-notification/ng-notification/latest/')
    expect(prompt).toContain('~/.pr-review/devtest.env')
  })

  it('sets up through the API and reuses the helpers already in the repo', () => {
    expect(prompt).toContain('through the API')
    expect(prompt).toContain('helpers')
  })

  it('stops after three CI runs that fail because of the test itself', () => {
    expect(prompt).toContain('3 CI runs')
    expect(prompt).toContain('[step:ci]')
  })

  it('cleans up what it created on demo', () => {
    expect(prompt).toContain('Cancel the invoices')
  })

  it('writes the mailbox file the specs read, quoting each value', () => {
    expect(devtestEnvFile({ user: 'agent@x.com', appPassword: "ab'c d" })).toBe("GMAIL_USER='agent@x.com'\nGMAIL_APP_PASSWORD='ab'\\''c d'\n")
  })
})
