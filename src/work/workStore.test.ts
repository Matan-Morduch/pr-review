import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { emptyWork, type WorkItem } from './work'

// The sandbox's fakes stand in for ssh and the network: creating an item checks its machine, and that must never reach a real one.
const root = mkdtempSync(path.join(tmpdir(), 'work-data-'))
const dataDir = path.join(root, 'data')
mkdirSync(dataDir)
type WorkServer = typeof import('../../server/work.ts')
let server: WorkServer

beforeAll(async () => {
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  writeFileSync(path.join(dataDir, 'anchor-g__mono__1.review.json'), '{"keep":"me"}')
  writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ linearApiKey: 'made-up' }))
  server = await import('../../server/work.ts')
})

const AT = '2026-12-05T10:00:00.000Z'

describe('work store, with a scratch data folder', () => {
  it('adds the design canvas the ticket links to, so the team machine reads it before the first read of the ticket', async () => {
    writeFileSync(path.join(root, 'world.json'), JSON.stringify({ viewer: 'you', viewerName: 'You', people: [], prs: [], tickets: [{ id: 'ANCR-2713', title: 'Phase: Team members <> contacts sync', state: 'In Progress', description: 'Related to ANCR-2219 · CRM · [Handoff](<https://claude.ai/artifact/2haAgNxbwTJbGgypdq1FXv>)' }] }))
    const created = await server.createWork({ kind: 'ticket', links: ['https://linear.app/sayanchor/issue/ANCR-2713/phase'] })
    expect(created.title).toBe('Phase: Team members <> contacts sync')
    expect(created.links.map((link) => [link.kind, link.url])).toEqual([
      ['linear', 'https://linear.app/sayanchor/issue/ANCR-2713/phase'],
      ['canvas', 'https://claude.ai/artifact/2haAgNxbwTJbGgypdq1FXv'],
    ])
  })

  it('creates an item from links and notes, and finds the ticket in the Linear link', async () => {
    const created = await server.createWork({ kind: 'ticket', links: ['https://linear.app/sayanchor/issue/ANCR-8052/bulk', 'javascript:alert(1)'], notes: 'Read the canvas first' })
    expect(created.ticket).toBe('ANCR-8052')
    expect(created.links.map((link) => link.kind)).toEqual(['linear'])
    expect(created.machine).toBe('dev-vm')
    const listed = await server.listWork()
    expect(listed.items.map((item) => item.id)).toContain(created.id)
  })

  it('saves notes and links later, and refuses bad links', async () => {
    const created = await server.createWork({ kind: 'idea', notes: '' })
    const updated = await server.updateWork(created.id, { notes: 'Integration tests are slow', addLink: 'https://anchor.slack.com/archives/C1/p2' })
    expect(updated.notes).toBe('Integration tests are slow')
    expect(updated.links[0].kind).toBe('slack')
    await expect(server.updateWork(created.id, { addLink: 'file:///etc/passwd' })).rejects.toThrow('not a web link')
    await expect(server.updateWork('../../etc', { notes: 'x' })).rejects.toThrow('Unknown work item')
  })

  it('stores a file under a safe name and serves it back, never outside its folder', async () => {
    const created = await server.createWork({ kind: 'alert', links: ['https://anchor.slack.com/archives/C02GWV1PHM0/p1'] })
    const withFile = await server.addWorkFile(created.id, { name: '../../shot.png', type: 'image/png', data: Buffer.from('png-bytes').toString('base64') })
    expect(withFile.files.map((file) => file.name)).toEqual(['shot.png'])
    const served = await server.readWorkFile(created.id, 'shot.png', 'files')
    expect(served.type).toBe('image/png')
    expect(served.data.toString()).toBe('png-bytes')
    await expect(server.readWorkFile(created.id, '../work-alerts.json', 'files')).rejects.toThrow('Unknown file')
    await expect(server.addWorkFile(created.id, { name: 'empty.txt', data: '' })).rejects.toThrow('empty')
  })

  it('takes an own answer word for word, or a known option, nothing else', async () => {
    const created = await server.createWork({ kind: 'ticket', ticket: 'ANCR-1' })
    const file = path.join(dataDir, 'work', `${created.id}.json`)
    const stored = { ...emptyWork(created.id, 'ticket', 'dev-vm', AT), questions: [{ id: 'q1', question: 'Round?', why: '', options: [{ key: '1', label: 'Up', detail: '' }], recommended: '1', evidence: '', board: null }] }
    writeFileSync(file, JSON.stringify(stored))
    const own = await server.updateWork(created.id, { answer: { id: 'q1', own: '  Like the invoices  ' } })
    expect(own.answers[0]).toMatchObject({ id: 'q1', own: 'Like the invoices', choice: null })
    const chosen = await server.updateWork(created.id, { answer: { id: 'q1', choice: '1' } })
    expect(chosen.answers).toHaveLength(1)
    expect(chosen.answers[0].choice).toBe('1')
    await expect(server.updateWork(created.id, { answer: { id: 'q1', choice: '9' } })).rejects.toThrow('Pick an option')
    await expect(server.updateWork(created.id, { answer: { id: 'q7', choice: '1' } })).rejects.toThrow('Unknown question')
  })

  it('never touches the files that were already in the data folder', () => {
    expect(readdirSync(dataDir).sort()).toEqual(['alert-channels.json', 'anchor-g__mono__1.review.json', 'config.json', 'work'])
  })
})

