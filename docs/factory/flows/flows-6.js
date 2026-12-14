/* Flows 6: when it goes wrong, and a task from start to PR. */
{
const S = window.SF
const { app, esc, hl, title, label, group, btn, pill, next, track, timeline, stateBar, policy, card, sheet, field } = S
const tl = (items, h) => timeline(items, h).replace('class="grp tl"', 'class="grp tl" style="display:block"')
const head = (kind, key, where, name, tone = '') => `<div class="hd"><div>${pill(kind, tone)} <span class="mu">${esc(key)} · ${esc(where)}</span><h4 style="margin-top:5px">${esc(name)}</h4></div><span class="rt"><span class="mu">Autopilot</span>${S.sw(true)}${btn('⋯')}</span></div>`
const inbox = (rows, sub, count) => app({ nav: 'inbox', count, main: title('Inbox', sub, '') + S.label('Blocked on you · most blocking first') + group(rows, 'blocked') })

/* ---------- 1. check on demo fails ---------- */
const bug = (o) => app({
  nav: 'work', count: o.count ?? 3,
  main: head('Bug', 'ANCR-9112', 'dev-vm', 'Late fee rounding', 'r') + track(o.cur ?? 5, {}, 'track') + o.next + label('Timeline') + tl(o.tl, 'tl') + (o.after ?? ''),
})
const failNext = next('you', 'Next: you, fix again (try 2 of 3) or revert #14790', 'The fix is in master and on demo · prod deploy is not held by the app', btn('Revert #14790', { h: 'revert' }) + btn('Fix again', { p: 1, h: 'again' }), 'next')
const failTl = [
  { tone: 'r', text: 'Check on demo failed · 3-decimal currencies still round up · video and the failing case', action: btn('Watch', { h: 'watch' }) },
  { tone: 'g', text: '#14790 merged by the queue · rollout watch started' },
  { tone: 'g', text: 'Fix #14790 approved by you' },
]

/* ---------- 2. Autopilot learns ---------- */
const POL = (o) => card(`<div class="hd"><b>Autopilot · ANCR-9112's project</b><span class="rt mu sm">accepted unchanged, last 30 days</span></div>`) +
  `<div class="grp" style="padding:4px 14px"${hl('pol')}>` +
  policy('Investigate new bugs', 'read-only · 19 of 19 used as is', 'By itself') +
  policy('Open a draft fix PR when confident', o.demoted ? 'Back to Ask me: a fix failed its check on demo today · 11 of 12' : '11 of 12 accepted unchanged', o.demoted ? 'Ask me' : 'By itself', 'fixrow') +
  policy('Hand frontend bugs over (Slack DM)', '24 of 24 accepted, none reopened or reverted · sends in your work hours', 'Ask me', 'dmrow') +
  `</div>` + (o.promote ? `<div class="strip"${hl('promote')}><b>Promote?</b> Hand over: 24 runs, all accepted, none reopened or reverted. Offered only after 20 runs.<span class="rt">${btn('Make it By itself')}${btn('Not yet', { ghost: 1 })}</span></div>` : '')

/* ---------- 3. not sure ---------- */
const notSure = app({
  nav: 'work',
  main: head('Bug', 'ANCR-9130', 'anchor-mac', 'Payout stuck in Pending', 'r') + track(1, {}, 'track') +
    next('you', 'Next: you, pick a way forward · Claude is not sure', 'Two causes fit the evidence; no fix is drafted', btn('Resolve', { p: 1 }), 'next') +
    card(`<b>Claude is not sure</b><div class="d" style="margin:4px 0 8px">The Column webhook arrived late, or the payout retry job skipped it. Logs support both. A fix for the wrong one would hide the real one.</div>` +
      S.opt(false, 'Look deeper: read the retry job runs for the last 7 days', pill('Claude suggests', 'b'), 'deeper') +
      S.opt(false, 'Fix the webhook timeout (cause 1)') + S.opt(false, 'Hand over to a teammate') + S.opt(false, 'Not a bug'), 'card'),
})

/* ---------- 4. stack conflict ---------- */
const conflict = app({
  nav: 'work', solo: false,
  main: `<div class="hd"><div><span class="mu">ANCR-5737 · S4 of 7</span><h4 style="margin-top:5px">Return email <span class="mu">#14738</span></h4></div></div>` +
    stateBar('r', 'Update stopped', 'Conflict in billing/return.go: S3 renamed returnInvoice, S4 still calls the old name', btn('Let Claude resolve it', { p: 1, h: 'resolve' }) + btn('Show the conflict'), 'state') +
    card(`<b>What happened</b><div class="d">S4 was not changed: nothing was pushed. S5 waits too. Claude can resolve it in S4's session and you review only the resolution, as one step.</div>`, 'what'),
})

/* ---------- 5. wrong move, undo, delay window ---------- */
const activity = (o = {}) => app({
  nav: 'activity',
  main: title('Activity', '', btn('Pause all', { ghost: 1 })) +
    label('Waiting to send · you can still stop these') + group([
      { dot: 'o', title: 'Slack DM to Dana · hand over ANCR-9120', desc: 'written 03:10 by Autopilot · sends at 09:00, your work hours', right: btn('Read') + btn('Cancel', { h: 'cancel' }), h: 'delay' },
    ]) +
    label('Done by Autopilot today') + group([
      o.undone
        ? { dot: 'm', title: 'ANCR-5790 back to In QA', desc: 'undone by you · 10:14', right: btn('Set this row to Ask me', { h: 'askme' }), h: 'move' }
        : { dot: 'g', title: 'ANCR-5790 moved to Done', desc: 'check on demo passed · 09:58 · should have gone to Ready for QA', right: btn('Undo move', { h: 'undo' }), h: 'move' },
      { dot: 'g', title: '#14790 merged by the queue', desc: '09:31 · you approved it at 09:10' },
    ], 'log'),
})

/* ---------- 6. reopen after close ---------- */
const reopen = inbox([
  { dot: 'r', title: 'Reopened · ANCR-5737 Return an ad-hoc invoice', pill: ['ANCR-9140'], desc: 'New bug on returned invoices points at #14737 · was closed 3 days ago', why: 'Here because a bug was linked to a closed feature. It went back to Verify, even though it was archived.', right: btn('Open', { p: 1, h: 'open' }), h: 'reopen' },
  { dot: 'o', title: 'Replies to read · #14741', desc: 'Claude did 2 of 2 requests · 15 min', right: btn('Read') },
], '2 blocked on you · 1 new', 2)

/* ---------- 7. machine down ---------- */
const down = app({
  nav: 'activity', failed: true,
  main: title('Activity', '', btn('Pause all', { ghost: 1 })) +
    stateBar('r', 'homebox is not answering', 'since 10:20 · ssh timed out · 2 runs stopped · its work waits until it is back', btn('Check again', { p: 1, h: 'check' }), 'down') +
    label('Machines') + S.group([
      { dot: 'r', title: 'homebox', desc: 'not answering · ANCR-8052 waits for it', right: btn('Move to another machine', { h: 'move' }) },
      { dot: 'g', title: 'dev-vm', desc: 'CPU 61% · 5 sessions' },
      { dot: 'g', title: 'anchor-mac', desc: 'CPU 28% · 2 sessions · new items go here for now', h: 'reroute' },
    ]),
})

/* ---------- 8. teammates on GitHub ---------- */
const team = inbox([
  { dot: 'o', title: 'Changes requested by Dana · #14737', pill: ['ANCR-5737'], desc: '"The return should keep the original invoice number" · 20 min', why: 'A teammate\'s change request blocks the merge, so it is Blocked on you. Plain comments land in New for you.', right: btn('Open'), h: 'dana' },
  { dot: 'o', title: 'Question from Claude · #14736', desc: 'Should the activity log keep the old event name? · 40 min', right: btn('Answer') },
], '2 blocked on you · 2 new', 2)

FLOWS.push({
  id: 'wrong', order: 8.5, group: 'Bugs and the factory', title: 'When it goes wrong', summary: 'Failed check, Claude not sure, conflicts, a wrong move, a reopen, a dead machine',
  scenes: [
    { who: 'app', say: 'The fix for ANCR-9112 merged, but the check on demo failed: 3-decimal currencies still round up. The video and the failing case are on the timeline.', screen: bug({ next: failNext, tl: failTl }), point: 'watch' },
    { who: 'app', say: 'A failed check drops "Open a draft fix PR" back to Ask me for this project, so the next try waits for your click.', screen: app({ nav: 'settings', main: title('Autopilot', '', '') + POL({ demoted: 1 }) }), point: 'fixrow' },
    { who: 'you', say: 'The bug asks you: fix again in the same session, which knows what it tried, or revert the fix. Both go through the merge queue.', note: 'After 3 failed tries the bug stops and stays Blocked on you.', screen: bug({ next: failNext, tl: failTl }), point: 'next' },
    { who: 'see', say: 'When Claude is not sure, it does not guess a fix. The bug stops in Decide with the causes, the evidence and a suggested next step.', screen: notSure, point: 'card' },
    { who: 'app', say: 'A stack update hit a conflict. Nothing was pushed. The PR says why, and the Inbox has it under Blocked on you.', screen: conflict, point: 'state' },
    { who: 'you', say: 'Let Claude resolve it. It runs in S4\'s own session, and you review only the resolution, as one step.', screen: conflict, point: 'resolve', click: true },
    { who: 'see', say: 'Messages to people wait before they go out: at least 10 minutes, and only inside your work hours. This DM was written at 3 am and waits for 9:00.', screen: activity(), point: 'delay' },
    { who: 'you', say: 'Autopilot moved ANCR-5790 to Done, but it should have gone to Ready for QA. Undo move puts it back.', screen: activity(), point: 'undo', click: true },
    { who: 'you', say: 'Then one click sets that row to Ask me, so the next move waits for you.', screen: activity({ undone: 1 }), point: 'askme', click: true },
    { who: 'app', say: 'Three days after Close, a new bug points at #14737. The feature reopens into Verify and shows up in your Inbox, even though it was archived.', screen: reopen, point: 'reopen' },
    { who: 'app', say: 'homebox stops answering. New items go elsewhere, and ANCR-8052 waits until it is back. Nothing is pushed before it is finished, so Move takes what is on GitHub and redoes the rest.', screen: down, point: 'down' },
    { who: 'see', say: 'Teammates count too. Dana\'s change request on GitHub blocks the merge, so it is Blocked on you. A plain comment goes to New for you.', screen: team, point: 'dana' },
  ],
})

/* ---------- a task ---------- */
const task = (o) => app({
  nav: 'work',
  main: head('Task', 'no ticket', 'dev-vm', 'Burn down the anchorlint baseline in billing/') + track(o.cur, {}, 'track') + o.next + (o.body ?? ''),
  overlay: o.overlay,
})
const stepRows = (st) => group([
  { dot: st[0], title: '1. Count the violations per rule in billing/', desc: st[0] === 'g' ? '212 in 9 rules' : '' },
  { dot: st[1], title: '2. Fix the 3 safe rules with the autofixer', desc: 'one commit per rule · the commit hook lowers the baseline' },
  { dot: st[2], title: '3. Run the billing e2e tests on demo', desc: 'runs as you: needs your demo login', right: pill('asks you first', 'o') },
  { dot: st[3], title: '4. Open a draft PR', desc: '' },
], 'plan')
const newTask = sheet(
  `<b class="t">New task</b>` + field('What should happen', 'Burn down the anchorlint baseline in billing/', 'what') +
  `<div class="hd" style="margin-top:6px"><span class="rt">${btn('Start now', { ghost: 1 })}${btn('Plan first', { p: 1, h: 'plan1' })}</span></div>`, 'sheet')
const runAs = card(`<b>Run as you</b> <span class="mu sm">· logged in Activity</span><div class="d" style="margin:4px 0 8px">This step needs your demo login. Commands the repo keeps for you alone are never offered.</div>` +
  `<div class="cd"><div class="l">  cd ~/mono/playwright-e2e && yarn test billing --env demo</div></div>` +
  `<div class="hd" style="margin-top:8px"><span class="rt">${btn('Copy')}${btn('Run it for me on dev-vm', { p: 1, h: 'runme' })}</span></div>`, 'runas')

FLOWS.push({
  id: 'task', order: 4.5, group: 'Building features', title: 'A task, from a sentence to a PR', summary: 'Plan, approve, run, report',
  scenes: [
    { who: 'you', say: 'A task is work without a feature ticket. New… → Task, one sentence, then Plan first or Start now.', screen: task({ cur: 0, next: '', overlay: newTask }), point: 'plan1', click: true },
    { who: 'app', say: 'Claude reads the code and writes a plan. Steps that touch shared things are marked "asks you first".', screen: task({ cur: 1, next: next('you', 'Next: you, approve the plan', '4 steps · 1 asks you first', btn('Approve and start', { p: 1, h: 'approve' }), 'next'), body: label('Plan') + stepRows(['m', 'm', 'm', 'm']) }), point: 'plan' },
    { who: 'you', say: 'You can edit the plan or ask for a new one. Approve and start.', screen: task({ cur: 1, next: next('you', 'Next: you, approve the plan', '4 steps · 1 asks you first', btn('Approve and start', { p: 1, h: 'approve' }), 'next'), body: label('Plan') + stepRows(['m', 'm', 'm', 'm']) }), point: 'approve', click: true },
    { who: 'app', say: 'Steps run in order, each with its state. Step 3 stops and asks, as the plan said.', screen: task({ cur: 2, next: next('you', 'Next: you, step 3 needs your yes', 'It runs a command as you', btn('Yes, go on', { p: 1 }), 'next'), body: label('Plan') + stepRows(['g', 'g', 'o', 'm']) }), point: 'next' },
    { who: 'see', say: 'Some commands must run as you. They have their own tier: you see the exact command and where it runs, and it is logged. Run it for me, or Copy.', screen: task({ cur: 2, next: '', body: runAs }), point: 'runme' },
    { who: 'app', say: 'The report says what is done, what is left and the PR. From here the PR is reviewed like any other.', screen: task({ cur: 3, next: next('you', 'Next: you, review #14812', 'Done: 3 rules fixed, 71 fewer violations, e2e green · Left: 6 rules need real changes', btn('Review #14812', { p: 1 }), 'next'), body: label('Plan') + stepRows(['g', 'g', 'g', 'g']) }), point: 'next' },
  ],
})

window.PAGES = window.PAGES || []
window.PAGES.push(
  { name: 'Autopilot rows that learn', desc: 'Each row shows how often you accepted its work unchanged. A failed check drops it to Ask me; a clean record offers a promotion.', screen: app({ nav: 'settings', main: title('Autopilot', '', '') + POL({ demoted: 1, promote: 1 }) }) },
  { name: 'Waiting to send', desc: 'Writes that cannot be undone wait 10 minutes in Activity with Cancel. Ticket moves have Undo.', screen: activity() },
)
}

