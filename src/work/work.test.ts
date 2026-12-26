import { describe, expect, it } from 'vitest'
import {
  answerText,
  answersText,
  branchFor,
  canvasLinksIn,
  cleanLink,
  emptyWork,
  linkKind,
  markContextSent,
  parseAlert,
  parseAudits,
  parseCheck,
  parseCreatedTicket,
  parseDesign,
  parseFix,
  parseIdea,
  parseQuestions,
  parseSlices,
  parseSpecDir,
  parseTicketDraft,
  parseUnderstand,
  pickMachine,
  readySlices,
  stackOrder,
  safeFileName,
  shapeWork,
  ticketOfLinks,
  ticketOfText,
  titleOf,
  unsentContext,
  titleFromAnswer,
} from './work'
import { answerPrompt, askPrompt, clarifyAgainPrompt, ideaDecidePrompt, ideaTicketPrompt, planPrompt, specifyPrompt, workIntro } from './prompts'

const AT = '2026-12-05T10:00:00.000Z'
const devVm = { id: 'dev-vm', name: 'dev-vm', host: 'dev-vm' }
const anchorMac = { id: 'anchor-mac', name: 'anchor-mac', host: 'anchor-mac', account: 'team' as const }

describe('links', () => {
  it('knows each kind of link', () => {
    expect(linkKind('https://linear.app/sayanchor/issue/ANCR-8052/bulk')).toBe('linear')
    expect(linkKind('https://anchor.slack.com/archives/C02GWV1PHM0/p1733400000000000')).toBe('slack')
    expect(linkKind('https://anchor.sentry.io/issues/123/')).toBe('sentry')
    expect(linkKind('https://claude.ai/artifact/EtQdq5mFqpxtGLHTjscuxy')).toBe('canvas')
    expect(linkKind('https://claude.ai/design/p/abc')).toBe('canvas')
    expect(linkKind('https://github.com/anchor-g/mono/pull/13366')).toBe('pr')
    expect(linkKind('https://example.com/x')).toBe('other')
    expect(linkKind('not a url')).toBe('other')
  })

  it('finds the design canvas links a ticket description names', () => {
    const description = 'Related to [ANCR-2219](<https://linear.app/sayanchor/issue/ANCR-2219/x>) · CRM · [Handoff](<https://claude.ai/artifact/2haAgNxbwTJbGgypdq1FXv>)\nAlso https://claude.ai/design/p/abc?file=Board.dc.html, again [here](https://claude.ai/artifact/2haAgNxbwTJbGgypdq1FXv).'
    expect(canvasLinksIn(description)).toEqual(['https://claude.ai/artifact/2haAgNxbwTJbGgypdq1FXv', 'https://claude.ai/design/p/abc?file=Board.dc.html'])
    expect(canvasLinksIn('See https://claude.ai/chat/123 and https://example.com/artifact/x')).toEqual([])
  })

  it('accepts only http and https links of sane length', () => {
    expect(cleanLink('  https://linear.app/x  ')).toBe('https://linear.app/x')
    expect(cleanLink('javascript:alert(1)')).toBeNull()
    expect(cleanLink('file:///etc/passwd')).toBeNull()
    expect(cleanLink(`https://x.com/${'a'.repeat(2100)}`)).toBeNull()
    expect(cleanLink(42)).toBeNull()
  })

  it('finds the ticket in a Linear link or in text', () => {
    expect(ticketOfLinks([{ url: 'https://example.com' }, { url: 'https://linear.app/sayanchor/issue/ancr-8052/bulk' }])).toBe('ANCR-8052')
    expect(ticketOfLinks([{ url: 'https://example.com' }])).toBeNull()
    expect(ticketOfText('see ANCR-9012 please')).toBe('ANCR-9012')
    expect(ticketOfText('nothing here')).toBeNull()
  })
})