describe('finding the questions again', () => {
  const question = (id: string, text: string) => ({ id, question: text, why: '', options: [], recommended: null, evidence: '', board: null })
  const before = (): WorkItem => ({
    ...emptyWork('w-abc123', 'ticket', 'dev-vm', AT),
    stage: 'plan',
    questions: [question('q1', 'Round?'), question('q2', 'Cap?'), question('q3', 'Email?')],
    answers: [
      { id: 'q1', choice: null, own: 'Up', at: AT, sentAt: null },
      { id: 'q2', choice: '1', own: null, at: AT, sentAt: null },
      { id: 'q3', choice: '2', own: null, at: AT, sentAt: AT },
    ],
  })

  it('replaces the questions, keeps an answer while its question reads the same or Claude left it out', () => {
    const next = server.applyResult(before(), 'clarify', 'done', 'Two settled.\n{"questions":[{"id":"q1","question":"Round?"},{"id":"q2","question":"Cap per invoice?"},{"id":"q4","question":"Which flag?"}]}', undefined, AT)
    expect(next.questions.map((entry) => entry.id)).toEqual(['q3', 'q1', 'q2', 'q4'])
    expect(next.answers.map((entry) => entry.id)).toEqual(['q1', 'q3'])
    expect(next.stage).toBe('clarify')
  })

  it('goes on to the plan when nothing is left to ask, with every answer still there', () => {
    const next = server.applyResult(before(), 'clarify', 'done', '{"questions":[]}', undefined, AT)
    expect(next.questions.map((entry) => entry.id)).toEqual(['q1', 'q2', 'q3'])
    expect(next.answers.map((entry) => entry.id)).toEqual(['q1', 'q2', 'q3'])
    expect(next.stage).toBe('plan')
  })

  it('keeps the old questions when Claude returns none in the right shape', () => {
    expect(server.applyResult(before(), 'clarify', 'done', 'Sorry.', undefined, AT).questions).toHaveLength(3)
  })
})

