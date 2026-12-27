// Made-up data for the sandbox. Usage: node sandbox/seed.mjs <sandbox folder>
// Every name, ticket and PR here is fictional. Ages are counted back from now, so "2 h ago" always reads the same.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { addedFile, bugSkillsOn, DAY, demoTokenOn, edited, featureE2eReady, HOUR, machineClones, MIN, newSandbox, REPO, sha } from './parts.mjs'
import { seedDeploy } from './deploy.mjs'
import { parsePatch } from '../src/lib/diff.ts'

const { root, now, ago, uuid, data, save } = newSandbox(process.argv[2])

/* ---------- files and patches ---------- */
const RETURN_GO = `package billing

import (
	"context"

	"anchor/ledger"
)

func returnInvoice(ctx context.Context, inv Invoice) error {
	if !inv.CanReturn() {
		return ErrNotReturnable
	}
	if err := ledger.Reverse(ctx, inv.ID); err != nil {
		return err
	}
	return emailReturned(ctx, inv)
}
`
const RETURN_PATCH = `@@ -8,8 +8,11 @@ import (
 )
 
 func returnInvoice(ctx context.Context, inv Invoice) error {
-	if inv.Status != Paid {
+	if !inv.CanReturn() {
 		return ErrNotReturnable
 	}
-	return nil
+	if err := ledger.Reverse(ctx, inv.ID); err != nil {
+		return err
+	}
+	return emailReturned(ctx, inv)
 }`
const filler = (name, count) => addedFile(`services/billing/${name}.go`, ['package billing', '', ...Array.from({ length: count }, (_, at) => `var ${name.replace(/\W/g, '')}${at + 1} = ${at + 1}`)])
const rename = (file, from, to, count) => {
  const before = Array.from({ length: count }, (_, at) => `\tcheck(t, ${from}, ${at + 1})`)
  const after = before.map((line) => line.replace(from, to))
  return { path: file, status: 'modified', patch: `@@ -1,${count} +1,${count} @@\n${before.map((line) => `-${line}`).join('\n')}\n${after.map((line) => `+${line}`).join('\n')}`, content: `${after.join('\n')}\n` }
}
// Four steps the app can prove: two blocks that moved to another file of their package, and two names changed everywhere in their function.
const RETURN_TYPES = ['type ReturnReason string', '', 'const (', '\tReasonDuplicate ReturnReason = "duplicate"', '\tReasonMistake   ReturnReason = "mistake"', ')', '', 'type ReturnRequest struct {', '\tInvoiceID string', '\tReason    ReturnReason', '}']
const COPY_LINES = ['func returnedSubject(name string) string {', '\treturn "Your invoice was returned: " + name', '}', '', 'func returnedIntro(name string) string {', '\treturn "Hi " + name + ","', '}']
const renamedIn = (pkg, name, from, to, count) => {
  const body = (word) => [`package ${pkg}`, '', `func ${name}(list []Line) Money {`, `\t${word} := Money{}`, ...Array.from({ length: count }, (_, at) => `\t${word} = ${word}.Add(list[${at}].Amount)`), `\treturn ${word}`, '}']
  return [body(from), body(to)]
}
const mechanicalFiles = [
  edited('services/returns/flow.go', ['package returns', '', 'func flowName() string { return "ad-hoc return" }', '', ...RETURN_TYPES], ['package returns', '', 'func flowName() string { return "ad-hoc return" }']),
  addedFile('services/returns/types.go', ['package returns', '', ...RETURN_TYPES]),
  edited('services/email/returned_copy.go', ['package email', '', 'const from = "billing@example.com"', '', ...COPY_LINES], ['package email', '', 'const from = "billing@example.com"']),
  addedFile('services/email/subjects.go', ['package email', '', ...COPY_LINES]),
  edited('services/returns/total.go', ...renamedIn('returns', 'totalOf', 'sum', 'total', 39)),
  edited('services/returns/tax.go', ...renamedIn('returns', 'taxOf', 'acc', 'tax', 26)),
]
const returnFiles = [
  addedFile('services/returns/route.go', ['package returns', '', '// Routes registers the return endpoint.', 'func Routes(mux *Mux) {', '\tmux.Post("/returns", NewReturnHandler().Handle)', '}']),
  addedFile('services/returns/handler.go', ['package returns', '', 'type ReturnHandler struct{}', '', 'func NewReturnHandler() *ReturnHandler { return &ReturnHandler{} }', '', 'func (h *ReturnHandler) Handle(ctx Context, req Request) error {', '\tinv, err := load(ctx, req.InvoiceID)', '\tif err != nil {', '\t\treturn err', '\t}', '\treturn returnInvoice(ctx, inv)', '}']),
  { path: 'services/billing/return.go', status: 'modified', patch: RETURN_PATCH, content: RETURN_GO },
  addedFile('services/ledger/reverse.go', ['package ledger', '', '// Reverse writes the opposite entries of an invoice.', 'func Reverse(ctx Context, id string) error {', '\tentries, err := entriesOf(ctx, id)', '\tif err != nil {', '\t\treturn err', '\t}', '\treturn write(ctx, opposite(entries))', '}']),
  addedFile('services/email/returned.go', ['package email', '', 'func emailReturned(ctx Context, inv Invoice) error {', '\treturn send(ctx, "returned", inv.Email)', '}']),
  rename('services/billing/status_test.go', 'InvoicePaid', 'StatusPaid', 45),
  rename('services/returns/fixtures_test.go', 'oldFixture', 'returnFixture', 12),
  ...mechanicalFiles,
]