describe('file names', () => {
  it('keeps a plain name and strips folders', () => {
    expect(safeFileName('Screenshot 2026-12-05 at 15.02.40.png')).toBe('Screenshot 2026-12-05 at 15.02.40.png')
    expect(safeFileName('../../etc/passwd')).toBe('passwd')
    expect(safeFileName('C:\\Users\\me\\notes.txt')).toBe('notes.txt')
  })

  it('refuses names that are only dots or empty', () => {
    expect(safeFileName('..')).toBeNull()
    expect(safeFileName('')).toBeNull()
    expect(safeFileName('...hidden')).toBe('hidden')
  })
})

describe('which machine runs what', () => {
  it('ticket and idea work runs on the project machine', () => {
    expect(pickMachine('ticket', [devVm, anchorMac], devVm)).toEqual({ machine: devVm, warning: null })
    expect(pickMachine('idea', [devVm, anchorMac], devVm)).toEqual({ machine: devVm, warning: null })
  })

  it('alerts, design reads and checks run on the team machine', () => {
    expect(pickMachine('alert', [devVm, anchorMac], devVm).machine).toBe(anchorMac)
    expect(pickMachine('design', [devVm, anchorMac], devVm).machine).toBe(anchorMac)
    expect(pickMachine('check', [devVm, anchorMac], devVm).machine).toBe(anchorMac)
  })

  it('alerts run on the machine chosen for investigations, design reads stay on the team machine', () => {
    const homebox = { id: 'homebox', name: 'homebox', host: 'matan@homebox' }
    expect(pickMachine('alert', [devVm, anchorMac, homebox], devVm, homebox)).toEqual({ machine: homebox, warning: null })
    expect(pickMachine('design', [devVm, anchorMac, homebox], devVm, homebox).machine).toBe(anchorMac)
  })

  it('without a team machine it says so and uses the project machine, never silently', () => {
    const pick = pickMachine('alert', [devVm], devVm)
    expect(pick.machine).toBe(devVm)
    expect(pick.warning).toContain('Alerts are investigated on the machine with the team account, and you have none. Add one in Settings › Connections and choose “The team account”. For now dev-vm does it, with your own account.')
  })
})

