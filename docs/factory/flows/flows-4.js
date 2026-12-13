/* Flows 4: Control. Autopilot policy, the Activity page, ⌘K and Settings. Also adds 4 gallery pages. */
{
const S = window.SF
const X = window.SFX
const { app, title, label, group, row, btn, pill, strip, stateBar, sheet, palette, field, card, toast, muted, sw, hl, esc } = S

/* ---------- small local atoms ---------- */
const SEG = ['By itself', 'Ask me', 'Never']
const seg = (on, hs = {}, only) => `<span class="seg">${(only ?? SEG).map((s) => `<span class="${s === on ? 'on' : ''}"${hl(hs[s])}>${s}</span>`).join('')}</span>`
/* polRow: {name, pill:[t,tone], sub, on, h, hs:{option:h}, only} */
const polRow = (p) => `<div class="pol"${hl(p.h)}><div><b>${esc(p.name)}</b>${p.pill ? ' ' + pill(p.pill[0], p.pill[1]) : ''}${p.sub ? `<div class="d">${esc(p.sub)}</div>` : ''}</div>${seg(p.on, p.hs, p.only)}</div>`
const polGroup = (rows, h) => `<div class="grp"${hl(h)}>${rows.map(polRow).join('')}</div>`
const chipRow = (list, on, hp = '') => `<div class="chs">${list.map((c, i) => `<span class="ch${i === on ? ' on' : ''}"${hl(hp ? hp + i : '')}>${esc(c)}</span>`).join('')}</div>`

/* ---------- Autopilot ---------- */
const POLICY = (o = {}) => [
  { name: 'Investigate new bugs', pill: ['read-only', 'g'], on: 'By itself', h: 'p-inv' },
  { name: 'Watch rollouts, check fixes on demo', pill: ['writes to test only', 'b'], on: 'By itself', h: 'p-watch' },
  { name: 'Open a draft fix PR when confident', on: o.fixOn ?? 'Ask me', h: 'p-fix', hs: { 'By itself': 'fix-self' } },
  { name: 'Create Linear tickets for dev-test bugs', sub: 'Batched: one click creates them all', on: 'Ask me', h: 'p-tickets' },
  { name: 'Hand frontend bugs over (Slack DM)', on: 'Ask me', h: 'p-hand' },
  { name: 'Move my fixed tickets to Ready for QA / Done', sub: 'Undo from the Activity log', on: 'Ask me', h: 'p-move' },
  { name: 'Merge', sub: 'Only through the merge queue, after you approve', on: 'Never', only: ['Never'], h: 'p-merge' },
]
const counts = (o) => o.fixOn === 'By itself' ? '3 by itself, 3 ask' : '2 by itself, 4 ask'
const policyPage = (o = {}) => app({
  nav: 'work', pinnedOn: 0, paused: o.paused,
  main: `<div class="hd"><div><span class="mu">ANCR-5737 · Return an ad-hoc invoice</span><h4 style="margin-top:3px">Autopilot <span class="mu" style="font-size:14px;font-weight:500">${counts(o)}</span></h4></div><span class="rt"><span class="mu">On</span>${sw(true, 'ap-sw')}${o.preview || o.overlay ? btn('Done') : btn('Done', { p: 1, h: 'done' })}</span></div>` +
    polGroup(POLICY(o), 'policy') +
    (o.preview ? strip('Preview', 'This starts 2 fixes now: ANCR-9112 and ANCR-9120.', btn('Cancel', { ghost: 1 }) + btn('Save', { p: 1, h: 'save' }), 'preview') : '') +
    stateBar('m', 'Daily limits · 60 runs, $40', 'all projects · 23 runs, $14 today · build slices and your own runs do not count', btn('Change', { h: 'cap' }), 'capbar'),
  overlay: o.overlay,
})
const apHead = (text, h = 'ap-head') => `<span class="ch"${hl(h)}>Autopilot · ${esc(text)}</span>${sw(true, 'ap-sw')}`
const itemWithHead = (text) => X.itemPage.replace('<span class="mu">Autopilot</span><span class="sw on"></span><span class="b">⋯</span>', apHead(text))

const capSheet = sheet(`<b class="t">Daily limits · all projects</b>` + muted('For runs Autopilot starts by itself. Build slices and runs you start do not count. Reaching either pauses Autopilot and puts one item in your Inbox.') +
  field('Runs per day', '60', 'cap-f') + field('Budget per day', '$40') +
  `<div class="hd" style="margin-top:6px"><span class="rt">${btn('Cancel')}${btn('Save', { p: 1, h: 'cap-save' })}</span></div>`, 'capsheet')

const apInbox = (o = {}) => app({
  nav: 'inbox', count: 3, paused: o.paused,
  main: title('Inbox', '3 blocked on you · 3 new', S.chips(['All', 'ANCR-5737', 'ANCR-8052'], 0)) +
    label('Blocked on you · most blocking first') + group([
      { dot: 'o', title: 'Autopilot asks · Create 3 tickets for dev-test bugs', pill: ['ANCR-5737'], desc: 'From the dev-test report: late fee rounding, empty memo, wrong due date · 5 min', why: 'Here because "Create Linear tickets" is set to Ask me.', right: btn('Not now', { ghost: 1 }) + btn('Create 3 tickets', { p: 1, h: 'create3' }), h: 'r-ap' },
      { dot: 'o', title: 'Autopilot asks · Hand ANCR-9120 over to Dana', pill: ['ANCR-9120'], desc: 'Frontend bug, confident · drafts a Slack DM with the findings · 12 min', right: btn('Send', { h: 'send-dm' }), h: 'r-ap2' },
      X.inboxRows()[1],
    ], 'blocked') +
    label('New for you') + group([X.newRows()[0], { dot: 'm', title: '2 more · Later: 1 snoozed', right: btn('Show', { ghost: 1 }) }]),
})

const settingsNav = ['General', 'Projects', 'Review', 'Inbox', 'Integrations', 'Machines', 'Keyboard', 'This device']
const settings = (on, body, o = {}) => app({
  nav: 'settings', paused: o.paused,
  main: title('Settings', 'Saved on the server, for every device') +
    `<div style="display:grid;grid-template-columns:150px minmax(0,1fr);gap:16px;min-height:0">` +
    `<div class="sps">${settingsNav.map((s) => `<div class="${s === on ? 'on' : ''}"${hl('sec-' + s.toLowerCase().replace(/ /g, '-'))}>${esc(s)}</div>`).join('')}</div>` +
    `<div style="display:flex;flex-direction:column;gap:11px;min-width:0">${body}</div></div>`,
  overlay: o.overlay,
})
const generalBody = (o = {}) =>
  label('Autopilot') + group([
    { title: 'Autopilot for new projects', desc: 'On. Read-only actions by themselves, every write asks you first.', right: sw(true, 'def-ap'), h: 'g-def' },
    { title: 'Pause all', desc: o.paused ? 'Paused at 11:20 · runs already started finish' : 'One switch for every project. Also in the sidebar and Activity.', right: o.paused ? btn('Resume', { p: 1, h: 'resume' }) : sw(false, 'g-pause'), h: 'g-pause-row' },
  ]) +
  label('Bugs without a feature') + polGroup([
    { name: 'Investigate alerts with no feature', pill: ['read-only', 'g'], on: 'By itself', h: 'b-inv' },
    { name: 'Open a draft fix PR when confident', on: 'Ask me', h: 'b-fix' },
  ], 'bugs-nofeat') +
  label('Notifications') + group([
    { title: 'Mac menu bar', desc: 'Only when something enters Blocked on you, bundled, once per subject in 10 min', right: sw(true), h: 'g-notif' },
    { title: 'Quiet hours', desc: '20:00 to 08:00 · everything still lands in the Activity log', right: btn('Change', { h: 'quiet' }), h: 'g-quiet' },
  ]) + (o.primary === false ? '' : `<div class="hd"><span class="mu sm">Improvement scan runs once a day, at 06:00.</span><span class="rt">${o.paused ? '' : btn('Done', { p: 1 })}</span></div>`)

/* ---------- Activity ---------- */
const ACT_TABS = ['Now', 'Merging', 'Watching', 'Machines', 'Log', 'This week']
const activity = (tab, body, o = {}) => app({
  nav: 'activity', paused: o.paused, failed: o.failed,
  main: title('Activity', o.paused ? 'Autopilot paused · runs already started finish' : 'Autopilot on', o.noPrimary ? btn('Pause all', { h: 'pauseall' }) : o.paused ? btn('Resume', { p: 1, h: 'resume' }) : btn('Pause all', { p: 1, h: 'pauseall' })) +
    S.stats([['Running', '2', 'st-run'], ['Queued · CI 4 runs, 38 min', '3', 'st-q'], ['Autopilot runs · of 60', '23', 'st-cap'], ['Cost · of $40', '$14', 'st-cost']]) +
    chipRow(ACT_TABS, tab, 'at-') + body,
  overlay: o.overlay,
})
const ro = pill('read-only', 'g'), wc = pill('writes code', 'o')
const nowBody = (o = {}) => label('Now') + group([
  { dot: 'bl', title: 'Review run · #14737 Ad-hoc return flow', desc: 'dev-vm · 6 min · 41 tool calls', right: wc + (o.stopped ? pill('Stopped', 'r') : btn('Open', { h: 'open-run' })), h: 'run-review' },
  { dot: 'bl', title: 'Investigate · SCOUT-4X Agreement PDF render failed', desc: 'anchor-mac · 4 min · 18 tool calls', right: ro + btn('Open'), h: 'run-inv' },
  { dot: 'bl', title: 'Check on demo · ANCR-5790', desc: 'dev-vm · 1 min · Autopilot', right: ro + btn('Open'), h: 'run-check' },
]) + label('Queued') + group([
  { dot: 'm', title: 'Order the review · #13839', desc: 'waits for a free session on dev-vm', right: ro, h: 'q-1' },
  { dot: 'm', title: 'Draft fix · ANCR-9112 Late fee rounding', desc: 'Autopilot · starts when the review run ends', right: wc },
  { dot: 'm', title: 'Spec check · ANCR-8052', desc: 'daily at 10:00 · in 12 min', right: ro },
])
const transcript = sheet(`<div class="hd"><b class="t">Review run · #14737</b><span class="rt">${wc}</span></div>` + muted('dev-vm · 6 min · 41 tool calls · Claude\'s turn on your 1 request') +
  `<div class="cd" style="margin:6px 0"><div class="l">› Read billing/return.go</div><div class="l">› Edit billing/return.go  +3 −1</div><div class="l">› Run go test ./billing/...</div><div class="l a">  ok  billing  2.41s</div><div class="l">› git push origin s3-return-flow</div><div class="l">  writing the reply to your request…</div></div>` +
  `<div class="cmp" style="margin-top:2px">Message this run…<span class="rt">${btn('Message', { p: 1, h: 'msg' })}</span></div>` +
  `<div class="hd" style="margin-top:6px">${muted('Stop keeps the transcript.')}<span class="rt">${btn('Retry', { h: 'retry' })}${btn('Stop', { danger: 1, h: 'stop' })}</span></div>`, 'transcript')
const mergingBody = label('Merge queue · one at a time') + group([
  { dot: 'bl', title: '#14736 Event readers', pill: ['ANCR-5737'], desc: 'Rebased on master ✓ · checks 3 of 5 ● · then merge ○', right: pill('Merging', 'b') + btn('Stop merging'), h: 'q-now' },
  { dot: 'm', title: '#14140 Bulk create: pricing from history', pill: ['ANCR-8052'], desc: 'Approved 10:20 · waits for #14736', right: pill('Queued') },
  { dot: 'm', title: '#14166 Payment-method fallback', pill: ['ANCR-8725'], desc: 'Merge stopped · a decision is in your Inbox', right: pill('Stopped', 'r') },
]) + card(muted('Nothing merges except through this queue, and only after you approve. Autopilot can never merge.'))
const watchingBody = label('Watching · every timer, last and next tick') + group([
  { dot: 'g', title: 'Merge queue', desc: 'last tick 20 s ago · next in 40 s', h: 'w-queue' },
  { dot: 'r', title: 'Jobs timer missed 3 ticks', desc: 'last tick 4 min ago · should tick every minute · also in the Inbox', right: btn('Details', { h: 'w-details' }), h: 'w-jobs' },
  { dot: 'g', title: 'Rollouts · 2 watched', desc: 'ANCR-5790 checked on demo · next check 10:40', h: 'w-roll' },
  { dot: 'g', title: 'Spec check', desc: 'daily at 10:00 · last: no differences' },
  { dot: 'g', title: 'Improvement scan', desc: 'once a day · next at 06:00' },
  { dot: 'g', title: 'Waits · 1', desc: 'Product, copy for ANCR-5737 · asked 1 day ago' },
])
const machinesBody = label('Machines') + group([
  { dot: 'g', title: 'dev-vm', desc: 'load 2 runs · CPU 62% · 3 worktrees', right: pill('Up', 'g'), h: 'm-dev' },
  { dot: 'g', title: 'anchor-mac', desc: 'load 1 run · CPU 18% · investigations run here', right: pill('Up', 'g'), h: 'm-mac' },
  { dot: 'r', title: 'homebox', desc: 'Unreachable since 09:52 · 2 queued runs wait for it · also in the Inbox', right: pill('Unreachable', 'r') + btn('Check again', { h: 'm-check' }), h: 'm-home' },
]) + card(muted('An unreachable machine is its own state. Its work waits; nothing is shown as an empty list.'))
const logBody = (o = {}) => label('Log · every automatic write and where it wrote') + group([
  { dot: o.undone ? 'm' : 'g', title: o.undone ? 'Moved ANCR-5790 back to In Review' : 'Moved ANCR-5790 to Ready for QA', desc: o.undone ? 'You · Linear · undo of the 10:05 move · 10:31' : 'Autopilot · Linear · check on demo passed · 10:05', right: o.undone ? '' : btn('Undo', { h: 'undo' }), h: 'log-move' },
  { dot: 'g', title: 'Opened draft PR #14790', desc: 'Autopilot · GitHub · fix for ANCR-9112 · 09:40', right: btn('Open', { ghost: 1 }) },
  { dot: 'g', title: 'Created ANCR-9131, 9132, 9133', desc: 'You approved in the Inbox · Linear · from the dev-test report · 09:12', right: btn('Open', { ghost: 1 }) },
  { dot: 'g', title: 'Sent the ANCR-9120 hand-over to Dana', desc: 'Autopilot · Slack DM · frontend bug · 08:55' },
  { dot: 'g', title: 'Merged #14734', desc: 'Merge queue · GitHub · after your approve · 08:30' },
])
const weekBody = label('This week · how much you read') + card(`<div style="display:flex;gap:18px;align-items:center"><b style="font-size:40px;line-height:1">34%</b><div><b>You read 34% of changed lines</b><div class="d">Sample week. Down from 61% four weeks ago, because mechanical steps are folded.</div></div></div>`, 'week') +
  group([
    { dot: 'bl', title: 'logic', desc: '1,400 lines · you read 92%', right: pill('92%', 'b'), h: 'w-logic' },
    { dot: 'm', title: 'plumbing', desc: '900 lines · you read 40%', right: pill('40%') },
    { dot: 'm', title: 'mechanical', desc: '2,800 lines · you read 3%', right: pill('3%') },
    { dot: 'o', title: 'Bugs found later in lines you did not read', desc: '1 this week · ANCR-9140, in a plumbing step', right: btn('Open'), h: 'w-later' },
  ])

const timerInbox = app({
  nav: 'inbox', count: 3, failed: true,
  main: title('Inbox', '3 blocked on you · 4 new', S.chips(['All', 'ANCR-5737', 'ANCR-8052'], 0)) +
    label('Blocked on you · most blocking first') + group([
      { dot: 'r', title: 'Jobs timer missed 3 ticks · blocks all timed jobs', desc: 'Last tick 4 min ago on the server · 3 runs wait', why: 'Here because a watchdog counts missed ticks. Leaves when the timer ticks again.', right: btn('Details', { p: 1, h: 'timer-details' }), h: 'r-timer' },
      X.inboxRows()[1], X.inboxRows()[2],
    ], 'blocked') +
    label('New for you') + group(X.newRows()),
})

FLOWS.push({
  id: 'autopilot', order: 9, group: 'Control', title: 'Set up Autopilot', summary: 'Choose what runs by itself and what asks',
  scenes: [
    { who: 'see', say: 'Every feature has one Autopilot switch. It is on by default for new projects, and the header says how many actions run by themselves and how many ask you.', screen: itemWithHead('2 by itself, 4 ask'), point: 'ap-head' },
    { who: 'you', say: 'Autopilot is not one blunt switch. You click the header to see what it may do.', screen: itemWithHead('2 by itself, 4 ask'), point: 'ap-head', click: true },
    { who: 'see', say: 'A policy table: each action is By itself, Ask me or Never. Investigating bugs and watching rollouts only read, so they run by themselves.', note: 'Read-only runs get real tool limits on the server, not just a line in the prompt.', screen: policyPage(), point: 'p-inv' },
    { who: 'see', say: 'Anything that writes asks you first by default. Merge is fixed at Never: code only merges through the queue, after you approve.', screen: policyPage(), point: 'p-merge' },
    { who: 'you', say: 'Draft fix PRs have earned your trust, so you promote that row to By itself.', screen: policyPage(), point: 'fix-self', click: true },
    { who: 'you', say: 'Before it saves, a preview says what the change does right now: it starts 2 fixes. No surprises after you click.', screen: policyPage({ fixOn: 'By itself', preview: 1 }), point: 'save', click: true },
    { who: 'you', say: 'Daily limits keep a busy night from running away: 60 runs and $40 for all projects. Reaching either pauses Autopilot and tells you in the Inbox.', screen: policyPage({ fixOn: 'By itself', overlay: capSheet }), point: 'cap-f', click: true },
    { who: 'app', say: 'Ask me actions arrive in the Inbox as one-click proposals. Similar ones are batched, so three tickets are one click: Create 3 tickets.', note: 'What Autopilot does is logged in Activity. Linear moves can be undone there.', screen: apInbox(), point: 'create3' },
    { who: 'you', say: 'Need everything to stop? Pause all sits in the sidebar footer, and on the Activity page.', screen: apInbox(), point: 'pause', click: true },
    { who: 'see', say: 'The sidebar now says Autopilot paused. Runs already started finish; nothing new starts. Resume turns it back on.', screen: activity(0, nowBody(), { paused: true }), point: 'pause' },
    { who: 'see', say: 'Bugs that belong to no feature, like a stray alert, follow their own policy in Settings › General, with Pause all beside it.', screen: settings('General', generalBody({ paused: true }), { paused: true }), point: 'bugs-nofeat' },
  ],
})

FLOWS.push({
  id: 'activity', order: 10, group: 'Control', title: 'See what the factory is doing', summary: 'Runs, the merge queue, timers, machines, the log',
  scenes: [
    { who: 'see', say: 'Activity shows what Claude, the timers and the merge queue are doing. On top: running, queued, runs today against the daily cap, and today\'s cost.', screen: activity(0, nowBody()), point: 'st-cap' },
    { who: 'see', say: 'Now lists each run: what kind, on what, which machine and for how long. The tag says if it only reads or writes code.', screen: activity(0, nowBody()), point: 'run-review' },
    { who: 'you', say: 'You open the review run to see what Claude is doing.', screen: activity(0, nowBody()), point: 'open-run', click: true },
    { who: 'see', say: 'The run opens as its transcript. You can message it while it works, or retry it if it failed.', screen: activity(0, nowBody(), { noPrimary: 1, overlay: transcript }), point: 'msg' },
    { who: 'you', say: 'It is going the wrong way, so you stop it. The transcript stays, and Retry starts it again.', screen: activity(0, nowBody(), { noPrimary: 1, overlay: transcript }), point: 'stop', click: true },
    { who: 'see', say: 'Merging shows the queue, one PR at a time, with each step: rebase, checks, merge. Stop merging takes a PR out and keeps the approval.', screen: activity(1, mergingBody), point: 'q-now' },
    { who: 'see', say: 'Watching lists every timer with its last and next tick. The jobs timer has missed 3 ticks.', screen: activity(2, watchingBody, { failed: true }), point: 'w-jobs' },
    { who: 'app', say: 'A watchdog noticed by itself: Activity gets a red dot in the sidebar, and the Inbox gets "Jobs timer missed 3 ticks".', note: 'Never a number on Activity, only a spinner while work runs and a red dot when something failed.', screen: timerInbox, point: 'r-timer' },
    { who: 'see', say: 'Machines shows load per machine. An unreachable homebox is its own state, so its waiting work is never mistaken for an empty list.', screen: activity(3, machinesBody, { failed: true }), point: 'm-home' },
    { who: 'you', say: 'The Log has every automatic write and where it wrote: Linear, GitHub, Slack. A wrong ticket move is one click: Undo.', screen: activity(4, logBody()), point: 'undo', click: true },
    { who: 'see', say: 'This week shows how much of the changed code you read, split by tag, next to bugs found later in lines you skipped. Folding never hides its cost.', screen: activity(5, weekBody), point: 'week' },
  ],
})

/* ---------- Navigate: ⌘K, Work filters, Pinned, Settings ---------- */
const P5737 = [
  { dot: 'bl', title: 'ANCR-5737 Return an ad-hoc invoice', pill: ['Feature'], desc: 'Review 4 · Ship 1 · Next: you', right: muted('↵ Open'), sel: 1, h: 'k-feat' },
  { dot: 'o', title: '#14737 Ad-hoc return flow', pill: ['PR'], desc: 'S3 · replies to read', h: 'k-pr' },
  { dot: 'bl', title: '#14736 Event readers', pill: ['PR'], desc: 'S2 · merging' },
  { dot: 'g', title: '#14734 Story 1 test and the return', pill: ['PR'], desc: 'S1 · merged · on demo' },
  { dot: 'm', title: 'Run… on ANCR-5737', desc: 'Dev test the feature, compare spec, what is still open' },
]
const kInbox = (overlay) => X.inbox({ noStrip: 1, overlay })
const kPal = palette('5737', P5737, 'pal')
const linkPal = palette('https://github.com/acme/mono/pull/14737', [
  { dot: 'o', title: 'Open PR #14737 Ad-hoc return flow', pill: ['PR'], desc: 'ANCR-5737 · S3 of 7 · replies to read', right: muted('↵ Open'), sel: 1, h: 'k-link' },
  { dot: 'm', title: 'Open on GitHub', desc: 'In the browser' },
], 'pal')
const newPal = palette('new', [
  { dot: 'bl', title: 'New feature', desc: 'From a Linear ticket or a sentence · runs Understand', right: muted('↵'), sel: 1, h: 'k-new-f' },
  { dot: 'r', title: 'New bug', desc: 'Paste an alert, a ticket or describe it' },
  { dot: 'm', title: 'New task', desc: 'Plan, approve and start, then a PR' },
  { dot: 'o', title: 'New idea', desc: 'Think it through in cards, then draft a ticket' },
], 'pal')

const WORK_CHIPS = ['In progress', 'Features', 'Bugs', 'Tasks', 'Ideas', 'Pull requests', 'Tickets for you', 'This app', 'Archived']
const workPage = (on) => app({
  nav: 'work',
  main: title('Work', '', btn('New…', { p: 1, h: 'new' })) + S.workBar(0, on === 2 ? 4 : -1, 'filters', 'wc-') +
    group(on === 2 ? [
      { dot: 'o', title: 'ANCR-9078 Invoices won\'t sync to QBO', pill: ['Bug'], desc: 'Decide · backend, confident · fix proposed', right: pill('You', 'o') },
      { dot: 'bl', title: 'SCOUT-4X Agreement PDF render failed', pill: ['Bug'], desc: 'Understand · investigating on anchor-mac · 4 min', right: pill('App', 'b') },
      { dot: 'bl', title: 'ANCR-9112 Late fee rounding', pill: ['Bug'], desc: 'Review · draft fix #14790 by Autopilot', right: pill('App', 'b') },
      { dot: 'm', title: 'ANCR-9120 Due date shows a day early', pill: ['Bug'], desc: 'Close · handed over to Dana (frontend)', right: pill('Others') },
    ] : [
      { dot: 'o', title: 'ANCR-5737 Return an ad-hoc invoice', pill: ['Feature'], desc: 'Review 4 · Ship 1 · Next: you', right: pill('You', 'o') },
      { dot: 'bl', title: 'ANCR-8052 Bulk create: pricing from history', pill: ['Feature'], desc: 'Ship 1 · Done 46 · Next by itself: merge #14140', right: pill('App', 'b') },
      { dot: 'o', title: 'ANCR-9078 Invoices won\'t sync to QBO', pill: ['Bug'], desc: 'Decide · backend, confident · fix proposed', right: pill('You', 'o') },
      { dot: 'bl', title: 'Burn down the anchorlint baseline', pill: ['Task'], desc: 'Build · 2 slices building', right: pill('App', 'b') },
      { dot: 'm', title: 'Weekly digest of merged fixes', pill: ['Idea'], desc: 'Decide · 3 open questions · Idle: nobody is moving it', right: pill('Idle') },
    ], 'work-list'),
})
const swapPins = (html) => html.replace('>ANCR-5737 Ad-hoc invoice<', '>§A<').replace('>ANCR-9078 QBO sync<', '>ANCR-5737 Ad-hoc invoice<').replace('>§A<', '>ANCR-9078 QBO sync<')

const projectsBody = label('Projects') + group([
  { dot: 'bl', title: 'ANCR-5737 Ad-hoc invoice', desc: 'Machine dev-vm · Slack #proj-adhoc · fullstack developer Dana · tag Billing', right: btn('Edit', { ghost: 1 }) + btn('Archive'), h: 'pj-5737' },
  { dot: 'bl', title: 'ANCR-8052 Bulk create', desc: 'Machine dev-vm · Slack #proj-bulk · fullstack developer Omer · tag Billing', right: btn('Edit', { ghost: 1 }) + btn('Archive'), h: 'pj-8052' },
  { dot: 'm', title: 'ANCR-6668 Anchorlint', desc: 'Archived just now · gone from Work and Pinned, kept in Archived', right: pill('Archived') },
]) + card(muted('Each project sets the machine its runs use, the Slack channel for its threads, and the fullstack developer frontend bugs are handed to.'))
const reviewBody = label('Fold by tag') + group([
  { title: 'Fold proven mechanical steps', desc: 'Renames identical apart from names, moved code, generated code that regenerates the same', right: sw(true, 'fold-mech'), h: 'r-fold' },
  { title: 'Never fold', desc: 'ledger/, billing/, migrations, auth, external API routes', right: btn('Edit', { ghost: 1 }) },
  { title: 'Fold plumbing steps', desc: 'Off: you still read plumbing', right: sw(false) },
]) + label('Skip rules') + group([
  { title: 'Imports', desc: 'Never shown as a step', right: btn('Remove', { ghost: 1 }) },
  { title: 'Builder files', desc: '*_builder.go, *.builder.ts', right: btn('Remove', { ghost: 1 }) },
]) + label('Order') + group([
  { title: 'Types: approve last', desc: 'Type-only steps go to the end of the order', right: sw(true), h: 'r-types' },
]) + `<div class="hd"><span class="rt">${btn('Done', { p: 1 })}</span></div>`
const keyboardBody = label('Keyboard · every shortcut can be changed') + group([
  { title: 'Open anything', desc: 'Command palette', right: `<span class="ch">⌘K</span>` },
  { title: 'Next step / previous step', desc: 'PR page', right: `<span class="ch">j</span><span class="ch">k</span>` },
  { title: 'Add to review', desc: 'Any comment box', right: `<span class="ch">⌘↵</span>` },
  { title: 'New…', desc: 'In a browser ⌘N belongs to the browser', right: `<span class="ch on">⌘K then n</span>`, h: 'kb-new' },
  { title: 'Clear an Inbox row', desc: 'Hidden until something changes', right: `<span class="ch">e</span>` },
]) + `<div class="hd"><span class="mu sm">Click a key to record a new one.</span><span class="rt">${btn('Reset all', { ghost: 1 })}${btn('Done', { p: 1 })}</span></div>`
const deviceBody = label('This device only · not synced') + group([
  { title: 'Text size', desc: 'App text', right: chipRow(['Small', 'Medium', 'Large'], 1), h: 'd-text' },
  { title: 'Code size', desc: 'Diffs and transcripts', right: chipRow(['12', '13', '14'], 0) },
  { title: 'Comment width', desc: 'Threads in the diff', right: chipRow(['Narrow', 'Wide'], 1) },
]) + card(muted('Everything else is saved on the server. The first device to open Settings imported its local settings.')) + `<div class="hd"><span class="rt">${btn('Done', { p: 1 })}</span></div>`

FLOWS.push({
  id: 'navigate', order: 11, group: 'Control', title: 'Find anything, set things once', summary: '⌘K, Work filters, Pinned and Settings',
  scenes: [
    { who: 'you', say: 'From any page you press ⌘K. One box opens any PR, ticket or item and runs any command.', screen: kInbox(), point: 'cmdk', click: true },
    { who: 'you', say: 'You type 5737. The feature comes first, then its PRs and its commands. Enter opens the feature.', screen: kInbox(kPal), point: 'k-feat', click: true },
    { who: 'you', say: 'Pasting a GitHub PR link works too: Enter opens that PR on its own page.', screen: kInbox(linkPal), point: 'k-link', click: true },
    { who: 'you', say: 'Type "new" for New…, with the four kinds of work: feature, bug, task and idea.', note: 'In a browser New… is ⌘K then n, since ⌘N belongs to the browser.', screen: kInbox(newPal), point: 'k-new-f' },
    { who: 'you', say: 'Work is where you browse. A view switch (Items, Projects, Pull requests, Tickets for you) and filters replace six old pages: here, only bugs. Next: you, app or others is a filter too.', screen: workPage(2), point: 'wc-4', click: true },
    { who: 'you', say: 'Pinned keeps the items you visit most in the sidebar. Drag one to reorder; here the QBO bug moves to the top.', screen: swapPins(workPage(0)), point: 'pin-0', click: true },
    { who: 'you', say: 'Settings is one page with a section list. General holds the Autopilot default for new projects and Pause all.', screen: settings('General', generalBody()), point: 'g-def' },
    { who: 'see', say: 'Notifications come only from the Mac menu bar, only when something blocks you, and never in quiet hours. The rest waits in the log.', screen: settings('General', generalBody()), point: 'g-notif' },
    { who: 'see', say: 'Projects sets the machine, the Slack channel and the fullstack developer for each project. Archive takes one out of Work, with Undo.', screen: settings('Projects', projectsBody, { overlay: toast('Archived ANCR-6668 Anchorlint.', btn('Undo', { p: 1, h: 'arch-undo' })) }), point: 'arch-undo' },
    { who: 'see', say: 'Review sets how much you read: fold proven mechanical steps, paths that never fold, skip rules for imports and builder files, and Types: approve last.', screen: settings('Review', reviewBody), point: 'r-fold' },
    { who: 'see', say: 'Keyboard lets you change every shortcut. Text sizes live under This device, the one section that is not shared.', screen: settings('Keyboard', keyboardBody), point: 'kb-new' },
  ],
})

/* ---------- gallery ---------- */
window.PAGES.push(
  { name: 'Activity', desc: 'What runs now, what is queued, the merge queue, every timer, machines, the log of automatic writes and the weekly number.', screen: activity(0, nowBody()) },
  { name: 'Settings', desc: 'One page on the server with a section list: General, Projects, Review, Inbox, Integrations, Machines, Keyboard, This device.', screen: settings('General', generalBody()) },
  { name: 'Autopilot policy', desc: 'One switch per feature and a table: each action By itself, Ask me or Never. Merge only through the queue.', screen: policyPage() },
  { name: '⌘K', desc: 'Open any PR, ticket or item, paste a link, or run any command, including New….', screen: kInbox(kPal) },
)
}