describe('applying a step result', () => {
  const base = (): WorkItem => ({ ...emptyWork('w-abc123', 'ticket', 'dev-vm', AT), step: { name: 'specify', status: 'running', startedAt: AT, finishedAt: null, error: null } })

  it('a failed step keeps everything and shows the error', () => {
    const next = server.applyResult(base(), 'specify', 'error', 'ssh failed', undefined, AT)
    expect(next.step?.status).toBe('error')
    expect(next.stage).toBe('understand')
    expect(next.messages.at(-1)).toMatchObject({ role: 'claude', failed: true, text: 'ssh failed' })
  })

  it('a design read that brings no board failed: the design stays unread and the reason shows', () => {
    const reading: WorkItem = { ...base(), step: { name: 'design', status: 'running', startedAt: AT, finishedAt: null, error: null } }
    const next = server.applyResult(reading, 'design', 'done', 'It belongs to another organization.\n{"boards": []}', undefined, AT)
    expect(next).toMatchObject({ designReadAt: null, design: [], step: { status: 'error', error: 'It belongs to another organization.' } })
    expect(next.messages.at(-1)).toMatchObject({ step: 'design', failed: true })
  })

  it('a design read with boards keeps them and marks the design read', () => {
    const reading: WorkItem = { ...base(), step: { name: 'design', status: 'running', startedAt: AT, finishedAt: null, error: null } }
    const next = server.applyResult(reading, 'design', 'done', 'Read.\n{"boards":[{"name":"Change role","title":"t","summary":"s","file":"Change-Role.html"}]}', undefined, AT)
    expect(next).toMatchObject({ designReadAt: AT, step: { status: 'done' } })
    expect(next.design.map((board) => board.name)).toEqual(['Change role'])
  })

  it('specify with questions goes to clarify; without questions straight to plan', () => {
    const withQuestions = server.applyResult(base(), 'specify', 'done', 'Spec written.\n{"specDir":"go/specs/x","questions":[{"id":"q1","question":"Round?","options":[{"label":"Up"}]}]}', undefined, AT)
    expect(withQuestions).toMatchObject({ stage: 'clarify', specDir: 'go/specs/x' })
    expect(withQuestions.messages.at(-1)?.text).toBe('Spec written.')
    const none = server.applyResult(base(), 'specify', 'done', '{"specDir":"go/specs/x","questions":[]}', undefined, AT)
    expect(none.stage).toBe('plan')
  })

  it('answers are marked sent; plan opens once every question has an answer', () => {
    const item: WorkItem = {
      ...base(),
      stage: 'clarify',
      questions: [{ id: 'q1', question: 'Round?', why: '', options: [], recommended: null, evidence: '', board: null }],
      answers: [{ id: 'q1', choice: null, own: 'Up', at: AT, sentAt: null }],
    }
    const next = server.applyResult(item, 'answer', 'done', '{"questions":[]}', undefined, AT)
    expect(next.answers[0].sentAt).toBe(AT)
    expect(next.stage).toBe('plan')
    const more = server.applyResult(item, 'answer', 'done', '{"questions":[{"id":"q2","question":"And the cap?"}]}', undefined, AT)
    expect(more.stage).toBe('clarify')
    expect(more.questions.map((question) => question.id)).toEqual(['q1', 'q2'])
  })

  it('a chat answer with a new split replaces the slices; one without keeps them', () => {
    const slice = { id: 'S1', title: 'Old', lane: 'go', dependsOn: [], tasks: 3, summary: '' }
    const item: WorkItem = { ...base(), stage: 'split', slices: [slice] }
    const resplit = server.applyResult(item, 'ask', 'done', 'Moved the return first.\n{"slices":[{"id":"S1","title":"The return","lane":"go","dependsOn":[],"tasks":4,"summary":""},{"id":"S2","title":"Readers","lane":"go","dependsOn":["S1"],"tasks":2,"summary":""}]}', undefined, AT)
    expect(resplit.slices.map((one) => one.title)).toEqual(['The return', 'Readers'])
    expect(resplit.messages.at(-1)?.text).toBe('Moved the return first.')
    expect(server.applyResult(item, 'ask', 'done', 'Just an answer.', undefined, AT).slices).toEqual([slice])
  })

  it('a stacked or subagent launch records only the slices Claude says it started', () => {
    const payload = { mode: 'stacked', parallel: 2, slices: ['S1', 'S2', 'S3'] }
    const answer = 'Started.\n{"started": ["S1"]}\nS1 is still being built.\n{"started": ["S1", "S2"]}\n{"slices": []}'
    expect(server.applyResult({ ...base(), slices: [] }, 'launch', 'done', answer, payload, AT).launch?.started).toEqual(['S1', 'S2'])
    expect(server.applyResult({ ...base(), slices: [] }, 'launch', 'done', 'No line.', payload, AT).launch?.started).toEqual([])
  })

  it('a launch result keeps the build goal', () => {
    const goal = { active: true, runs: 2, idle: 0, stopped: null }
    const item: WorkItem = { ...base(), slices: [], launch: { mode: 'stacked', parallel: 2, started: [], at: AT, goal } }
    expect(server.applyResult(item, 'launch', 'done', '{"started": ["S1"]}', { mode: 'stacked', parallel: 2, slices: ['S1'] }, AT).launch?.goal).toEqual(goal)
  })

  it('launch records the slices the lead says it started, all it was told when it says none; create-ticket turns an idea into a ticket', () => {
    const launched = server.applyResult({ ...base(), slices: [] }, 'launch', 'done', '{"started":["S1"]}', { mode: 'herdr', parallel: 3, slices: ['S1', 'F1'] }, AT)
    expect(launched.launch).toMatchObject({ mode: 'herdr', parallel: 3, started: ['S1'] })
    const unsaid = server.applyResult({ ...base(), slices: [] }, 'launch', 'done', 'Opened both.', { mode: 'herdr', parallel: 'fit', slices: ['S1', 'F1'] }, AT)
    expect(unsaid.launch).toMatchObject({ parallel: 'fit', started: ['S1', 'F1'] })
    expect(launched.stage).toBe('build')
    const idea = { ...emptyWork('w-def456', 'idea', 'dev-vm', AT) }
    const ticket = server.applyResult(idea, 'create-ticket', 'done', '{"created":"ANCR-9100"}', undefined, AT)
    expect(ticket).toMatchObject({ kind: 'ticket', ticket: 'ANCR-9100', stage: 'understand' })
  })

  it('a ticket made from an alert stays an investigation and only records the ticket', () => {
    const alert = { ...emptyWork('w-def456', 'alert', 'dev-vm', AT), stage: 'assess' }
    const drafted = server.applyResult(alert, 'idea-ticket', 'done', '{"ticket": {"title": "Explain the stuck payouts", "description": "d"}}', undefined, AT)
    expect(drafted.stage).toBe('assess')
    const created = server.applyResult(drafted, 'create-ticket', 'done', '{"created":"ANCR-9246"}', undefined, AT)
    expect(created).toMatchObject({ kind: 'alert', stage: 'assess', ticket: 'ANCR-9246' })
    expect(created.links.map((link) => link.url)).toContain('https://linear.app/sayanchor/issue/ANCR-9246')
  })

  it('an idea answer updates the idea page', () => {
    const idea = emptyWork('w-def456', 'idea', 'dev-vm', AT)
    const next = server.applyResult(idea, 'ask', 'done', 'Good point.\n{"idea":{"title":"Acceptance tests","problem":"slow","keep":["db"],"change":[],"open":[]}}', undefined, AT)
    expect(next.idea?.title).toBe('Acceptance tests')
    expect(next.stage).toBe('decide')
  })
})