describe('reading answers', () => {
  it('drops the final JSON from the text shown to Matan', () => {
    expect(answerText('Here is what I found.\n\n{"alert": {"summary": "x"}}')).toBe('Here is what I found.')
    expect(answerText('Done.\n```json\n{"a": 1}')).toBe('Done.')
    expect(answerText('Done.\n```json\n{"a": 1}\n```')).toBe('Done.')
    expect(answerText('Use {curly} braces {x')).toBe('Use {curly} braces {x')
    expect(answerText('No json at all')).toBe('No json at all')
  })

  it('design boards: good, partial, broken', () => {
    expect(parseDesign('{"boards":[{"name":"Sources","title":"Where prices come from","summary":"s","file":"Sources.html"}]}')).toEqual([
      { name: 'Sources', title: 'Where prices come from', summary: 's', file: 'Sources.html' },
    ])
    expect(parseDesign('{"boards":[{"title":"no name"}]}')).toBeNull()
    expect(parseDesign('sorry, could not open it')).toBeNull()
  })

  it('understand: keeps complete parts, drops broken ones', () => {
    const answer = JSON.stringify({
      understand: {
        summary: 'Bulk create prices from history',
        parts: [{ title: 'Pick sources', text: 'The SP picks...', board: 'Sources' }, { title: 'no text' }],
        edgeCases: [{ when: 'service canceled', then: 'still gives its price', source: 'Slack 1 Dec' }, { when: 'x' }],
        unclear: ['rounding', 3],
      },
    })
    const parsed = parseUnderstand(answer)
    expect(parsed?.parts).toHaveLength(1)
    expect(parsed?.edgeCases).toHaveLength(1)
    expect(parsed?.unclear).toEqual(['rounding'])
    expect(parseUnderstand('{"understand": {}}')).toBeNull()
    expect(parseUnderstand('broken {')).toBeNull()
  })

  it('questions: at most 3 options each; an empty list is a valid answer', () => {
    const parsed = parseQuestions(
      JSON.stringify({
        questions: [{ id: 'q1', question: 'Round how?', options: [{ label: 'Up' }, { label: 'Down' }, { label: 'Nearest' }, { label: 'Extra' }], recommended: '3' }, { id: 'q2' }],
      }),
    )
    expect(parsed).toHaveLength(1)
    expect(parsed?.[0].options.map((option) => option.key)).toEqual(['1', '2', '3'])
    expect(parseQuestions('{"questions": []}')).toEqual([])
    expect(parseQuestions('no answer')).toBeNull()
  })

  it('spec dir must be a plain relative path', () => {
    expect(parseSpecDir('{"specDir":"go/specs/20261205-bulk"}')).toBe('go/specs/20261205-bulk')
    expect(parseSpecDir('{"specDir":"../../etc"}')).toBeNull()
    expect(parseSpecDir('{"specDir":"a; rm -rf /"}')).toBeNull()
  })

  it('audits: anything but pass needs Matan', () => {
    expect(parseAudits('{"audits":[{"name":"cross-spec","status":"pass"},{"name":"tasks","status":"weird"}]}').map((audit) => audit.status)).toEqual(['pass', 'needs-you'])
    expect(parseAudits('nothing')).toEqual([])
  })

  it('slices: needs id and title; ready ones have no open dependency', () => {
    const slices = parseSlices(
      JSON.stringify({
        slices: [
          { id: 'S1', title: 'Store', lane: 'go', tasks: 4 },
          { id: 'S2', title: 'API', lane: 'go', dependsOn: ['S1'], tasks: 3 },
          { id: 'F1', title: 'Screen', lane: 'frontend', dependsOn: ['X9'] },
          { id: 'bad id!', title: 'x' },
        ],
      }),
    )
    expect(slices?.map((slice) => slice.id)).toEqual(['S1', 'S2', 'F1'])
    expect(readySlices(slices ?? [], []).map((slice) => slice.id)).toEqual(['S1', 'F1'])
    expect(readySlices(slices ?? [], ['S1']).map((slice) => slice.id)).toEqual(['S2', 'F1'])
    expect(stackOrder(slices ?? [], []).map((slice) => slice.id)).toEqual(['S1', 'S2', 'F1'])
    expect(stackOrder(slices ?? [], ['S1']).map((slice) => slice.id)).toEqual(['S2', 'F1'])
    const tangled = [
      { id: 'F1', title: 'Screen', lane: 'frontend', dependsOn: ['S2'], tasks: 1, summary: '' },
      { id: 'S2', title: 'API', lane: 'go', dependsOn: ['S1'], tasks: 1, summary: '' },
      { id: 'S1', title: 'Store', lane: 'go', dependsOn: [], tasks: 1, summary: '' },
    ]
    expect(stackOrder(tangled, []).map((slice) => slice.id)).toEqual(['S1', 'S2', 'F1'])
    expect(parseSlices('{"slices": []}')).toBeNull()
  })

  it('idea, ticket draft, created ticket', () => {
    expect(parseIdea('{"idea":{"title":"Acceptance tests","problem":"slow","keep":["db tests"],"change":[],"open":["which?"]}}')?.keep).toEqual(['db tests'])
    expect(parseIdea('{"idea":{}}')).toBeNull()
    expect(parseTicketDraft('{"ticket":{"title":"T","description":"D"}}')).toEqual({ title: 'T', description: 'D' })
    expect(parseTicketDraft('{"ticket":{"title":"T"}}')).toBeNull()
    expect(parseCreatedTicket('{"created":"ancr-9100"}')).toBe('ANCR-9100')
    expect(parseCreatedTicket('{"created":"nope"}')).toBeNull()
  })

  it('alert findings fall back to safe values', () => {
    const alert = parseAlert('{"alert":{"summary":"KYB 400","confidence":"maybe","next":"rewrite","slug":"Bad Slug!"}}')
    expect(alert).toMatchObject({ summary: 'KYB 400', confidence: 'unsure', next: 'nothing', slug: 'alert' })
    expect(parseAlert('{"alert":{}}')).toBeNull()
  })

  it('alert findings carry why, what to do, evidence by source, and what was not checked', () => {
    const alert = parseAlert(
      JSON.stringify({
        alert: {
          summary: 'S',
          why: 'Because QuickBooks applied payments.',
          actions: [{ who: 'CS', text: 'Ask the client to unapply Payment 633.' }, { who: '', text: '' }, { text: 'Add the payment id to the error.' }],
          evidence: [{ fact: '7 invoices paid in Anchor', source: 'db' }, { fact: 'Invoice 661 balance 0', source: 'logs' }, { fact: 'x', source: 'rumour' }],
          notChecked: 'Sentry',
        },
      }),
    )
    expect(alert).toMatchObject({
      why: 'Because QuickBooks applied payments.',
      actions: [
        { who: 'CS', text: 'Ask the client to unapply Payment 633.' },
        { who: '', text: 'Add the payment id to the error.' },
      ],
      evidence: [
        { fact: '7 invoices paid in Anchor', source: 'db' },
        { fact: 'Invoice 661 balance 0', source: 'logs' },
        { fact: 'x', source: 'other' },
      ],
      notChecked: 'Sentry',
    })
  })

  it('a chat answer on an investigation may update its findings', async () => {
    const { askPrompt } = await import('./prompts')
    expect(askPrompt('check the db', '', null, true)).toContain('"alert"')
    expect(askPrompt('check the db', '', null, false)).not.toContain('"alert"')
    expect(askPrompt('re-split it', '', null, false, false, true)).toContain('work-split.md')
    expect(askPrompt('re-split it', '', null, false, false, true)).toContain('"slices"')
    expect(askPrompt('re-split it', '', null, false, false, false)).not.toContain('"slices"')
  })

  it('fix result accepts only a GitHub PR link', () => {
    expect(parseFix('{"fix":{"verdict":"verified","pr":"https://github.com/anchor-g/mono/pull/1","summary":"ok"}}')?.pr).toBe('https://github.com/anchor-g/mono/pull/1')
    expect(parseFix('{"fix":{"verdict":"verified","pr":"https://evil.example/pull/1"}}')?.pr).toBeNull()
    expect(parseFix('{"fix":{"verdict":"meh"}}')).toBeNull()
  })

  it('check: agree, differs, or error when the answer is unclear', () => {
    expect(parseCheck('{"check":{"status":"agree","differences":[]}}', AT)).toEqual({ status: 'agree', differences: [], at: AT })
    expect(parseCheck('{"check":{"status":"differs","differences":[{"where":"Sources","spec":"a","design":"b","suggestion":"c"}]}}', AT).differences).toHaveLength(1)
    expect(parseCheck('oops', AT).status).toBe('error')
  })
})

