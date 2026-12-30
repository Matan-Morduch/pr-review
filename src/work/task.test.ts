import { describe, expect, it } from 'vitest'
import { afterTaskChat, extraSteps, hasOldPlan, parseTaskPlan, parseTaskReport, taskSteps, taskStartedAt, waitingStep, type TaskState } from './task'
import { askPrompt, taskContinuePrompt, taskPlanPrompt, taskRunPrompt } from './prompts'

const planAnswer = JSON.stringify({
  plan: [
    { title: 'Find the ticket', detail: 'From the PR title and the thread', asksFirst: false },
    { title: 'Push the updated branch', detail: 'Rebase on master and push', asksFirst: true },
  ],
  found: { ticket: 'ANCR-7001', pr: 'https://github.com/anchor-g/mono/pull/13001' },
  questions: ['Which demo vendor should I use?'],
})

describe('the plan of a task', () => {
  it('reads the steps, what Claude found and its questions', () => {
    expect(parseTaskPlan(`Here is the plan.\n${planAnswer}`)).toEqual({
      plan: [
        { id: 's1', title: 'Find the ticket', detail: 'From the PR title and the thread', asksFirst: false },
        { id: 's2', title: 'Push the updated branch', detail: 'Rebase on master and push', asksFirst: true },
      ],
      found: { ticket: 'ANCR-7001', pr: 'https://github.com/anchor-g/mono/pull/13001' },
      questions: ['Which demo vendor should I use?'],
    })
    expect(parseTaskPlan('no plan')).toBeNull()
  })
})

describe('the report of a task run', () => {
  it('reads whether it is done or waits for you, and on what', () => {
    expect(parseTaskReport(JSON.stringify({ status: 'waiting', summary: 'Tested on demo: works.', waitingFor: 'Push the rebased branch to #13001?', tested: 'demo flow', logs: '12 users, no errors', prUrl: 'https://github.com/anchor-g/mono/pull/13001', ticket: 'ANCR-7001' }))).toEqual({
      status: 'waiting',
      summary: 'Tested on demo: works.',
      waitingFor: 'Push the rebased branch to #13001?',
      tested: 'demo flow',
      logs: '12 users, no errors',
      prUrl: 'https://github.com/anchor-g/mono/pull/13001',
      ticket: 'ANCR-7001',
      options: [],
      recommended: null,
    })
    expect(parseTaskReport(JSON.stringify({ status: 'weird', summary: 'x' }))?.status).toBe('blocked')
  })
})

describe('progress of a task', () => {
  const plan = parseTaskPlan(planAnswer)?.plan ?? []

  it('marks the steps Claude reported, and the one it is on', () => {
    expect(taskSteps(plan, { s1: 'ANCR-7001' }, 'running', null).map((step) => [step.key, step.state, step.note])).toEqual([
      ['s1', 'done', 'ANCR-7001'],
      ['s2', 'now', ''],
    ])
  })

  it('a step waiting for your yes shows as waiting on you', () => {
    expect(taskSteps(plan, { s1: 'x' }, 'done', { status: 'waiting', summary: '', waitingFor: 'Push?', tested: '', logs: '', prUrl: null, ticket: null }).map((step) => step.state)).toEqual(['done', 'waiting'])
  })

  it('a later step reported done means the steps before it are done too; what waits comes after it', () => {
    const three = [...plan, { id: 's3', title: 'Open the PR', detail: '', asksFirst: true }]
    const waiting = { status: 'waiting' as const, summary: '', waitingFor: 'Which first?', tested: '', logs: '', prUrl: null, ticket: null }
    expect(taskSteps(three, { s2: 'x' }, 'done', waiting).map((step) => [step.state, step.note])).toEqual([['done', 'done before step 2'], ['done', 'x'], ['waiting', '']])
    expect(taskSteps(three, { s3: 'x' }, 'done', waiting).map((step) => step.state)).toEqual(['done', 'done', 'done'])
    expect(waitingStep(three, { s3: 'x' })).toBe(-1)
    expect(waitingStep(three, { s1: 'x' })).toBe(1)
  })

  it('steps Claude did beyond the plan are listed in the order it did them', () => {
    expect(extraSteps(plan, { s1: 'a', 'pr-11657': 'Description of #11657 corrected', s2: 'b', 'test-session': 'The test session started' })).toEqual([
      { key: 'pr-11657', note: 'Description of #11657 corrected' },
      { key: 'test-session', note: 'The test session started' },
    ])
    expect(extraSteps(plan, { s1: 'a' })).toEqual([])
  })

  it('a finished task has every step done', () => {
    expect(taskSteps(plan, {}, 'done', { status: 'done', summary: '', waitingFor: '', tested: '', logs: '', prUrl: null, ticket: null }).map((step) => step.state)).toEqual(['done', 'done'])
  })
})

describe('task prompts', () => {
  it('planning reads only and returns a plan', () => {
    const prompt = taskPlanPrompt()
    expect(prompt).toContain('Read only')
    expect(prompt).toContain('"asksFirst"')
  })

  it('running follows the approved plan, reports each step and stops before writes outside the machine', () => {
    const prompt = taskRunPrompt([{ id: 's1', title: 'Find the ticket', detail: '', asksFirst: false }, { id: 's2', title: 'Push', detail: '', asksFirst: true }], 'Use vendor Acme')
    expect(prompt).toContain('[step:s1]')
    expect(prompt).toContain('s2. Push (ask Matan first)')
    expect(prompt).toContain('Use vendor Acme')
    expect(prompt).toContain('status "waiting"')
    expect(prompt).toContain('Never merge')
  })

  it('continuing says what Matan approved', () => {
    expect(taskContinuePrompt('Push the rebased branch to #13001?', 'yes, but squash first')).toContain('Matan said yes to: Push the rebased branch to #13001?')
  })
})