describe('daily check timing (Israel time)', () => {
  it('runs once a day after 08:00', () => {
    expect(server.dailyCheckDue(new Date('2026-12-05T05:30:00Z'), null)).toBe(false)
    expect(server.dailyCheckDue(new Date('2026-12-05T06:30:00Z'), null)).toBe(true)
    expect(server.dailyCheckDue(new Date('2026-12-05T06:30:00Z'), '2026-12-05')).toBe(false)
    expect(server.dailyCheckDue(new Date('2026-12-06T06:30:00Z'), '2026-12-05')).toBe(true)
  })
})

describe('Claude names the work', () => {
  const task = (title = ''): WorkItem => ({ ...emptyWork('w-abc123', 'task', 'dev-vm', AT), title, notes: 'we have the entire go architecture project i am working on', task: null })

  it('takes the [title] line of an answer as the name and hides it', () => {
    const next = server.applyResult(task(), 'ask', 'done', '[title] Finish the Go architecture tickets outside Epic E\n\nHere is what I found.', undefined, AT)
    expect(next.title).toBe('Finish the Go architecture tickets outside Epic E')
    expect(next.messages.at(-1)?.text).toBe('Here is what I found.')
  })

  it('never renames work that already has a name', () => {
    const next = server.applyResult(task('My own name'), 'ask', 'done', '[title] Another name\n\nAnswer.', undefined, AT)
    expect(next.title).toBe('My own name')
    expect(next.messages.at(-1)?.text).toBe('Answer.')
  })
})