/* ---------- tickets and PRs ---------- */
const tickets = [
  { id: 'ANCR-5737', title: 'Return an ad-hoc invoice', state: 'In Progress', assignee: 'Alex Reviewer', createdAt: ago(20 * DAY), description: 'A vendor can return an ad-hoc invoice after it was paid.' },
  { id: 'ANCR-5790', title: 'Return: first story', state: 'Ready for QA', parent: 'ANCR-5737', assignee: 'Alex Reviewer' },
  { id: 'ANCR-9112', title: 'Late fee rounding', state: 'Todo', parent: 'ANCR-5737', labels: ['Bug'], creator: 'Quinn Tester', createdAt: ago(3 * HOUR), description: 'The late fee of a 3-decimal currency rounds up. Expected 1.234, shown 1.24.' },
  { id: 'ANCR-8052', title: 'Bulk create: pricing from history', state: 'In Progress', assignee: 'Alex Reviewer', createdAt: ago(60 * DAY) },
  { id: 'ANCR-8061', title: 'Bulk create: import', state: 'Done', parent: 'ANCR-8052' },
  { id: 'ANCR-8062', title: 'Bulk create: pricing', state: 'Done', parent: 'ANCR-8052' },
  { id: 'ANCR-8063', title: 'Bulk create: history', state: 'Done', parent: 'ANCR-8052' },
  { id: 'ANCR-8064', title: 'Bulk create: rollout', state: 'In Review', parent: 'ANCR-8052' },
  { id: 'ANCR-8725', title: 'Payment method fallback', state: 'In Progress', assignee: 'Alex Reviewer', createdAt: ago(12 * DAY) },
  { id: 'ANCR-6668', title: 'Anchorlint: test bodies', state: 'In Progress', assignee: 'Alex Reviewer', createdAt: ago(30 * DAY) },
  { id: 'ANCR-9078', title: 'Invoices do not sync to QBO', state: 'In Progress', labels: ['Bug'], creator: 'Quinn Tester', createdAt: ago(DAY) },
  { id: 'ANCR-9301', title: 'Resend all overdue invoices', state: 'Todo', assignee: 'Alex Reviewer', creator: 'Pat Product', createdAt: ago(DAY), description: 'Let a vendor resend every overdue invoice at once.' },
  { id: 'ANCR-9687', title: 'Ad-hoc invoice "Approve and pay" shows a generic error after a decline that cannot be retried', state: 'Todo', labels: ['CS Escalation', 'BE Ninja'], creator: 'Pat Product', createdAt: ago(2 * DAY), related: ['ANCR-5737'] },
  { id: 'ANCR-7001', title: 'Client notes', state: 'Done', assignee: 'Alex Reviewer', createdAt: ago(90 * DAY) },
]
const prs = []
const pr = (number, ticket, title, over = {}) => {
  const head = over.head ?? `${ticket.toLowerCase()}-${number}`
  const entry = { repo: REPO, number, title: `${title} [${ticket}]`, state: 'OPEN', base: 'master', head, sha: sha(`${REPO}#${number}`), createdAt: ago(3 * DAY), updatedAt: ago(3 * HOUR), files: [filler(`part${number}`, 24)], checks: 'SUCCESS', ...over }
  prs.push(entry)
  return entry
}
const merged = (age) => ({ state: 'MERGED', mergedAt: ago(age), updatedAt: ago(age) })
pr(14734, 'ANCR-5790', 'S1 Story 1 test and the return', { ...merged(5 * HOUR), head: 'ret-s1' })
pr(14736, 'ANCR-5737', 'S2 Event readers', { head: 'ret-s2', movedOffRef: 'ret-s1', checks: 'PENDING', mergeState: 'BLOCKED' })
pr(14737, 'ANCR-5737', 'S3 Ad-hoc return flow', { base: 'ret-s2', head: 'ret-s3', files: returnFiles })
pr(14738, 'ANCR-5737', 'S4 Return from the invoice page', { base: 'ret-s3', head: 'ret-s4', behindParent: true })
pr(14739, 'ANCR-5737', 'S5 Return emails', { base: 'ret-s4', head: 'ret-s5' })
pr(14740, 'ANCR-5737', 'S6 Return reasons', { base: 'ret-s3', head: 'ret-s6' })
pr(14741, 'ANCR-5737', 'S7 Activity log entry', { base: 'ret-s6', head: 'ret-s7', draft: true, checks: 'PENDING' })
const lateFeeFix = pr(14790, 'ANCR-9112', 'Round late fees by the currency', { head: 'fix-late-fee', draft: true, files: [{ path: 'services/billing/fee.go', status: 'modified', patch: '@@ -3,4 +3,4 @@ package billing\n func lateFee(amount Money) Money {\n-\treturn amount.Percent(fee).Round(2)\n+\treturn amount.Percent(fee).Round(amount.Currency.Decimals)\n }', content: 'package billing\n\nfunc lateFee(amount Money) Money {\n\treturn amount.Percent(fee).Round(amount.Currency.Decimals)\n}\n' }] })
prs.splice(prs.indexOf(lateFeeFix), 1)
const bulkTickets = ['ANCR-8061', 'ANCR-8062', 'ANCR-8063', 'ANCR-8064']
for (let at = 0; at < 48; at += 1) {
  const number = 14093 + at
  const done = at < 46
  pr(number, bulkTickets[Math.min(3, Math.floor(at / 13))], `Bulk create part ${at + 1}`, { head: `bulk-${at + 1}`, base: at === 47 ? 'bulk-47' : 'master', ...(done ? merged((50 - at) * 12 * HOUR) : {}) })
}
pr(14166, 'ANCR-8725', 'Payment method fallback', { head: 'pay-1', mergeable: 'CONFLICTING', mergeState: 'DIRTY' })
for (let at = 2; at <= 5; at += 1) pr(14165 + at, 'ANCR-8725', `Payment method fallback, part ${at}`, { head: `pay-${at}`, base: `pay-${at - 1}` })
// Merged with leftovers of its review: an order of an older commit in #13837, replies and an open question in #13838.
const lintFiles = [
  addedFile('tools/anchorlint/testbody/rule.go', ['package testbody', '', '// Rule finds tests that build their data by hand.', 'func Rule() Analyzer {', '\treturn Analyzer{Name: "testbodyrepo", Run: run}', '}']),
  addedFile('tools/anchorlint/testbody/run.go', ['package testbody', '', 'func run(pass Pass) error {', '\tfor _, file := range pass.TestFiles() {', '\t\tcheck(pass, file)', '\t}', '\treturn nil', '}']),
]
pr(13837, 'ANCR-6668', 'testbodyrepo 1/3', { ...merged(4 * DAY), mergedBy: 'dana-dev', head: 'lint-1', files: lintFiles })
pr(13838, 'ANCR-6668', 'testbodyrepo 2/3', { ...merged(2 * DAY), head: 'lint-2' })
pr(13836, 'ANCR-6668', 'testbodyrepo, first try', { state: 'CLOSED', draft: true, updatedAt: ago(6 * DAY), head: 'lint-0' })
pr(13839, 'ANCR-6668', 'testbodyrepo 3/3', { head: 'lint-3' })
pr(13001, 'ANCR-7001', 'Client notes', { ...merged(40 * DAY), head: 'notes' })
pr(14810, 'ANCR-9200', 'Vendor export columns', { head: 'export-columns', author: 'dana-dev', reviewers: ['alex'], createdAt: ago(2 * DAY), updatedAt: ago(2 * DAY) })
pr(14700, 'ANCR-9001', 'Small cleanup of the date helper', { head: 'date-helper' })
// An escalation fix opened by hand, outside the app: no project tracks it.
pr(15381, 'ANCR-9687', 'fix(billing): a client can retry a declined ad-hoc invoice with another card', { head: 'matan/ancr-9687-retry-with-different-card', draft: true, createdAt: ago(5 * HOUR), updatedAt: ago(HOUR) })
for (const entry of prs) {
  const ticket = tickets.find((candidate) => entry.title.includes(`[${candidate.id}]`))
  if (ticket) (ticket.prs ??= []).push(`${entry.repo}#${entry.number}`)
}
save('world.json', { viewer: 'alex', viewerName: 'Alex Reviewer', people: ['Dana Frontend', 'Pat Product', 'Quinn Tester'], tickets, prs })