describe('context Matan adds', () => {
  it('sends only what is new, and the whole notes text when it changed', () => {
    const item = {
      ...emptyWork('w-abc123', 'ticket', 'dev-vm', AT),
      notes: 'Moran said rounding is up',
      notesAt: AT,
      links: [
        { url: 'https://linear.app/a/issue/ANCR-1', kind: 'linear' as const, addedAt: AT, sentAt: AT },
        { url: 'https://anchor.slack.com/archives/C1/p1', kind: 'slack' as const, addedAt: AT, sentAt: null },
      ],
      files: [{ name: 'shot.png', size: 10, type: 'image/png', addedAt: AT, sentAt: null }],
    }
    const text = unsentContext(item, '~/.pr-review/work/w-abc123/files')
    expect(text).toContain('anchor.slack.com')
    expect(text).not.toContain('ANCR-1 ')
    expect(text).toContain('Moran said rounding is up')
    expect(text).toContain('shot.png')
    const sent = markContextSent(item, AT)
    expect(unsentContext(sent, 'x')).toBe('')
  })

  it('passes Matan’s own answer word for word', () => {
    const questions = [{ id: 'q1', question: 'Round how?', why: '', options: [{ key: '1', label: 'Up', detail: '' }], recommended: null, evidence: '', board: null }]
    const text = answersText(questions, [{ id: 'q1', choice: null, own: 'Round half to even, like the invoices do', at: AT, sentAt: null }])
    expect(text).toContain('Round half to even, like the invoices do')
    expect(answersText(questions, [{ id: 'q1', choice: '1', own: null, at: AT, sentAt: null }])).toContain('Option 1: Up')
    expect(answersText(questions, [{ id: 'q1', choice: '1', own: null, at: AT, sentAt: AT }])).toBe('')
  })
})