describe('decisions for the plan and the idea', () => {
  const card = (id: string, question: string) => `{"id": "${id}", "question": "${question}", "why": "", "options": [{"key": "1", "label": "Retry once"}, {"key": "2", "label": "Fail"}], "recommended": "1", "evidence": "", "risky": true}`

  it('turns a failing audit into decision cards and clears them once the plan passes', () => {
    const planned = server.applyResult(emptyWork('w-abc123', 'ticket', 'dev-vm', AT), 'plan', 'done', `Done.\n{"audits": [{"name": "architecture-readiness audit", "status": "needs-you", "note": "2 points"}], "decisions": [${card('a1', 'Lost race?')}]}`, undefined, AT)
    expect(planned.planDecisions.questions.map((question) => [question.id, question.risky])).toEqual([['a1', true]])
    const passed = server.applyResult({ ...planned, planDecisions: { ...planned.planDecisions, answers: [{ id: 'a1', choice: '1', own: null, at: AT, sentAt: null }] } }, 'plan', 'done', '{"audits": [{"name": "architecture-readiness audit", "status": "pass", "note": ""}], "decisions": []}', undefined, AT)
    expect(passed.planDecisions).toEqual({ questions: [], answers: [] })
  })

  it("keeps Claude's suggestion for the check of the whole feature, until a later plan says otherwise", () => {
    const planned = server.applyResult(emptyWork('w-abc123', 'ticket', 'dev-vm', AT), 'plan', 'done', '{"audits": [], "decisions": [], "demoCheck": {"on": false, "why": "Backend refactor, no behavior change"}}', undefined, AT)
    expect(planned.demoCheckAdvice).toEqual({ on: false, why: 'Backend refactor, no behavior change' })
    expect(server.applyResult(planned, 'plan', 'done', '{"audits": [], "decisions": []}', undefined, AT).demoCheckAdvice).toEqual({ on: false, why: 'Backend refactor, no behavior change' })
  })

  it('keeps idea questions from a chat answer and replaces them after decisions are sent', () => {
    const idea = emptyWork('w-abc123', 'idea', 'dev-vm', AT)
    const asked = server.applyResult(idea, 'ask', 'done', `Here.\n{"questions": [${card('i1', 'Which router?')}]}`, undefined, AT)
    expect(asked.ideaDecisions.questions.map((question) => question.id)).toEqual(['i1'])
    expect(asked.stage).toBe('decide')
    const decided = server.applyResult({ ...asked, ideaDecisions: { ...asked.ideaDecisions, answers: [{ id: 'i1', choice: '1', own: null, at: AT, sentAt: null }] } }, 'idea-decide', 'done', `Written.\n{"questions": [${card('i2', 'Keep integration tests?')}]}`, undefined, AT)
    expect(decided.ideaDecisions.questions.map((question) => question.id)).toEqual(['i2'])
    expect(decided.ideaDecisions.answers).toEqual([])
  })

  it('saves answers and accepts recommendations per scope', async () => {
    const created = await server.createWork({ kind: 'idea', notes: 'n' })
    const file = path.join(dataDir, 'work', `${created.id}.json`)
    writeFileSync(file, JSON.stringify({ ...created, ideaDecisions: { questions: [JSON.parse(card('i1', 'Which router?')), JSON.parse(card('i2', 'Keep?'))], answers: [] } }))
    const picked = await server.updateWork(created.id, { scope: 'idea', answer: { id: 'i2', choice: '2' } })
    expect(picked.ideaDecisions.answers.map((answer) => `${answer.id}:${answer.choice}`)).toEqual(['i2:2'])
    const accepted = await server.updateWork(created.id, { scope: 'idea', acceptRecommended: true })
    expect(accepted.ideaDecisions.answers.map((answer) => `${answer.id}:${answer.choice}`)).toEqual(['i2:2', 'i1:1'])
    await expect(server.updateWork(created.id, { scope: 'plan', answer: { id: 'i1', choice: '1' } })).rejects.toThrow('Unknown question')
  })
})