/* ---------- the app's own files ---------- */
data('config.json', { owner: { name: 'Matan', fullName: 'Matan Morduch', login: 'you' }, linearApiKey: 'lin_api_sandbox', qaCreators: [{ id: 'user-Quinn Tester', name: 'Quinn Tester' }] })
data('projects.json', { projects: ['ANCR-5737', 'ANCR-8052', 'ANCR-8725', 'ANCR-6668', 'ANCR-7001'].map((ticket) => ({ ticket, addedAt: ago(20 * DAY) })) })
data('machines.json', { machines: [{ id: 'anchor-mac', name: 'anchor-mac', host: 'anchor-mac', account: 'mine' }, { id: 'homebox', name: 'homebox', host: 'homebox', account: 'mine' }], projects: { 'ANCR-8052': 'homebox' }, prs: { [`${REPO}#14740`]: 'homebox', [`${REPO}#14140`]: 'homebox' }, investigations: 'anchor-mac' })
data('favorites.json', { items: [{ kind: 'ticket', id: 'ANCR-5737' }, { kind: 'ticket', id: 'ANCR-8052' }] })
data('merge-queue.json', {
  entries: [
    { key: `${REPO}#14166`, owner: 'anchor-g', repo: 'mono', number: 14166, title: 'Payment method fallback [ANCR-8725]', queuedAt: ago(3 * HOUR), state: 'stopped', note: 'merging master needs a decision about the payment-method fallback', needsYou: true, checkedAt: ago(2 * HOUR), approvedChange: 'sandbox', fixAttempts: 2, fixing: null, lastFix: "Master now falls back to the default card when a method is missing. This branch throws instead. Keep the throw, or take master's fallback?" },
    { key: `${REPO}#14736`, owner: 'anchor-g', repo: 'mono', number: 14736, title: 'S2 Event readers [ANCR-5737]', queuedAt: ago(20 * MIN), state: 'queued', note: 'checks are running', needsYou: false, checkedAt: ago(MIN), approvedChange: 'sandbox', fixAttempts: 0, fixing: null },
    { key: `${REPO}#14734`, owner: 'anchor-g', repo: 'mono', number: 14734, title: 'S1 Story 1 test and the return [ANCR-5790]', queuedAt: ago(6 * HOUR), state: 'merged', note: 'merged', needsYou: false, checkedAt: ago(5 * HOUR), approvedChange: 'sandbox', fixAttempts: 0, fixing: null, mergedAt: ago(5 * HOUR) },
  ],
})
data('autopilot.json', { projects: Object.fromEntries(['ANCR-5737', 'ANCR-8052', 'ANCR-8725', 'ANCR-6668', 'ANCR-7001'].map((ticket) => [ticket, { levels: {}, since: null }])) })
const yes = (position) => ({ id: uuid(`yes-${position}`), at: ago((30 - position) * DAY), by: 'you', type: 'proposal.accepted', ticket: 'ANCR-5737', text: 'You said yes: Open a draft fix PR', data: { project: 'ANCR-5737', action: 'fix', count: 1 } })
writeFileSync(path.join(root, 'data', 'events.jsonl'), Array.from({ length: 24 }, (_, position) => `${JSON.stringify(yes(position))}\n`).join(''))
data('automation.json', {
  projects: Object.fromEntries(
    ['ANCR-5737', 'ANCR-8052', 'ANCR-8725', 'ANCR-6668', 'ANCR-7001'].map((ticket) => [
      ticket,
      { settings: { fullstack: 'Dana Frontend', slackChannel: '#returns', auto: ticket === 'ANCR-5737' }, known: ticket === 'ANCR-5737' ? { 'ANCR-9112': { firstSeenAt: ago(3 * HOUR), seenAt: null } } : {}, bugs: ticket === 'ANCR-5737' ? [{ id: 'ANCR-9112', title: 'Late fee rounding', state: 'Todo', stateType: 'unstarted', url: 'https://linear.app/sandbox/issue/ANCR-9112', assignee: null, creator: 'Quinn Tester', createdAt: ago(3 * HOUR), parent: 'ANCR-5737', prs: [], labels: ['Bug'], creatorId: 'user-Quinn Tester' }] : [], lastPollAt: ago(12 * MIN), pollError: null, holds: {} },
    ]),
  ),
  rollouts: [{ id: 'ro-14734', ticket: 'ANCR-5737', repo: REPO, number: 14734, title: 'S1 Story 1 test and the return', bugTickets: ['ANCR-5790'], mergeSha: sha('merge-14734'), mergedAt: ago(5 * HOUR), state: 'on-demo', note: 'on demo', checks: 2, blockedChecks: 0, lastCheckAt: ago(4 * HOUR), nextCheckAt: ago(4 * HOUR), dismissed: false }],
  log: [
    { at: ago(5 * HOUR), ticket: 'ANCR-5737', text: 'Merged #14734', url: `https://github.com/${REPO}/pull/14734` },
    { at: ago(4 * HOUR), ticket: 'ANCR-5737', text: 'Moved ANCR-5790 to Ready for QA', url: 'https://linear.app/sandbox/issue/ANCR-5790' },
  ],
})
const job = (id, kind, subject, input, over = {}) => ({ id, ticket: 'ANCR-5737', kind, subject, input, state: 'done', by: 'app', createdAt: ago(3 * HOUR), startedAt: ago(3 * HOUR), finishedAt: ago(2.8 * HOUR), result: null, answer: '', seen: false, ...over })
data('jobs.json', {
  jobs: [
    job(uuid('job-check-14734'), 'verify', '#14734', { bugs: 'ANCR-5790', pr: '14734', sha: sha('merge-14734') }, { seen: true, result: { fixed: true, rolledOut: true, detail: 'Returned a paid ad-hoc invoice: it shows as returned.', moved: ['ANCR-5790 -> Ready for QA'], cases: [] }, answer: '' }),
    job(uuid('job-dt-1'), 'devtest', 'the project', {}, { by: 'you', createdAt: ago(26 * HOUR), startedAt: ago(26 * HOUR), finishedAt: ago(25 * HOUR), seen: true, result: { branch: 'devtest/ANCR-5737', runUrl: '', video: '', passed: 21, failed: 3, cases: [{ id: 'TC-001', title: 'Return a paid invoice', passed: true, note: '' }, { id: 'TC-002', title: 'Return twice', passed: false, note: 'The second return shows a blank page' }], bugs: [{ title: 'Second return shows a blank page', summary: 'Returning an invoice twice shows a blank page.', area: 'frontend', sure: true, steps: [{ text: 'Open a returned invoice', media: '' }, { text: 'Press Return again', media: '' }], today: '', expected: 'A message says it is already returned', actual: 'A blank page', why: 'The page does not handle the refusal.', dev: 'returns/page.tsx', media: [] }, ...[['Return email has an empty memo', 'The email after a return shows no memo.'], ['Returned invoice keeps its old due date', 'The due date stays after the return.']].map(([title, summary]) => ({ title, summary, area: 'backend', sure: true, steps: [{ text: 'Return a paid invoice', media: '' }], today: '', expected: '', actual: summary, why: '', dev: 'services/returns', media: [] }))], questions: ['Should a partly paid invoice be returnable?', 'Who gets the return email?'], setup: 'One vendor with two paid invoices' } }),
  ],
  daily: {},
  sessions: {},
})
data('improvements.json', { projects: { 'ANCR-5737': [{ id: 'I-1', title: 'Show the return reason on the invoice', detail: 'Pat asks to see why an invoice was returned.', link: 'https://sandbox.slack.com/archives/C1/p1700000000000100', status: 'todo', ignored: false, news: 'new', update: '', firstSeenAt: ago(6 * HOUR), updatedAt: ago(6 * HOUR), research: null, researchedAt: null, prUrl: null }] } })
data('future-ideas.json', { ideas: [{ id: 'f-1', title: 'Show CI minutes per PR', text: 'In Activity.', status: 'open', addedAt: ago(5 * DAY) }] })
data('waits.json', { waits: [{ ticket: 'ANCR-8052', reason: 'Product confirms the history window', thread: 'https://sandbox.slack.com/archives/C1/p1700000000000200', since: ago(DAY), until: ago(-6 * DAY), state: 'waiting', checkedAt: ago(20 * MIN), reply: null, ping: null, pingSentAt: null }], checkedAt: ago(20 * MIN), error: null })
data('work-alerts.json', { alerts: [{ channel: '#production', link: 'https://sandbox.slack.com/archives/C2/p1700000000000300', at: ago(2 * HOUR), title: 'Agreement PDF render failed', source: 'sentry', handled: false }], loadedAt: ago(30 * MIN), error: null, removed: [] })
data('work-check.json', { lastDay: new Date(now).toISOString().slice(0, 10) })
data('slack-channels.json', { channels: ['#returns', '#production', '#alerts'], loadedAt: ago(HOUR), error: null })
const event = (id, age, type, over) => ({ id: `seed-${id}`, at: ago(age), type, by: 'app', ...over })
const history = [
  event('fix-1', 7 * HOUR, 'job.done', { ticket: 'ANCR-5737', text: 'Fix a backend bug · ANCR-9112: pull request #14790 opened', data: { kind: 'fix', job: 'job-fix-9112' } }),
  event('fix-2', 6 * HOUR, 'job.done', { ticket: 'ANCR-8725', text: 'Fix a backend bug · ANCR-9120: pull request #14791 opened', data: { kind: 'fix', job: 'job-fix-9120' } }),
  event('merge', 5 * HOUR, 'merge.merged', { pr: `${REPO}#14734`, ticket: 'ANCR-5737', where: 'github', text: 'Merged #14734 into master', url: `https://github.com/${REPO}/pull/14734`, data: { title: 'S1 Story 1 test and the return' } }),
  event('move', 4 * HOUR, 'ticket.moved', { ticket: 'ANCR-5790', where: 'linear', text: 'Moved ANCR-5790 to Ready for QA', data: { from: 'In Review', to: 'Ready for QA' }, undo: { kind: 'ticket-state', data: { ticket: 'ANCR-5790', from: 'In Review', to: 'Ready for QA' } } }),
 ...Array.from({ length: 6 }, (_, at) => event(`fold-${at}`, (at + 0.5) * DAY, 'fold.audit', { by: 'you', pr: `${REPO}#14734`, text: `You checked the folded step "Renamed names ${at + 1}": it was mechanical`, data: { kind: 'rename', hidLogic: false, step: `Renamed names ${at + 1}` } })),
].sort((left, right) => left.at.localeCompare(right.at))
// How much of the merged PRs was read: 34% this week, 61% four weeks ago, and one bug in a plumbing line nobody read.
const readOf = (pr, age, tags, over = {}) => ({ pr: `${REPO}#${pr}`, mergedAt: ago(age), tags, unread: [], bug: null, removed: [], ...over })
data('review-weeks.json', {
  merged: [
    readOf(14734, 5 * HOUR, { logic: { lines: 1400, read: 1288 }, plumbing: { lines: 900, read: 360 }, mechanical: { lines: 2800, read: 84 } }),
    readOf(14093, 30 * DAY, { logic: { lines: 1300, read: 1090 }, plumbing: { lines: 700, read: 130 } }, { unread: [{ path: 'services/billing/export.go', tag: 'plumbing', lines: ['seed1'] }] }),
    readOf(14137, DAY, {}, { bug: 'ANCR-9140', removed: [{ path: 'services/billing/export.go', lines: ['seed1'] }] }),
  ],
})
appendFileSync(path.join(root, 'data', 'events.jsonl'), history.map((entry) => `${JSON.stringify(entry)}\n`).join(''))
data('desk.json', { since: ago(30 * DAY), marks: {}, areas: {} })
data('order-log.json', {
  entries: [
    { id: 'order-2', pr: `${REPO}#14737`, cycle: 1, reason: 'the order missed the new test files, so the steps were placed again after the repair', typesFirst: true, headSha: sha(`${REPO}#14737`), sessionId: uuid('pr-14737'), pendingFiles: 7, pendingLines: 131, startedAt: ago(4.6 * HOUR), status: 'done', finishedAt: ago(4.5 * HOUR), durationMs: 6 * MIN, sections: 4, unsortedLines: 12, toolCalls: 31, mode: 'repair', stepsBefore: 6, placedByApp: 12, findings: ['Step 3 comes before its caller'] },
    { id: 'order-1', pr: `${REPO}#14737`, cycle: 1, reason: 'first order', typesFirst: false, headSha: sha(`${REPO}#14737`), sessionId: uuid('pr-14737'), pendingFiles: 7, pendingLines: 131, startedAt: ago(5 * HOUR), status: 'error', finishedAt: ago(4.9 * HOUR), durationMs: 5 * MIN, error: 'Claude on dev-vm exited with code 255 before finishing: client_loop: send disconnect: Broken pipe' },
  ],
})

