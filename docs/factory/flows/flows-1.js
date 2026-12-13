/* Flows 1: the Inbox morning and reviewing a PR. Also defines window.PAGES for the gallery.
   Scene: { who: 'you'|'app'|'see', say: 'caption', note?: 'small second line', screen: html, point?: 'data-h key', click?: true, dur?: ms } */
{
const S = window.SF
const { app, title, label, group, row, btn, pill, strip, chips, next, track, timeline, chat, stateBar, tabs, steps, folded, code, thread, sessionChip, toast } = S

/* ---------- shared screens ---------- */
const inboxRows = (o = {}) => [
  { dot: 'r', title: 'Merge stopped · #14166 · blocks 4 PRs', pill: ['ANCR-8725'], desc: 'Merging master needs a decision about the payment-method fallback · 2 h · ~5 min', why: o.why ? 'Here because the merge queue stopped. Leaves when the merge resumes or you stop merging.' : '', right: btn('Resolve', { p: 1, h: 'decide' }), h: 'r-merge' },
  { dot: 'o', title: 'Question from Claude · #14736 · blocks 1 PR', pill: ['ANCR-5737'], desc: 'Should the activity log keep the old event name for returned invoices? · 40 min · ~2 min answer', right: btn('Answer', { h: 'answer' }), h: 'r-q' },
  ...(o.noReplies ? [] : [{ dot: 'o', title: 'Replies to read · #14737', desc: 'Claude did 5 of 6 requests, left 1 as is · 15 min', right: btn('Read', { h: 'read' }), h: 'r-replies' }]),
]
const newRows = (o = {}) => [
  { dot: 'bl', title: 'Ready to review · #13839', desc: 'testbodyrepo 3/3 · checks green, pre-review passed · nothing waits on it · ~25 min', right: btn('Start review', { h: 'review' }) + (o.hover ? btn('Snooze', { h: 'snooze' }) + btn('Clear', { h: 'clear' }) : ''), h: 'r-ready' },
  { dot: 'bl', title: 'New bug · ANCR-9112 Late fee rounding', desc: 'Investigated by itself: backend, confident · a fix is proposed', right: btn('Open', { h: 'openbug' }), h: 'r-bug' },
  { dot: 'm', title: o.more ?? '2 more · Later: 1 snoozed · 1 muted', right: btn('Show', { ghost: 1 }) },
]
const inbox = (o = {}) => app({
  nav: 'inbox', count: o.count ?? 3,
  main: title('Inbox', o.sub ?? '3 blocked on you · 4 new', chips(['All', 'ANCR-5737', 'ANCR-8052'], 0)) +
    (o.noStrip ? '' : strip('While you were away', 'Autopilot opened 2 draft fixes, moved ANCR-5790 to Ready for QA, merged #14734.', btn('See all 7', { ghost: 1, h: 'seeall' }), 'away')) +
    label('Blocked on you · most blocking first') + group(inboxRows(o), 'blocked') +
    label('New for you') + group(o.newRows ?? newRows(o), 'new'),
  overlay: o.overlay,
})

const prHead = (o = {}) => `<div class="hd"><div><span class="mu">ANCR-5737 · S3 of 7 · Next: #14738</span><h4 style="margin-top:3px">Ad-hoc return flow <span class="mu">#14737</span></h4></div><span class="rt">${sessionChip(o.chip ?? 'Claude · dev-vm · free · 23%', 'chip')}${btn('⋯', { h: 'more' })}</span></div>` +
  `<div class="hd">${tabs(['Changes', 'Claude', 'GitHub'], o.tab ?? 0, 'tabs')}<span class="rt mu">${o.readLine ?? 'You read 140 of 412 lines · 180 proven mechanical folded'}</span></div>`
const LINES = [[' ', 'func returnInvoice(ctx context.Context, inv Invoice) error {'], ['-', '    if inv.Status != Paid {'], ['+', '    if !inv.CanReturn() {'], [' ', '        return ErrNotReturnable'], [' ', '    }'], ['+', '    if err := ledger.Reverse(ctx, inv.ID); err != nil {'], ['+', '        return err'], [' ', '    }'], ['+', '    return emailReturned(ctx, inv)'], [' ', '}']]
const STEPS = (on = 2, viewedUpTo = 2) => [
  { t: 'POST /returns route', v: viewedUpTo > 0, on: on === 0, tag: 'plumbing' },
  { t: 'ReturnHandler.Handle', v: viewedUpTo > 1, on: on === 1, tag: 'logic' },
  { t: 'returnInvoice', v: viewedUpTo > 2, on: on === 2, tag: 'logic', h: 'step-ret' },
  { t: 'ledger.Reverse', v: viewedUpTo > 3, on: on === 3, tag: 'logic', h: 'step-ledger' },
  { t: 'emailReturned', on: on === 4, tag: 'plumbing' },
  { t: 'returnFixtures', tag: 'claimed mechanical', h: 'claimed' },
]
const pr = (o = {}) => app({
  solo: true,
  main: prHead(o) + (o.state ?? stateBar('o', 'In review', 'Step 3 of 5 · 0 requests', btn('Reorder…', { ghost: 1 }) + btn('Viewed, next step', { p: 1, h: 'viewednext' }), 'state')) +
    `<div class="pr"><div>${steps(o.steps ?? STEPS(), 'steps')}${folded(o.foldText ?? '4 proven mechanical · 180 lines', 'folded')}${o.mechList ?? ''}</div>${o.body ?? code('billing/return.go', LINES, o.thread ?? null, o.threadAt ?? 5, 'Viewed, next step ⏎', 'code')}</div>`,
  overlay: o.overlay,
})

/* ---------- flow: morning ---------- */
FLOWS.push({
  id: 'morning', order: 1, group: 'Daily use', title: 'A morning in the Inbox', summary: 'See what happened, clear what blocks',
  scenes: [
    { who: 'see', say: 'You open Software Factory. It lands on the Inbox: one list of everything where the next move is yours.', note: 'The 3 in the sidebar is the only count in the app. The same number is in the tab title and the Dock.', screen: inbox(), point: 'nav-inbox' },
    { who: 'see', say: 'The blue strip says what Autopilot did while you were away: two draft fixes opened, a ticket moved to Ready for QA, a PR merged.', note: 'Every automatic write is in the Activity log, and ticket moves can be undone from there.', screen: inbox(), point: 'away' },
    { who: 'see', say: '"Blocked on you" lists work that cannot move until you act, most blocking first. This stopped merge holds up 4 PRs, so it is on top.', note: 'A PR ready for your review counts here when anything waits on it: a child PR, a build slice or the queue. #13839 is last in its stack, so it sits in New for you.', screen: inbox(), point: 'r-merge' },
    { who: 'you', say: 'Not sure why something is here? Each row can say which rule put it there and what removes it.', screen: inbox({ why: 1 }), point: 'r-merge' },
    { who: 'you', say: 'You press Resolve. The PR opens straight on the stopped merge.', screen: inbox({ why: 1 }), point: 'decide', click: true },
    { who: 'you', say: 'Claude explains the conflict. You tell it how to resolve it and press Try again. The merge queue takes over again.', screen: app({ solo: true, main: prHead({ chip: 'Claude · dev-vm · free · 31%' }) + stateBar('r', 'Merge stopped', 'Merging master changed the payment-method fallback', btn('Tell Claude how', { h: 'tell' }) + btn('Try again', { p: 1, h: 'retry' }), 'state') + S.card(`<b>Claude</b><div class="mu" style="margin-top:4px">Master now falls back to the default card when a method is missing. This branch throws instead. Keep the throw, or take master's fallback?</div><div class="cmp" style="margin-top:10px">Keep master's fallback and add a test for the missing method.<span class="rt">${btn('Try again with this', { p: 1, h: 'trywith' })}</span></div>`) }), point: 'trywith', click: true },
    { who: 'app', say: 'Back in the Inbox the merge row is gone by itself, because its reason went away. Two items left.', screen: inbox({ count: 2, sub: '2 blocked on you · 4 new', noStrip: 1, newRows: newRows() }).replace(/<div class="it"[^>]*data-h="r-merge"[\s\S]*?<\/span><\/div>/, ''), point: 'r-q' },
    { who: 'you', say: 'Not every item needs you now. Hover a row in "New for you" to Snooze it until later, or Clear it until something changes.', screen: inbox({ count: 2, sub: '2 blocked on you · 4 new', noStrip: 1, hover: 1 }).replace(/<div class="it"[^>]*data-h="r-merge"[\s\S]*?<\/span><\/div>/, ''), point: 'snooze', click: true },
    { who: 'see', say: 'Snoozed items wait under Later, and muted ones are always counted, so nothing silently disappears.', screen: inbox({ count: 2, sub: '2 blocked on you · 3 new', noStrip: 1, more: '1 more · Later: 2 snoozed · 1 muted', newRows: [newRows()[1], { dot: 'm', title: '1 more · Later: 2 snoozed · 1 muted', right: btn('Show', { ghost: 1, h: 'later' }) }] }).replace(/<div class="it"[^>]*data-h="r-merge"[\s\S]*?<\/span><\/div>/, ''), point: 'later' },
  ],
})

/* ---------- flow: review a PR ---------- */
const sendState = stateBar('o', 'Ready to send', '1 request', btn('Reorder…', { ghost: 1 }) + btn('Send review (1)', { p: 1, h: 'send' }), 'state')
const myThread = thread('You', 'change request', 'Wrap this error with the invoice id so the log says which one failed.', false, 'mythread')
FLOWS.push({
  id: 'review', order: 2, group: 'Daily use', title: 'Review a PR with Claude', summary: 'Read the logic, send requests, read replies',
  scenes: [
    { who: 'you', say: 'From the Inbox you open "Ready to review". The PR page has three tabs: Changes, Claude and GitHub.', screen: pr({ state: stateBar('m', 'No order', 'Claude has not ordered this PR yet', btn('Order the review', { p: 1, h: 'order' }), 'state'), steps: [], foldText: 'No steps yet', body: S.card('<div class="mu">412 changed lines in 9 files. Claude orders them into steps, each a function with its tests, callers before what they call.</div>') }), point: 'tabs' },
    { who: 'see', say: 'You did not pick a Claude session: the app reused the free session in this PR\'s worktree. The chip shows machine, free or busy, and how full its context is.', note: 'It only reuses a free session in the PR\'s own worktree. Anything else, and it asks you.', screen: pr({ state: stateBar('m', 'No order', 'Claude has not ordered this PR yet', btn('Order the review', { p: 1, h: 'order' }), 'state'), steps: [], foldText: 'No steps yet', body: S.card('<div class="mu">412 changed lines in 9 files.</div>') }), point: 'chip' },
    { who: 'you', say: 'The bar under the tabs always holds the one main action. Now it is Order the review.', screen: pr({ state: stateBar('m', 'No order', 'Claude has not ordered this PR yet', btn('Order the review', { p: 1, h: 'order' }), 'state'), steps: [], foldText: 'No steps yet', body: S.card('<div class="mu">412 changed lines in 9 files.</div>') }), point: 'order', click: true },
    { who: 'app', say: 'Claude orders the changes into steps and tags each one logic, plumbing or mechanical.', screen: pr({ state: stateBar('bl', 'Ordering', '1:10 of about 2:00', btn('Stop', { ghost: 1 }), 'state'), steps: [], foldText: 'Ordering…', body: S.card('<div class="mu">Reading 9 files · placing 412 lines</div>') }), point: 'state' },
    { who: 'see', say: 'Only proven mechanical steps fold: renames identical apart from names, moved code, generated code that regenerates the same. 180 of 412 lines.', note: 'Steps Claude only claims are mechanical stay open, marked "claimed mechanical". Billing, ledger, migrations, auth and external API code never folds.', screen: pr({ steps: STEPS(0, 0) }), point: 'folded' },
    { who: 'you', say: 'You walk the steps with j and k, or Viewed, next step.', screen: pr({ steps: STEPS(2, 2) }), point: 'viewednext', click: true },
    { who: 'you', say: 'You want a change. Every comment box has the same two buttons: Ask (answer now, change nothing) and Add to review (a request for the next send).', screen: pr({ thread: thread('You', 'new comment', 'Wrap this error with the invoice id so the log says which one failed.', true, 'mythread', 'askbtn', 'addbtn') }), point: 'addbtn', click: true },
    { who: 'you', say: 'A quick question instead? Ask answers at once, even while Claude is busy elsewhere, and never changes code.', screen: pr({ thread: myThread + thread('You', 'question', 'Does ledger.Reverse retry on a timeout?', false) + thread('Claude', 'answer', 'No. It fails fast; the caller retries through the job queue (jobs/retry.go:41).', false, 'answer') }), point: 'answer' },
    { who: 'you', say: 'The bar now says Ready to send. You press Send review.', screen: pr({ state: sendState, thread: myThread }), point: 'send', click: true },
    { who: 'app', say: 'Claude takes its turn: it makes the change, runs the tests, pushes, and replies to each request. You can keep reading meanwhile.', screen: pr({ state: stateBar('bl', 'Claude is working', '4 min · 23 tool calls', btn('Watch', { h: 'watch' }), 'state'), thread: myThread }), point: 'state' },
    { who: 'app', say: 'When it finishes, "Replies to read" lands in your Inbox, and the bar says Read replies.', screen: pr({ state: stateBar('o', 'Replies to read', 'Claude did 1 of 1', btn('Read replies', { p: 1, h: 'readr' }), 'state'), thread: myThread + thread('Claude', 'Done', 'Wrapped with fmt.Errorf("reverse invoice %s: %w", inv.ID, err) and added a test.', false, 'reply') }), point: 'reply' },
    { who: 'app', say: 'Claude pushed and asked nothing, so the next order of only the new lines starts by itself. It is logged with Undo, never silent.', screen: pr({ state: stateBar('o', 'In review', 'Cycle 2 · 14 new lines placed', btn('Viewed, next step', { p: 1 }), 'state'), readLine: 'Cycle 2 · new lines only', steps: [{ t: 'returnInvoice (changed)', on: true, tag: 'logic' }, { t: 'returnInvoice test (new)', tag: 'plumbing' }], foldText: '0 mechanical', overlay: toast('New lines placed in the order.', btn('Undo', { ghost: 1, h: 'undo' })) }), point: 'undo' },
  ],
})

/* ---------- gallery pages ---------- */
const itemPage = app({
  nav: 'work', pinnedOn: 0,
  main: `<div class="hd"><div>${pill('Feature')} <span class="mu">ANCR-5737 · dev-vm</span><h4 style="margin-top:5px">Return an ad-hoc invoice</h4></div><span class="rt"><span class="mu">Autopilot</span>${S.sw(true)}${btn('⋯')}</span></div>` +
    track(3, { Build: 0, Review: 4, Ship: 1, Verify: 0 }) +
    next('you', 'Next: you, read replies on #14737 · blocks 4', '+2 more for you · 1 merged · 1 merging', btn('Read replies', { p: 1 })) +
    label('Stack') + group([
      { dot: 'g', title: 'S1 Story 1 test and the return', desc: '#14734 · merged · on demo', right: pill('Merged', 'g') },
      { dot: 'bl', title: 'S2 Event readers', desc: '#14736 · checks running', right: pill('Merging', 'b') },
      { dot: 'o', title: 'S3 Ad-hoc return flow', desc: '#14737 · cycle 1 · behind its parent', right: pill('Replies to read', 'o') },
      { dot: 'm', title: 'S4, S5, S6 and the activity-log entry', desc: 'In review', right: btn('Show', { ghost: 1 }) },
    ]) +
    label('Timeline') + timeline([{ tone: 'g', text: 'Check on demo passed · ANCR-5790 moved to Ready for QA by Autopilot', action: btn('Undo', { ghost: 1 }) }, { tone: 'm', text: 'Spec check 10:00 · no differences' }]),
  chat: chat('Claude · lead of ANCR-5737 · context 41%', [{ text: 'S1 and S2 are in order. S3 to S6 wait for your review.' }, { me: true, text: 'Ask #14737 why the email test was skipped' }, { html: '<b>Sent to #14737</b> · it needs the demo mailbox. Added to the plan.' }], 'Message the lead…'),
})
window.PAGES = [
  { name: 'Inbox', desc: 'Home. What is blocked on you, most blocking first, then what is new for you.', screen: inbox() },
  { name: 'Work item', desc: 'One page per ticket: stage track with counts, the Next line, the stack, the timeline and the lead\'s chat.', screen: itemPage },
  { name: 'PR page', desc: 'Three tabs, one state bar with the main action, steps tagged by kind, mechanical code folded.', screen: pr({ thread: myThread }) },
]
window.SFX = { inbox, pr, prHead, itemPage, STEPS, LINES, newRows, inboxRows }
}