describe('stored work items', () => {
  it('loads an older item without the newer fields', () => {
    const shaped = shapeWork({ id: 'w-abc123', kind: 'idea', notes: 'x', createdAt: AT })
    expect(shaped?.questions).toEqual([])
    expect(shaped?.notes).toBe('x')
    expect(shaped?.stage).toBe('explore')
  })

  it('refuses a bad id or kind', () => {
    expect(shapeWork({ id: '../x', kind: 'idea' })).toBeNull()
    expect(shapeWork({ id: 'w-abc123', kind: 'other' })).toBeNull()
    expect(shapeWork(null)).toBeNull()
  })

  it('titles and branches', () => {
    const item = emptyWork('w-abc123', 'ticket', 'dev-vm', AT)
    expect(titleOf(item)).toBe('A new ticket')
    expect(titleOf({ ...item, ticket: 'ANCR-8052' })).toBe('ANCR-8052')
    expect(titleOf({ ...item, notes: '\nConvert integration tests\nmore' })).toBe('Convert integration tests')
    expect(branchFor({ ...item, ticket: 'ANCR-8052' })).toBe('matan/ancr-8052-work')
    expect(branchFor({ ...item, kind: 'alert' })).toBe('matan/alert-abc123')
  })
})

describe('alert list', () => {
  it('keeps alerts with a Slack link, newest first', async () => {
    const { parseAlerts } = await import('./work')
    const alerts = parseAlerts(
      JSON.stringify({
        alerts: [
          { channel: '#production', link: 'https://anchor.slack.com/archives/C02GWV1PHM0/p1', at: '2026-12-05T08:00:00Z', title: 'Old', source: 'sentry' },
          { channel: '#rnd-escalations', link: 'https://anchor.slack.com/archives/C0601301CJV/p2', at: '2026-12-05T09:00:00Z', title: 'New', source: 'robot' },
          { channel: '#production', link: 'https://evil.example/x', at: '2026-12-05T10:00:00Z', title: 'Bad link' },
        ],
      }),
    )
    expect(alerts?.map((alert) => alert.title)).toEqual(['New', 'Old'])
    expect(alerts?.[0].source).toBe('other')
    expect(parseAlerts('nothing')).toBeNull()
  })

  it('leaves out alerts marked done with a green check or declined with a red X', async () => {
    const { parseAlerts } = await import('./work')
    const link = (n: number) => `https://anchor.slack.com/archives/C02GWV1PHM0/p${n}`
    const alerts = parseAlerts(
      JSON.stringify({
        alerts: [
          { channel: '#production', link: link(1), at: '2026-12-05T08:00:00Z', title: 'Open', mark: 'none' },
          { channel: '#production', link: link(2), at: '2026-12-05T08:00:00Z', title: 'Done', mark: 'done' },
          { channel: '#production', link: link(3), at: '2026-12-05T08:00:00Z', title: 'Declined', mark: 'declined' },
          { channel: '#production', link: link(4), at: '2026-12-05T08:00:00Z', title: 'No mark given' },
        ],
      }),
    )
    expect(alerts?.map((alert) => alert.title).sort()).toEqual(['No mark given', 'Open'])
  })

  it('hides the alerts you removed from the list', async () => {
    const { visibleAlerts } = await import('./work')
    const alert = (link: string) => ({ channel: '#production', link, at: '', title: link, source: 'other' as const, handled: false })
    expect(visibleAlerts([alert('a'), alert('b')], ['a']).map((entry) => entry.link)).toEqual(['b'])
  })
})