const item = (id, kind, title, over) => ({
  id, kind, title, ticket: null, links: [], notes: '', notesAt: null, notesSentAt: null, files: [], machine: 'dev-vm', createdAt: ago(6 * DAY), updatedAt: ago(HOUR), stage: 'understand', sessionId: uuid(id), started: true, teamSessionId: null, teamStarted: false,
  worktree: null, branch: null, messages: [], step: null, design: [], designReadAt: null, understand: null, specDir: null, questions: [], answers: [], audits: [], slices: [], launch: null, idea: null, ideaDoc: null,
  planDecisions: { questions: [], answers: [] }, ideaDecisions: { questions: [], answers: [] }, ticketDraft: null, alert: null, fix: null, check: null, replySentAt: null, archived: false, task: null, ...over,
})
const slices = ['Story 1 test and the return', 'Event readers', 'Ad-hoc return flow', 'Return from the invoice page', 'Return emails', 'Return reasons', 'Activity log entry'].map((title, at) => ({ id: `S${at + 1}`, title, lane: 'backend', dependsOn: at === 0 ? [] : [at === 5 ? 'S3' : at === 6 ? 'S6' : `S${at}`], tasks: 3, summary: title }))
const work = [
  item('w-aaaa00005737', 'ticket', 'Return an ad-hoc invoice', { ticket: 'ANCR-5737', stage: 'review', branch: 'ret-s1', slices, launch: { mode: 'herdr', parallel: 3, started: slices.map((slice) => slice.id), at: ago(5 * DAY), spread: true }, messages: [{ role: 'claude', text: 'S1 and S2 are in order. S3 to S6 wait for your review. Shall I ask #14737 why the email test was skipped?', at: ago(HOUR) }] }),
  item('w-aaaa00000d1e', 'idea', 'Weekly digest of merged fixes', { stage: 'explore', idea: { title: 'Weekly digest of merged fixes', problem: 'Nobody sees what was fixed in a week.', keep: ['The merge log'], change: ['One message each Friday'], open: ['Who gets it?', 'Email or Slack?', 'Only bugs?'] }, messages: [{ role: 'me', text: 'A digest of merged fixes, once a week', at: ago(2 * DAY) }, { role: 'claude', text: 'Three points are still open.', at: ago(2 * DAY) }] }),
  item('w-aaaa000a1e27', 'alert', 'QuickBooks sync stuck', { ticket: 'ANCR-9078', stage: 'assess', machine: 'anchor-mac', links: [{ url: 'https://sandbox.slack.com/archives/C2/p1700000000000400', kind: 'slack', addedAt: ago(DAY), sentAt: ago(DAY) }], alert: { summary: 'Invoices of one vendor stopped syncing to QuickBooks because the token expired.', confidence: 'sure', timeline: [{ at: ago(DAY), text: 'The token expired' }], cause: 'The refresh job skips vendors with two connections.', checked: 'Logs and the code', next: 'fix', reply: 'Found it: the token refresh skipped this vendor. A fix is on the way.', slug: 'qbo-sync', why: '', actions: [], evidence: [{ fact: 'The refresh job logged "skipped"', source: 'logs' }], notChecked: '' } }),
  item('w-aaaa00009301', 'ticket', 'Resend all overdue invoices', {
    ticket: 'ANCR-9301', stage: 'split', createdAt: ago(DAY), updatedAt: ago(2 * HOUR), branch: 'resend-all', specDir: 'specs/resend-all',
    audits: [{ name: 'cross-spec audit', status: 'pass', note: '' }, { name: 'tasks-completeness audit', status: 'pass', note: '', from: 'split' }, { name: 'implementation-readiness audit', status: 'needs-you', note: 'Nobody owns the feature flag that hides the Resend all button until release.', from: 'split' }],
    slices: [['S1', 'Find the overdue invoices', [], 4], ['S2', 'Resend them in one batch', ['S1'], 6], ['F1', 'The Resend all button', ['S1'], 3]].map(([id, title, dependsOn, tasks]) => ({ id, title, lane: id[0] === 'F' ? 'frontend' : 'backend', dependsOn, tasks, summary: title })),
  }),
  item('w-aaaa00007a5c', 'task', 'Burn down the anchorlint baseline', { stage: 'plan', createdAt: ago(DAY) }),
]
for (const entry of work) data(`work/${entry.id}.json`, entry)
data('orchestrators.json', {})
const readFirst = (number, over = {}) => [`${REPO}#${number}`, { sha: prs.find((entry) => entry.number === number).sha, project: 'ANCR-6668', checks: 'green', state: 'passed', note: 'A fresh Claude session found nothing', findings: [], tries: 0, fixes: 0, runs: [ago(50 * MIN)], startedAt: ago(50 * MIN), finishedAt: ago(46 * MIN), seenAt: ago(55 * MIN), model: 'claude-sonnet-5-5', ...over }]
data('pre-review.json', { at: ago(MIN), prs: Object.fromEntries([readFirst(13839)]) })