describe('a task driven from the chat', () => {
  const task = (): WorkItem => ({
    ...emptyWork('w-abc123', 'task', 'dev-vm', AT),
    stage: 'work',
    task: { plan: [{ id: 's1', title: 'Push', detail: '', asksFirst: true }], found: {}, questions: [], approvedAt: AT, reached: {}, report: null },
  })

  it('takes the task report from a chat answer', () => {
    const next = server.applyResult(task(), 'ask', 'done', 'Pushed #14420.\n[step:s1] pushed\n{"status": "waiting", "summary": "Cron done locally.", "waitingFor": "Add the hook to the shared fake, or leave the two doubles out", "tested": "", "logs": "", "prUrl": "https://github.com/o/r/pull/14420", "ticket": "ANCR-7100"}', undefined, AT)
    expect(next.task?.report).toMatchObject({ status: 'waiting', waitingFor: 'Add the hook to the shared fake, or leave the two doubles out' })
    expect(next.stage).toBe('work')
  })

  it('keeps the report when the chat answer is only an answer', () => {
    const before = { ...task(), task: { ...task().task!, report: { status: 'waiting' as const, summary: 'x', waitingFor: 'y', tested: '', logs: '', prUrl: null, ticket: null } } }
    expect(server.applyResult(before, 'ask', 'done', 'It is in cron/ports.', undefined, AT).task?.report?.waitingFor).toBe('y')
  })
})

describe('ticks on the Done checklist', () => {
  it('saves a tick for a flag or a repair, removes it, and ignores anything else', async () => {
    const created = await server.createWork({ kind: 'alert', notes: 'n' })
    const ticked = await server.updateWork(created.id, { closeTick: { id: 'repair:14371', on: true } })
    expect(ticked.closeTicks).toEqual(['repair:14371'])
    const both = await server.updateWork(created.id, { closeTick: { id: 'flag:SOME_FLAG', on: true } })
    expect(both.closeTicks).toEqual(['repair:14371', 'flag:SOME_FLAG'])
    const off = await server.updateWork(created.id, { closeTick: { id: 'repair:14371', on: false } })
    expect(off.closeTicks).toEqual(['flag:SOME_FLAG'])
    expect((await server.updateWork(created.id, { closeTick: { id: 'merged', on: true } })).closeTicks).toEqual(['flag:SOME_FLAG'])
  })

  it('takes the drafted reply and opens it for sending again', () => {
    const item = { ...emptyWork('w-abc123', 'alert', 'dev-vm', AT), replySentAt: AT, alert: { summary: 's', confidence: 'likely', why: '', cause: '', evidence: [], actions: [], next: 'fix', reply: 'old', slug: 'x' } } as unknown as WorkItem
    const next = server.applyResult(item, 'resolve-reply', 'done', 'Drafted.\n{"reply": "Fixed: ANCR-8419 previews the price on the bill date."}', undefined, AT)
    expect(next.alert?.reply).toBe('Fixed: ANCR-8419 previews the price on the bill date.')
    expect(next.replySentAt).toBeNull()
  })
})