/* ---------- the factory learns ---------- */
{
const S = window.SF
const X = window.SFX
const { app, esc, hl, title, label, group, btn, pill, next, card, stats } = S
const inboxL = (rows, newRows) => app({ nav: 'inbox', count: 2, main: title('Inbox', '2 blocked on you · 3 new', '') + label('Blocked on you') + group(rows) + label('New for you') + group(newRows, 'new') })
const blockedTwo = [
  { dot: 'o', title: 'Question from Claude · #14736', desc: 'Old event name for returned invoices? · 40 min · ~2 min answer', right: btn('Answer') },
  { dot: 'o', title: 'Replies to read · #14737', desc: '5 of 6 done · 15 min · ~6 min', right: btn('Read') },
]
const ruleRow = { dot: 'bl', title: 'Make it a rule?', desc: 'You asked 3 times this week to "wrap errors with the invoice id" · #14737, #14790, #14812', why: 'Saying yes opens a PR to the review skill. You approve it like any PR.', right: btn('Make it a rule', { h: 'rule' }) + btn('Not now', { ghost: 1 }), h: 'rulerow' }
const auditRow = { dot: 'bl', title: 'Check one folded step · #14737', desc: 'Picked at random from today\'s folded steps · "moved returnTypes to types.go" · ~1 min', right: btn('Check', { h: 'check' }), h: 'auditrow' }
const reqRow = { dot: 'bl', title: 'Review requested by Omer · #14820', desc: 'Partial refunds: CSV export · 2 h old · ~15 min', right: btn('Start review'), h: 'omer' }
const auditCard = card(`<b>Was this really mechanical?</b><div class="d" style="margin:4px 0 8px">Folded as a move: same content hash in types.go. The diff is shown below the steps.</div><div class="hd"><span class="rt">${btn('It hid logic', { h: 'bad' })}${btn('Yes, mechanical', { p: 1, h: 'good' })}</span></div>`, 'audit')
const weekly = app({ nav: 'activity', main: title('Activity', 'This week', '') + stats([['Lines you read', '34%'], ['Fold checks · hidden logic', '0 of 6', 'fold'], ['Proposals accepted unchanged', '88%'], ['Ticket to merged', '3.1 days']]) +
  label('How the factory did') + group([
    { dot: 'g', title: 'Check-on-demo fail rate', desc: '1 of 9 fixes failed its first check', right: pill('11%') },
    { dot: 'g', title: 'Cost per merged PR', desc: '$4.10 · 31 PRs merged', right: pill('$4.10') },
    { dot: 'm', title: 'Counted since step 0', desc: 'clicks per PR 41 → 23 · the baseline was recorded before the redesign' },
  ]) })

FLOWS.push({
  id: 'learn', order: 8.7, group: 'Bugs and the factory', title: 'The factory learns', summary: 'Rules from repeated requests, fold checks, a pre-review gate, measures',
  scenes: [
    { who: 'see', say: 'A PR only reaches "Ready to review" after its checks are green and a fresh Claude session has reviewed it. You read clean PRs.', note: 'The fresh session uses a different model where one is available, so it misses different things than the one that wrote the code.', screen: inboxL(blockedTwo, [{ dot: 'bl', title: 'Ready to review · #13839', desc: 'checks green, pre-review passed · ~25 min', right: btn('Start review') }, reqRow]), point: 'new' },
    { who: 'see', say: 'Teammates\' PRs that ask for your review are in New for you too, with their age. They open in the same PR page.', screen: inboxL(blockedTwo, [{ dot: 'bl', title: 'Ready to review · #13839', desc: 'checks green, pre-review passed · ~25 min', right: btn('Start review') }, reqRow]), point: 'omer' },
    { who: 'app', say: 'You asked for the same change three times this week. The app proposes making it a rule, so you never write that comment again.', screen: inboxL(blockedTwo, [ruleRow, auditRow]), point: 'rulerow' },
    { who: 'you', say: 'Make it a rule opens a small PR to the review skill. Claude follows it from then on.', screen: inboxL(blockedTwo, [ruleRow, auditRow]), point: 'rule', click: true },
    { who: 'app', say: 'Once a day one folded step is picked at random for you to check. It takes a minute.', screen: inboxL(blockedTwo, [auditRow]), point: 'auditrow' },
    { who: 'you', say: 'If a folded step hid logic, one click says so: that kind of fold stops until it is fixed.', screen: app({ nav: 'inbox', count: 2, main: title('Check a folded step', '#14737 · moved returnTypes to types.go', '') + auditCard + S.code('billing/types.go', [[' ', 'type ReturnReason string'], [' ', 'const ('], [' ', '  ReasonDuplicate ReturnReason = "duplicate"'], [' ', ')']], null, -1, 'moved from return.go · same hash') }), point: 'audit' },
    { who: 'see', say: 'Activity › This week shows the factory, not only the screen: fold checks, proposals accepted, lead time, fail rate and cost per merged PR.', note: 'Counting starts in step 0, before any redesign, so "half of today" has a real today.', screen: weekly, point: 'fold' },
  ],
})

/* first run */
const firstRun = app({ nav: 'inbox', count: 0, running: false, pinned: '<a class="mu">Nothing pinned yet</a>',
  main: title('Welcome', 'Three steps and the factory can start', '') + group([
    { dot: 'g', title: 'Connect Linear', desc: 'Connected as Matan · reads your tickets and bugs', right: pill('Done', 'g') },
    { dot: 'o', title: 'Add a machine', desc: 'Where Claude works. An ssh host you can reach; the app checks CPU, memory and disk.', right: btn('Add a machine', { p: 1 }) },
    { dot: 'm', title: 'Add your first project', desc: 'Start a ticket, or track one you already work on', right: btn('New…') },
  ]) + card(`<span class="mu">The Inbox is empty until something needs you. Work, Activity and Settings each say what fills them.</span>`) })
window.PAGES.push({ name: 'First run', desc: 'A three-step checklist: connect Linear, add a machine, add a project. Each place has a plain empty state.', screen: firstRun })
}