/* ---------- reviews ---------- */
const target = (number) => ({ cwd: `${root}/home/dev-vm/wt/${number}`, worktree: `${root}/home/dev-vm/wt/${number}`, sessionId: uuid(`pr-${number}`), started: true })
const review = (number, over) => data(`anchor-g__mono__${number}.review.json`, { target: target(number), cycles: [], chat: [], questions: [], nextCommentId: 1, handledRuns: [], revision: 1, ...over })
const cycle = (number, entry, over = {}) => ({ number, headSha: entry.sha, startedAt: ago(5 * HOUR), sections: null, lineKeys: {}, comments: [], sentAt: null, finishedAt: null, summary: null, replies: [], ...over })
const byNumber = (number) => prs.find((entry) => entry.number === number)
const comment = (id, text, over = {}) => ({ id, sectionId: null, path: 'services/billing/return.go', lineKey: null, lineLabel: '13', excerpt: 'if err := ledger.Reverse(ctx, inv.ID); err != nil {', text, createdAt: ago(4 * HOUR), ...over })
review(14740, { target: { ...target(14740), cwd: `${root}/home/homebox/wt/14740`, worktree: `${root}/home/homebox/wt/14740` } })
review(14140, { target: { ...target(14140), cwd: `${root}/home/homebox/wt/14140`, worktree: `${root}/home/homebox/wt/14140` } })
// The outside escalation fix: you opened it in the app, so it has a Claude session.
review(15381, {})
review(14736, { approval: { sha: byNumber(14736).sha, at: ago(20 * MIN), fingerprint: 'sandbox' }, cycles: [cycle(1, byNumber(14736))] })
review(14166, { approval: { sha: byNumber(14166).sha, at: ago(3 * HOUR), fingerprint: 'sandbox' }, cycles: [cycle(1, byNumber(14166))] })
// The same request as in #14737, in two reviews that are over.
const askedBefore = (number, text) => review(number, { nextCommentId: 2, approval: { sha: byNumber(number).sha, at: ago(5 * HOUR), fingerprint: 'sandbox' }, cycles: [cycle(1, byNumber(number), { startedAt: ago(3 * DAY), comments: [comment(1, text, { createdAt: ago(3 * DAY) })], sentAt: ago(3 * DAY), finishedAt: ago(2.9 * DAY), repliesRead: true, summary: 'Done.', replies: [{ id: 1, status: 'done', text: 'Done.' }] })] })
askedBefore(14734, 'Wrap errors with the invoice id')
const keysOf = (number) => Object.fromEntries(byNumber(number).files.map((file) => [file.path, parsePatch(file.patch).lines.map((line) => line.key)]))
const lintLines = keysOf(13837)
const lintStep = (id, title, why, keys) => ({ id, parentId: null, title, calledBy: [], kind: 'code', defines: [], tag: 'logic', why, changedSinceLastCycle: true, keys })
const lintComment = (id, text, over = {}) => comment(id, text, { path: 'tools/anchorlint/testbody/rule.go', lineKey: lintLines['tools/anchorlint/testbody/rule.go'][3], lineLabel: 'line 4', excerpt: 'func Rule() Analyzer {', createdAt: ago(5 * DAY), ...over })
const lintOld = { startedAt: ago(5 * DAY), sentAt: ago(5 * DAY), finishedAt: ago(4.9 * DAY) }
review(13837, {
  nextCommentId: 3,
  cycles: [
    cycle(1, byNumber(13837), { ...lintOld, headSha: sha('lint-1 before the last push'), comments: [lintComment(1, 'Say in the comment what the rule finds.')], summary: 'Did 1 of 1.', replies: [{ id: 1, status: 'done', text: 'Done: the comment says it now.' }] }),
    cycle(2, byNumber(13837), {
      startedAt: ago(4.5 * DAY),
      headSha: sha('lint-1 before the last push'),
      lineKeys: lintLines,
      comments: [lintComment(2, 'Name the rule after what it wants, not after what it finds.')],
      sections: [
        lintStep('old', 'reportBody', 'Reports each test body it finds.', { 'tools/anchorlint/testbody/rule.go': ['+:func reportBody(pass Pass) {:0', '+:\tpass.Report("build it with a builder"):0'] }),
        lintStep('rule', 'testbody.Rule', 'Registers the rule with anchorlint.', { 'tools/anchorlint/testbody/rule.go': lintLines['tools/anchorlint/testbody/rule.go'] }),
      ],
    }),
  ],
})
review(13838, {
  nextCommentId: 4,
  approval: { sha: byNumber(13838).sha, at: ago(2.1 * DAY), fingerprint: 'sandbox' },
  questions: [{ id: 3, path: byNumber(13838).files[0].path, lineKey: keysOf(13838)[byNumber(13838).files[0].path][2], lineLabel: 'line 3', excerpt: '', messages: [{ role: 'me', text: 'Why is this checked twice?', at: ago(3 * DAY) }, { role: 'claude', text: 'The first check is for the file, the second for each test in it.', at: ago(3 * DAY) }] }],
  cycles: [cycle(1, byNumber(13838), { ...lintOld, comments: [comment(1, 'Please wrap the error with the invoice id.', { createdAt: ago(3 * DAY) }), comment(2, 'Skip generated files.', { createdAt: ago(3 * DAY) })], summary: 'Did 1 of 2, asked 1 question.', replies: [{ id: 1, status: 'done', text: 'Done.' }, { id: 2, status: 'question', text: 'Are mocks generated files too?' }] })],
})
const step = (id, parentId, title, why, paths, over = {}) => ({ id, parentId, title, calledBy: [], kind: 'code', defines: [], why, changedSinceLastCycle: false, keys: Object.fromEntries(Object.entries(keysOf(14737)).filter(([file]) => paths.includes(file))), ...over })
const returnSteps = [
  step('route', null, 'returns.Routes', 'A new endpoint `POST /returns` that a vendor calls to return a paid ad-hoc invoice. It only registers the route.', ['services/returns/route.go'], { tag: 'plumbing', calledBy: ['server.Start at boot, next to the other billing routes'] }),
  step('handler', 'route', 'ReturnHandler.Handle', 'Loads the invoice of the request and returns it. An invoice that does not exist gives the same error as one of another vendor, so nobody can find out which ids exist.', ['services/returns/handler.go'], { tag: 'logic' }),
  step('return', 'handler', 'returnInvoice', 'Checks that the invoice can be returned, writes the opposite entries to the ledger and sends the email. The ledger comes first: an email without a ledger entry would promise money that did not move.', ['services/billing/return.go', 'services/ledger/reverse.go', 'services/email/returned.go'], { tag: 'logic', calledBy: ['ReturnHandler.Handle', 'the nightly job that returns invoices of closed vendors (services/jobs/closed_vendors.go)', 'tools/backfill-returns, run by hand after an incident'] }),
  step('tests', null, 'Renamed test names', 'Only names change in the tests.', ['services/billing/status_test.go', 'services/returns/fixtures_test.go'], { kind: 'orientation', tag: 'mechanical' }),
  step('types', null, 'returnTypes', 'Moves the return types to their own file.', ['services/returns/types.go', 'services/returns/flow.go'], { tag: 'mechanical' }),
  step('subjects', null, 'returnedSubject, returnedIntro', 'Moves the words of the email to their own file.', ['services/email/subjects.go', 'services/email/returned_copy.go'], { tag: 'mechanical' }),
  step('total', null, 'totalOf', 'Renames the running sum.', ['services/returns/total.go'], { tag: 'mechanical' }),
  step('tax', null, 'taxOf', 'Renames the running tax.', ['services/returns/tax.go'], { tag: 'mechanical' }),
]
const asked = ['Wrap this error with the invoice id so the log says which one failed.', 'Name the handler after what it returns.', 'Add a test for a returned invoice.', 'Use the ledger helper here.', 'Drop the unused argument.', 'Say why it is refused.', 'Move this into the billing package.']
const replies = ['question', 'done', 'done', 'done', 'done', 'done', 'not-done'].map((status, at) => ({ id: at + 1, status, text: status === 'question' ? 'Should the activity log keep the old event name for returned invoices?' : status === 'done' ? 'Done.' : 'Left as is: the billing package cannot import returns.' }))
review(14737, {
  nextCommentId: 8,
  cycles: [cycle(1, byNumber(14737), { sections: returnSteps, lineKeys: keysOf(14737), comments: asked.map((text, at) => comment(at + 1, text)), sentAt: ago(50 * MIN), finishedAt: ago(40 * MIN), summary: 'Did 5 of 6, asked 1 question.', replies })],
})