describe('order of the alerts', () => {
  it('puts escalations first, newest first within each group', async () => {
    const { orderAlerts } = await import('./work')
    const alert = (channel: string, at: string) => ({ channel, escalation: channel === '#urgent', link: `${channel}${at}`, at, title: '', source: 'other' as const, handled: false })
    const ordered = orderAlerts([alert('#production', '2026-12-05T10:00:00Z'), alert('#urgent', '2026-12-04T10:00:00Z'), alert('#production', '2026-12-05T12:00:00Z'), alert('#urgent', '2026-12-05T09:00:00Z')])
    expect(ordered.map((entry) => `${entry.channel} ${entry.at.slice(8, 13)}`)).toEqual(['#urgent 05T09', '#urgent 04T10', '#production 05T12', '#production 05T10'])
  })
})

describe('investigating an alert', () => {
  it('marks the alert with eyes in Slack, and writes nothing else there', async () => {
    const { investigatePrompt } = await import('./prompts')
    expect(investigatePrompt()).toContain(':eyes:')
    expect(investigatePrompt()).toContain('the only thing you write in Slack')
  })

  it('calls the database ready only when it answers and the prod-db tool starts', async () => {
    const { databaseAccess } = await import('./prompts')
    expect(databaseAccess('ok', '  Status: ✔ Connected')).toBe('ok')
    expect(databaseAccess('ok', '  Status: ✘ Failed to connect')).toBe('the database answers, but the prod-db tool does not start on this machine')
    expect(databaseAccess('ok', 'No MCP server found with name: prod-db')).toBe('the database answers, but the prod-db tool is not set up on this machine')
    expect(databaseAccess('the proxy is down', '  Status: ✔ Connected')).toBe('the proxy is down')
  })

  it('tells Claude what access it has, checked just before the run', async () => {
    const { investigatePrompt, accessText } = await import('./prompts')
    const text = accessText({ logs: 'ok', db: 'the proxy on dev-vm does not answer' })
    expect(text).toContain('Logs: ready')
    expect(text).toContain('--configuration=investigate')
    expect(text).toContain('Database: not available (the proxy on dev-vm does not answer)')
    expect(text).toContain('say so in "checked"')
    expect(investigatePrompt(text)).toContain(text)
    expect(investigatePrompt()).not.toContain('Access checked')
  })
})

describe('keeping the alert list between reads', () => {
  const NOW = Date.parse('2026-12-06T10:00:00Z')
  const alert = (link: string, at: string) => ({ channel: '#production', link, at, title: link, source: 'other' as const, handled: false })

  it('a read of the last day replaces what it covers and keeps older open alerts', async () => {
    const { mergeAlerts } = await import('./work')
    const before = [alert('old-open', '2026-12-03T10:00:00Z'), alert('recent-gone', '2026-12-06T08:00:00Z')]
    const merged = mergeAlerts(before, [alert('new', '2026-12-06T09:00:00Z')], [], NOW)
    expect(merged.map((entry) => entry.link)).toEqual(['new', 'old-open'])
  })

  it('drops an older alert once its own check finds a green check or a red X', async () => {
    const { mergeAlerts } = await import('./work')
    const before = [alert('done', '2026-12-03T10:00:00Z'), alert('declined', '2026-12-03T11:00:00Z'), alert('open', '2026-12-03T12:00:00Z')]
    const merged = mergeAlerts(before, [], [{ link: 'done', mark: 'done' }, { link: 'declined', mark: 'declined' }, { link: 'open', mark: 'none' }], NOW)
    expect(merged.map((entry) => entry.link)).toEqual(['open'])
  })

  it('forgets alerts older than a week', async () => {
    const { mergeAlerts } = await import('./work')
    expect(mergeAlerts([alert('ancient', '2026-11-20T10:00:00Z')], [], [], NOW)).toEqual([])
  })

  it('reads the checks of older alerts from the answer', async () => {
    const { parseAlertChecks } = await import('./work')
    expect(parseAlertChecks(JSON.stringify({ alerts: [], checked: [{ link: 'https://anchor.slack.com/archives/C1/p1', mark: 'declined' }, { link: 'x', mark: 'weird' }] }))).toEqual([
      { link: 'https://anchor.slack.com/archives/C1/p1', mark: 'declined' },
      { link: 'x', mark: 'none' },
    ])
  })

  it('asks Claude about the last day only, and to check each older alert by its link', async () => {
    const { alertsPrompt } = await import('./prompts')
    const prompt = alertsPrompt({ alerts: ['#pay', '#errors'], escalations: ['#urgent'] }, 24, [{ link: 'https://anchor.slack.com/archives/C1/p1', title: 'Billing skipped' }])
    expect(prompt).toContain('last 24 hours')
    expect(prompt).toContain('these Slack channels: #pay, #errors, #urgent.')
    expect(prompt).toContain('In #urgent every top-level message is an escalation')
    expect(alertsPrompt({ alerts: ['#pay'], escalations: [] }, 24)).not.toContain('escalation')
    expect(prompt).toContain('https://anchor.slack.com/archives/C1/p1')
    expect(prompt).toContain('"checked"')
  })
})