describe('every task has a Linear ticket', () => {
  it('the plan always starts by finding the ticket, or creating one when there is none', () => {
    const prompt = taskPlanPrompt()
    expect(prompt).toContain('first step')
    expect(prompt).toContain('create one')
  })

  it('running may create the ticket without asking, and nothing else without asking', () => {
    const prompt = taskRunPrompt([{ id: 's1', title: 'Find or create the ticket', detail: '', asksFirst: false }], '')
    expect(prompt).toContain('Creating the Linear ticket for this task does not ask first')
  })
})

describe('a task that waits on a choice', () => {
  it('reads the options and the recommended one', () => {
    const report = parseTaskReport('{"status": "waiting", "summary": "s", "waitingFor": "Which way for the two race doubles?", "options": [{"key": "1", "label": "Add the hook", "detail": "changes shared test code"}, {"key": "2", "label": "Leave them out"}, {"label": ""}], "recommended": "1"}')
    expect(report?.options).toEqual([
      { key: '1', label: 'Add the hook', detail: 'changes shared test code' },
      { key: '2', label: 'Leave them out', detail: '' },
    ])
    expect(report?.recommended).toBe('1')
  })

  it('has no options for a plain yes', () => {
    const report = parseTaskReport('{"status": "waiting", "summary": "s", "waitingFor": "Push the branch"}')
    expect(report?.options).toEqual([])
    expect(report?.recommended).toBeNull()
  })
})

describe('a task that moves on in the chat', () => {
  const AT = '2026-12-30T09:00:00.000Z'
  const EARLIER = '2026-12-29T18:10:00.000Z'
  const waiting: TaskState = { plan: parseTaskPlan(planAnswer)?.plan ?? [], found: { ticket: 'ANCR-7001' }, questions: ['Which vendor?'], approvedAt: null, reached: {}, report: null }
  const session = { name: 'ab-1-h1', machine: 'homebox', branch: 'me/ab-1-h1', at: EARLIER }

  it('counts as started once a session of it opened, also without the button', () => {
    expect(taskStartedAt({ task: waiting })).toBeNull()
    expect(taskStartedAt({ task: waiting, sessions: [{ ...session, error: 'no room' }] })).toBeNull()
    expect(taskStartedAt({ task: waiting, sessions: [session] })).toBe(EARLIER)
    expect(taskStartedAt({ task: { ...waiting, approvedAt: AT }, sessions: [session] })).toBe(AT)
    expect(taskStartedAt({ task: null, sessions: [session] })).toBeNull()
  })

  it('its plan is an old one until Claude sends the plan it follows now', () => {
    expect(hasOldPlan({ task: waiting })).toBe(false)
    expect(hasOldPlan({ task: waiting, sessions: [session] })).toBe(true)
    expect(hasOldPlan({ task: { ...waiting, approvedAt: AT }, sessions: [session] })).toBe(false)
  })

  it('a plain answer changes nothing', () => {
    expect(afterTaskChat(waiting, 'Two rules are left.', null, AT)).toEqual(waiting)
  })

  it('a changed plan replaces the old one and still waits for the button', () => {
    const next = afterTaskChat({ ...waiting, reached: { s2: 'x' } }, JSON.stringify({ plan: [{ title: 'One PR per rule', detail: '', asksFirst: false }], questions: [] }), null, AT)
    expect(next).toMatchObject({ plan: [{ id: 's1', title: 'One PR per rule' }], questions: [], found: { ticket: 'ANCR-7001' }, approvedAt: null, reached: {} })
  })

  it('a go given in the chat starts it, and done steps are ticked', () => {
    const answer = JSON.stringify({ started: true, plan: [{ title: 'Read the list', done: true }, { title: 'One PR per rule' }] })
    expect(afterTaskChat(waiting, answer, null, AT)).toMatchObject({ approvedAt: AT, reached: { s1: '' }, plan: [{ id: 's1' }, { id: 's2' }] })
    expect(afterTaskChat(waiting, JSON.stringify({ started: true }), null, AT)).toMatchObject({ approvedAt: AT, plan: waiting.plan })
  })

  it('a new plan of a task its sessions already build keeps the time it started', () => {
    expect(afterTaskChat(waiting, JSON.stringify({ plan: [{ title: 'One PR per rule' }] }), EARLIER, AT).approvedAt).toBe(EARLIER)
    expect(afterTaskChat(waiting, 'Just an answer.', EARLIER, AT).approvedAt).toBeNull()
  })

  it('a report starts it too, and may come with a plan', () => {
    const answer = JSON.stringify({ status: 'done', summary: 'All open.', plan: [{ title: 'One PR per rule', done: true }] })
    expect(afterTaskChat(waiting, answer, null, AT)).toMatchObject({ approvedAt: AT, report: { status: 'done' }, plan: [{ title: 'One PR per rule' }], reached: { s1: '' } })
  })

  it('the chat tells Claude how to send the plan, and when the shown one is old', () => {
    const chat = (task: Parameters<typeof askPrompt>[4]) => askPrompt('make one PR per rule', '', null, false, task)
    expect(chat('plan')).toContain('"started"')
    expect(chat('plan')).toContain('not approved')
    expect(chat(true)).toContain('"plan"')
    expect(chat(true)).not.toContain('out of date')
    expect(chat('old-plan')).toContain('out of date')
    expect(chat(false)).not.toContain('"plan"')
  })

  it('the chat may open and make claude.ai pages, and says when a link is refused', () => {
    expect(askPrompt('make a page', '', null)).toContain('claude-artifacts')
    expect(askPrompt('make a page', '', null)).toContain('refused')
  })
})