/* ---------- checkouts on the made-up machines ---------- */
const branches = [...prs.filter((candidate) => candidate.state === 'OPEN'), lateFeeFix]
const { git, pointAtMaster } = machineClones(root, branches.map((entry) => entry.head))
bugSkillsOn(root)
// The branches of merged PRs are deleted, as on GitHub, which keeps their last commit under the number.
pointAtMaster(prs.filter((candidate) => candidate.state === 'MERGED').map((entry) => `refs/pull/${entry.number}/head`))
const clone = path.join(root, 'home', 'dev-vm', 'mono')
featureE2eReady(root)
for (const host of ['dev-vm', 'homebox']) demoTokenOn(root, host)
for (const entry of branches) git(clone, 'worktree', 'add', '-q', '-B', entry.head, path.join(root, 'home', 'dev-vm', 'wt', String(entry.number)), `origin/${entry.head}`)
git(path.join(root, 'home', 'homebox', 'mono'), 'worktree', 'add', '-q', '-B', 'ret-s6', path.join(root, 'home', 'homebox', 'wt', '14740'), 'origin/ret-s6')

// Unfinished work on homebox: it is on no other machine and not on GitHub.
const bulk = path.join(root, 'home', 'homebox', 'wt', '14140')
git(path.join(root, 'home', 'homebox', 'mono'), 'worktree', 'add', '-q', '-B', 'bulk-48', bulk, 'origin/bulk-48')
writeFileSync(path.join(bulk, 'history_price.go'), 'package billing\n\n// Not finished yet.\nfunc priceFromHistory() {}\n')
writeFileSync(path.join(bulk, 'history_price_test.go'), 'package billing\n')