describe('closing an investigation', () => {
  it('asks Claude to add a red X only when missing and to cancel only the listed tickets', async () => {
    const { closePrompt } = await import('./prompts')
    const prompt = closePrompt('https://anchor.slack.com/archives/C1/p1', ['ANCR-9012'])
    expect(prompt).toContain(':x:')
    expect(prompt).toContain('only if it has no red X')
    expect(prompt).toContain('ANCR-9012')
    expect(prompt).toContain('Canceled')
    expect(closePrompt('https://anchor.slack.com/archives/C1/p1', [])).toContain('There is no Linear ticket to cancel')
  })

  it('finds the tickets of a work item from its ticket and its Linear links', async () => {
    const { ticketsOfWork } = await import('./work')
    expect(ticketsOfWork({ ticket: 'ANCR-1', links: [{ url: 'https://linear.app/sayanchor/issue/ANCR-2/x', kind: 'linear' }, { url: 'https://linear.app/sayanchor/issue/ANCR-1', kind: 'linear' }, { url: 'https://anchor.slack.com/archives/C1/p1', kind: 'slack' }] } as never)).toEqual(['ANCR-1', 'ANCR-2'])
  })
})

describe('state of an investigation', () => {
  const base = { running: false, archived: false, alert: null, fix: null, step: null } as never

  it('says what it is doing or what it found', async () => {
    const { investigationState } = await import('./work')
    expect(investigationState({ ...(base as object), running: true } as never)).toEqual({ label: 'Investigating', tone: 'machine' })
    expect(investigationState({ ...(base as object), alert: { next: 'fix', confidence: 'sure' } } as never)).toEqual({ label: 'Assessed · fix it', tone: 'you' })
    expect(investigationState({ ...(base as object), alert: { next: 'nothing' }, fix: { verdict: 'verified' } } as never)).toEqual({ label: 'Fixed · verified', tone: 'settled' })
    expect(investigationState({ ...(base as object), archived: true } as never)).toEqual({ label: 'Closed', tone: 'idle' })
    expect(investigationState(base)).toEqual({ label: 'Not investigated', tone: 'idle' })
  })
})

describe('your context for one step', () => {
  it('goes into the step prompt and into the message you see', async () => {
    const { withStepContext } = await import('./prompts')
    expect(withStepContext('Step: fix and test.', 'Fix it', '  Only the FE part; the BE is fine.  ')).toEqual({
      prompt: 'Step: fix and test.\n\nMatan adds for this step:\nOnly the FE part; the BE is fine.',
      shown: 'Fix it\n\nOnly the FE part; the BE is fine.',
    })
  })

  it('leaves the step as it is without context', async () => {
    const { withStepContext } = await import('./prompts')
    expect(withStepContext('Step: fix and test.', 'Fix it', '')).toEqual({ prompt: 'Step: fix and test.', shown: 'Fix it' })
    expect(withStepContext('Step: fix and test.', 'Fix it', undefined)).toEqual({ prompt: 'Step: fix and test.', shown: 'Fix it' })
  })
})