const transcript = (host, cwd, sessionId, entries) => {
  const folder = path.join(root, 'home', host, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'))
  mkdirSync(folder, { recursive: true })
  const lines = entries.map(([role, content], at) => ({ sessionId, cwd, timestamp: ago(3 * HOUR - at * MIN), type: role, message: { role, content } }))
  writeFileSync(path.join(folder, `${sessionId}.jsonl`), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
}
const said = (text) => ['assistant', [{ type: 'text', text }]]
const used = (name, input) => ['assistant', [{ type: 'tool_use', id: `t-${name}`, name, input }]]
transcript('dev-vm', clone, uuid('bug-9112'), [
  ['user', 'Investigate bug ANCR-9112.'],
  used('Read', { file_path: `${clone}/services/billing/fee.go` }),
  used('Bash', { command: `cd ${clone} && git log -5 --format='%h %s' -- services/billing/fee.go` }),
  said('[step:cause] The late fee always rounds to 2 decimals.\n\n{"area": "backend", "sure": true, "summary": "The late fee always rounds to 2 decimals, so a 3-decimal currency rounds up.", "example": "A fee of 1.234 KWD shows 1.24."}'),
])
transcript('dev-vm', target(14737).cwd, uuid('pr-14737'), [
  ['user', 'Handle the review comments of #14737.'],
  used('Bash', { command: 'cd services && CI=1 go test ./billing/... ./returns/... 2>&1 | tail -20' }),
  said('{"replies": [{"id": 1, "status": "question", "text": "Should the activity log keep the old event name for returned invoices?"}], "summary": "Did 1 of 1."}'),
])

// The Claude sessions open on each made-up machine: the session files Claude Code writes, which the fake ps lists (sandbox/bin/ps.mjs).
// A name given with /rename is a custom-title line in the session's transcript.
const claudeSession = (host, pid, { id, cwd, status, startedMin, idleMin = 0, renamed }) => {
  const folder = path.join(root, 'home', host, '.claude', 'sessions')
  mkdirSync(folder, { recursive: true })
  const at = (minutes) => Date.parse(ago(minutes * MIN))
  writeFileSync(path.join(folder, `${pid}.json`), JSON.stringify({ pid, sessionId: id, cwd, startedAt: at(startedMin), kind: 'interactive', status, updatedAt: at(idleMin), statusUpdatedAt: at(idleMin) }))
  if (!renamed) return
  const projects = path.join(root, 'home', host, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'))
  mkdirSync(projects, { recursive: true })
  appendFileSync(path.join(projects, `${id}.jsonl`), `${JSON.stringify({ type: 'custom-title', customTitle: renamed, sessionId: id })}\n`)
}
claudeSession('dev-vm', 41001, { id: uuid('pr-14737'), cwd: target(14737).cwd, status: 'busy', startedMin: 40 })
claudeSession('dev-vm', 41002, { id: uuid('w-aaaa00005737'), cwd: path.join(root, 'home', 'dev-vm', 'pr-review-work', 'w-aaaa00005737'), status: 'idle', startedMin: 2 * 24 * 60, idleMin: 3 * 60, renamed: 'Return flow lead' })
claudeSession('dev-vm', 41003, { id: uuid('herdr-ancr-5737-s4'), cwd: path.join(root, 'home', 'dev-vm', 'pr-review-work', 'sessions', 'ancr-5737-s4'), status: 'idle', startedMin: 26 * 60, idleMin: 20 })
claudeSession('dev-vm', 41004, { id: uuid('outside-notes'), cwd: path.join(root, 'home', 'dev-vm', 'notes'), status: 'idle', startedMin: 5 * 24 * 60, idleMin: 2 * 24 * 60, renamed: 'Weekly notes' })
claudeSession('homebox', 42001, { id: uuid('pr-14740'), cwd: `${root}/home/homebox/wt/14740`, status: 'idle', startedMin: 7 * 60, idleMin: 50 })
claudeSession('homebox', 42002, { id: uuid('outside-side'), cwd: path.join(root, 'home', 'homebox', 'side-project'), status: 'busy', startedMin: 15, renamed: 'Side project spike' })
claudeSession('anchor-mac', 43001, { id: uuid('w-aaaa000a1e27'), cwd: path.join(root, 'home', 'anchor-mac', 'pr-review-work', 'w-aaaa000a1e27'), status: 'busy', startedMin: 12 })

save('herdr.json', { 'dev-vm': [{ name: 'ancr-5737-s4', agent: 'claude', agent_status: 'blocked', pane_id: 'p-1', workspace_label: 'ancr-5737-s4', terminal_title_stripped: 'Keep the return button on cancelled invoices?' }] })
const RULE = 'Wrap an error with the id of what it is about, so the log says which one failed.'
const rulePr = { repo: REPO, number: 14830, title: 'docs: review skill, errors name what they are about', state: 'OPEN', draft: true, base: 'master', head: 'rule-wrap-errors', sha: sha('rule-14830'), files: [{ path: '.claude/skills/code-review/SKILL.md', status: 'modified', patch: `@@ -3,2 +3,3 @@\n - Say why, not what.\n - One topic per function.\n+- ${RULE}`, content: `# Review\n\n- Say why, not what.\n- One topic per function.\n- ${RULE}\n` }], checks: 'PENDING' }
save('later.json', { 14790: lateFeeFix, 14830: rulePr })
seedDeploy(root, save)
save('answers.json', JSON.parse(readFileSync(new URL('./answers.json', import.meta.url), 'utf8')))
console.log(`Seeded ${prs.length} PRs, ${tickets.length} tickets and ${work.length} work items in ${root}`)