describe('the ticket a fix belongs to', () => {
  it('takes the ticket Claude reports, else the work ticket, the title, then a Linear link', async () => {
    const { parseFix, fixTicketOf } = await import('./work')
    expect(parseFix(JSON.stringify({ fix: { pr: 'https://github.com/anchor-g/mono/pull/14028', verdict: 'partial', summary: 's', ticket: 'ANCR-8985' } }))?.ticket).toBe('ANCR-8985')
    const item = (extra: Record<string, unknown>) => ({ ticket: null, title: '', links: [], fix: null, ...extra }) as never
    expect(fixTicketOf(item({ fix: { ticket: 'ANCR-1' }, ticket: 'ANCR-2' }))).toBe('ANCR-1')
    expect(fixTicketOf(item({ ticket: 'ANCR-2' }))).toBe('ANCR-2')
    expect(fixTicketOf(item({ title: 'ANCR-8985 "Add to bill" does nothing' }))).toBe('ANCR-8985')
    expect(fixTicketOf(item({ links: [{ kind: 'linear', url: 'https://linear.app/sayanchor/issue/ANCR-77/x' }] }))).toBe('ANCR-77')
    expect(fixTicketOf(item({}))).toBeNull()
  })
})

describe('the name of new work', () => {
  it('asks Claude for a name only while the work has none', () => {
    const fresh = emptyWork('w-1', 'task', 'dev-vm', '2026-12-09T00:00:00Z')
    expect(workIntro({ ...fresh, notes: 'look at this' }, '/f', '/w')).toContain('[title]')
    expect(workIntro({ ...fresh, title: 'Named' }, '/f', '/w')).not.toContain('[title]')
  })

  it('reads the [title] line and caps it', () => {
    expect(titleFromAnswer('[title]  Clear the card when the bank is replaced \nrest')).toBe('Clear the card when the bank is replaced')
    expect(titleFromAnswer('no name here')).toBeNull()
    expect(titleFromAnswer(`[title] ${'x'.repeat(200)}`)?.length).toBe(80)
  })
})

describe('prompts for decisions and the idea document', () => {
  it('asks the plan for decision cards and passes on what Matan decided', () => {
    expect(planPrompt()).toContain('"decisions"')
    expect(planPrompt()).toContain('"demoCheck"')
    expect(planPrompt()).not.toContain('Matan decided')
    expect(planPrompt('- a1: Lost race?\n  Option 1: Retry once')).toContain('Matan decided the open points of the last audit:\n- a1: Lost race?')
  })

  it('keeps the idea in a document with fixed sections and its questions as cards', () => {
    const prompt = askPrompt('what do you think?', '', '~/.pr-review/work/w-1/files/idea.md', false)
    expect(prompt).toContain('~/.pr-review/work/w-1/files/idea.md')
    expect(prompt).toContain('## Goal')
    expect(prompt).toContain('## Decided')
    expect(prompt).toContain('"questions"')
    expect(ideaDecidePrompt('- i1: Router?\n  Option 1: fiber', '/p/idea.md')).toContain('under Decided')
  })

  it('hands the idea document to the ticket draft and to Specify', () => {
    expect(ideaTicketPrompt('/p/idea.md')).toContain('Agent notes')
    expect(ideaTicketPrompt()).not.toContain('idea document')
    const item = { ...emptyWork('w-1', 'ticket', 'dev-vm', '2026-12-09T00:00:00Z'), ticket: 'ANCR-1' }
    expect(specifyPrompt(item, '/p/idea.md')).toContain('do not ask them again')
    expect(specifyPrompt(item)).not.toContain('came from an idea')
  })

  it('tells every step that finds questions not to ask what the ticket already answers', () => {
    const item = { ...emptyWork('w-1', 'ticket', 'dev-vm', '2026-12-09T00:00:00Z'), ticket: 'ANCR-1' }
    for (const prompt of [specifyPrompt(item), answerPrompt([], []), clarifyAgainPrompt([], [])]) {
      expect(prompt).toContain('do not ask what the ticket already answers, even when today’s code works differently')
      expect(prompt).toContain('quote the ticket lines you checked')
    }
  })
})
