/* Flows 3: bugs and the factory. A Linear bug that fixes itself, a Slack alert to closed, a dev test on demo.
   Scene: { who: 'you'|'app'|'see', say, note?, screen, point?, click? } */
{
const S = window.SF
const { app, esc, hl, title, label, group, btn, pill, sw, chips, next, track, chat, stateBar, tabs, steps, code, sessionChip, sheet, opt, policy, stats, card, palette, muted, toast } = S
const X = window.SFX
const timeline = (items, h) => S.timeline(items, h).replace('class="grp tl"', 'class="grp tl" style="display:block"')
const redPill = (t) => `<span class="pl" style="background:rgba(255,69,58,.18);color:#ff453a">${esc(t)}</span>`

/* ---------- shared bits ---------- */
const menubar = (text, h) => `<div class="toast" style="top:auto;bottom:14px;left:auto;right:14px;transform:none;width:340px;display:block;font-size:12.5px;z-index:7"${hl(h)}><b>Software Factory</b> <span class="mu">· menu bar · now</span><div style="margin-top:2px">${esc(text)}</div></div>`
const split = (label, h) => `<span class="b p"${hl(h)}>${esc(label)}</span><span class="b" style="margin-left:-6px;padding-inline:8px">▾</span>`
const ACT_STATS = (run = '1') => stats([['Running', run], ['Queued', '1'], ['Autopilot runs · of 60', '23'], ['Cost today', '$14']])
const activity = (o) => app({
  nav: 'activity', count: o.count ?? 2,
  main: title('Activity', '', btn('Autopilot', { ghost: 1 }) + btn('Pause all')) + ACT_STATS(o.run) +
    (o.now ? label('Now') + group(o.now, 'now') : '') +
    (o.watch ? label('Watching') + group(o.watch, 'watching') : '') +
    (o.log ? label('Log') + group(o.log, 'log') : ''),
})
const inboxX = (o) => app({
  nav: 'inbox', count: o.count ?? 3,
  main: title('Inbox', o.sub ?? '3 blocked on you · 3 new', chips(['All', 'ANCR-5737', 'ANCR-8052'], 0)) + (o.strip ?? '') +
    label('Blocked on you · most blocking first') + group(o.blocked, 'blocked') +
    label('New for you') + group(o.newr, 'new'),
  overlay: o.overlay,
})
const qRow = () => X.inboxRows()[1]
const repliesRow = () => X.inboxRows()[2]
const readyRow = () => ({ dot: 'bl', title: 'Ready to review · #13839', desc: 'testbodyrepo 3/3 · checks green, pre-review passed · ~25 min', right: btn('Start review') })

/* ---------- flow: a bug fixes itself ---------- */
const bugHead = `<div class="hd"><div>${redPill('Bug')} <span class="mu">ANCR-9112 · under ANCR-5737 · dev-vm</span><h4 style="margin-top:5px">Late fee rounding</h4></div><span class="rt"><span class="mu">Autopilot</span>${sw(true, 'autosw')}${btn('⋯', { h: 'more' })}</span></div>`
const BUG_MSGS = {
  inv: [{ text: 'Reading ANCR-9112 and the late-fee code. Reproducing on demo, read-only.' }],
  res: [{ text: 'Reproduced on demo with INV-2231. The fee is rounded before tax, so $10.005 shows as $10.00.' }, { html: '<b>Backend · confident.</b> I can open a draft fix PR, test first.' }],
  fix: [{ text: 'Reproduced on demo with INV-2231. Backend · confident.' }, { me: true, text: 'Yes, open the fix' }, { text: 'Wrote a failing test, fixed the rounding, opened draft #14790.' }],
  ver: [{ text: 'Reproduced on demo with INV-2231. Backend · confident.' }, { text: 'Opened draft #14790, test first.' }, { text: '#14790 is on demo. Checking it there: 4 cases scoped to this bug.' }],
  done: [{ text: 'Reproduced on demo with INV-2231.' }, { text: 'Opened draft #14790, test first.' }, { html: '<b>Check on demo passed.</b> INV-2231 now shows $10.01, and 3 nearby cases still pass.' }],
}
const bugChat = (k, ctx = '18%') => chat(`Claude · ANCR-9112 bug session · context ${ctx}`, BUG_MSGS[k], 'Message Claude…', null, 'chat')
const bug = (o) => app({
  nav: 'work',
  main: bugHead + track(o.stage, o.counts ?? {}, 'track') + o.next + (o.extra ?? '') + label('Timeline') + timeline(o.tl, 'tl'),
  chat: bugChat(o.chat, o.ctx), overlay: o.overlay,
})
const T = {
  seen: { tone: 'g', text: 'Seen in Linear 10:30 · sub-ticket of ANCR-5737' },
  inv: { tone: 'bl', text: 'Investigating on demo · read-only · 3 min' },
  invd: { tone: 'g', text: 'Investigated · backend, confident · 6 min' },
  asked: { tone: 'o', text: 'Autopilot asks: open a draft fix PR? · in your Inbox' },
  yes: { tone: 'g', text: 'You said Yes 10:52 · fix job started in this session' },
  test: { tone: 'g', text: 'Failing test written · fails as reported' },
  fix: { tone: 'g', text: 'Fix: round after tax · all tests pass' },
  pr: { tone: 'g', html: 'Draft PR <b>#14790</b> opened · 1 file, 24 lines', action: btn('Open', { ghost: 1 }) },
  earlier: (n) => ({ tone: 'm', text: `▸ ${n} earlier events` }),
  merged: { tone: 'g', text: 'Merged by the queue 14:02 · rollout watch started' },
  demo: { tone: 'g', text: 'On demo 14:19 · build 7f3a2c' },
  check: { tone: 'bl', text: 'Check on demo · scoped dev test · running 2 min' },
  passed: { tone: 'g', text: 'Check on demo passed · 4 of 4 cases', action: btn('Watch the run', { ghost: 1 }) },
  moved: { tone: 'g', text: 'Moved ANCR-9112 to Ready for QA by Autopilot', action: btn('Undo', { ghost: 1 }) },
}
const result = card(`<b>Cause</b> ${pill('backend', 'b')} ${pill('confident', 'g')}<div class="mu" style="margin-top:5px">lateFee() rounds the fee before tax is added, so $10.005 shows as $10.00 instead of $10.01.</div><div class="sm mu" style="margin-top:6px">Example on demo: invoice INV-2231 · billing/latefee.go:58</div>`, 'result')
const askNext = (h) => next('you', 'Next: you, Autopilot asks: open a draft fix PR?', 'Open a draft fix PR is Ask me · also in your Inbox', btn('Not now') + btn('Yes', { p: 1, h }), 'next')
const askRow = { dot: 'o', title: 'Autopilot asks · ANCR-9112 · open a draft fix PR?', pill: ['ANCR-5737'], desc: 'Late fee rounding · backend, confident · cause found on demo · 4 min', right: btn('Not now') + btn('Yes', { p: 1, h: 'yes' }), h: 'r-ask' }
const askInbox = (overlay) => inboxX({ sub: '3 blocked on you · 2 new', blocked: [askRow, qRow(), repliesRow()], newr: [readyRow(), { dot: 'm', title: '1 more · Later: 1 snoozed', right: btn('Show', { ghost: 1 }) }], overlay })

const FIX_LINES = [[' ', 'func lateFee(inv Invoice) Money {'], ['-', '    fee := round2(inv.Total * inv.LateRate)'], ['-', '    return fee.Add(tax(fee))'], ['+', '    fee := inv.Total * inv.LateRate'], ['+', '    return round2(fee.Add(tax(fee)))'], [' ', '}']]
const fixPr = app({
  solo: true,
  main: `<div class="hd"><div><span class="mu">ANCR-9112 · bug fix under ANCR-5737</span><h4 style="margin-top:3px">Round late fees after tax <span class="mu">#14790</span></h4></div><span class="rt">${sessionChip('Claude · dev-vm · free · 27%', 'chip')}${btn('⋯')}</span></div>` +
    `<div class="hd">${tabs(['Changes', 'Claude', 'GitHub'], 0, 'tabs')}<span class="rt mu">You read 24 of 24 lines · checks passed</span></div>` +
    stateBar('o', 'In review', 'Step 2 of 2 · 0 requests · draft until the queue marks it ready', split('Approve and merge when ready', 'approve'), 'state') +
    `<div class="pr"><div>${steps([{ t: 'lateFee test (new)', v: 1, tag: 'plumbing' }, { t: 'lateFee', on: 1, tag: 'logic' }], 'steps')}</div>${code('billing/latefee.go', FIX_LINES, null, -1, 'Viewed ⏎', 'code')}</div>`,
})

const movePolicy = sheet(`<b class="t">Autopilot · ANCR-5737</b>${muted('Each action is By itself, Ask me or Never. Bugs under the feature follow it.')}<div class="grp" style="margin-top:6px">` +
  policy('Investigate new bugs', 'read-only', 'By itself') +
  policy('Watch rollouts, check fixes on demo', 'writes to test only', 'By itself') +
  policy('Open a draft fix PR when confident', '', 'Ask me') +
  policy('Move my fixed tickets to Ready for QA / Done', 'You promoted this on Dec 2 · Undo from the log', 'By itself', 'pol-move') +
  policy('Merge', 'only through the queue, after you approve', 'Never') +
  `</div><div class="hd" style="margin-top:8px"><span class="rt">${btn('OK', { p: 1 })}</span></div>`, 'policy')

const bugDone = bug({ stage: 6, next: next('app', 'Next by itself: nothing · ANCR-9112 is with QA', 'Check on demo passed · moved to Ready for QA by Autopilot', btn('Open in Linear', { p: 1 }), 'next'), tl: [T.moved, T.passed, T.demo, T.merged, T.earlier(7)], chat: 'done', ctx: '34%' })

FLOWS.push({
  id: 'bug', order: 6, group: 'Bugs and the factory', title: 'A bug fixes itself', summary: 'Linear bug to Ready for QA, one session',
  scenes: [
    { who: 'app', say: 'The app reads Linear every 30 minutes. A new bug, ANCR-9112, shows up as a sub-ticket of the feature ANCR-5737.', note: 'It becomes a Bug item under that feature, with its own page and one Claude session.', screen: activity({ run: '1', now: [{ dot: 'bl', title: 'Investigate · ANCR-9112 Late fee rounding', desc: 'dev-vm · demo · read-only · started 10:30', right: btn('Open', { p: 1 }) }], watch: [{ dot: 'g', title: 'Linear poll · bugs under your features', desc: 'last read 10:30 · 1 new: ANCR-9112 · next 11:00', h: 'linear' }, { dot: 'g', title: 'Merge queue', desc: 'last tick 20 s ago · next in 40 s' }], log: [{ dot: 'm', title: 'Started investigating ANCR-9112', desc: 'Autopilot · Investigate new bugs is By itself · 10:30' }] }), point: 'linear' },
    { who: 'app', say: 'Autopilot starts the investigation by itself. It only reads: it reproduces the bug on demo with no edits and no writes.', note: 'Read-only runs get real tool limits, not just instructions, so they are safe to run without you.', screen: bug({ stage: 0, next: next('app', 'Next by itself: investigating on demo · read-only', 'Investigate new bugs is By itself · 3 min so far', btn('Watch', { p: 1 }), 'next'), tl: [T.inv, T.seen], chat: 'inv', ctx: '9%' }), point: 'next' },
    { who: 'see', say: 'The result: backend, confident, with the cause and an example on demo. Because Claude is confident, the bug skips Decide.', screen: bug({ stage: 2, next: askNext('yes0'), extra: result, tl: [T.invd, T.seen], chat: 'res', ctx: '16%' }), point: 'result' },
    { who: 'app', say: 'Opening a fix PR is a write, so its policy is Ask me. The proposal lands in your Inbox, and the Mac menu bar tells you.', note: 'Notifications come only through the menu bar app, never a Slack DM to yourself.', screen: askInbox(menubar('Autopilot asks: open a draft fix PR for ANCR-9112?', 'menubar')), point: 'r-ask' },
    { who: 'you', say: 'You press Yes. One click starts the fix.', screen: askInbox(), point: 'yes', click: true },
    { who: 'app', say: 'The fix job runs in the same Claude session that investigated: a failing test first, then the fix, then a draft PR.', note: 'The bug\'s timeline shows each step as it happens.', screen: bug({ stage: 3, next: next('you', 'Next: you, review draft #14790', '1 file · 24 lines · checks passed', btn('Start review', { p: 1 }), 'next'), tl: [T.pr, T.fix, T.test, T.yes, T.invd], chat: 'fix', ctx: '22%' }), point: 'tl' },
    { who: 'you', say: 'The PR is short, so you read it in a minute. The state bar holds one action: Approve and merge when ready.', note: 'Nothing ever merges without your approve. The merge queue does the merge.', screen: fixPr, point: 'approve', click: true },
    { who: 'app', say: 'The queue merges #14790. The rollout watch starts from that merge itself, not from the next 30-minute Linear read.', screen: activity({ run: '0', watch: [{ dot: 'bl', title: 'Rollout · #14790 to demo', desc: 'started from the merge 14:02 · next check 14:10', h: 'rollout', right: btn('Open', { p: 1 }) }, { dot: 'g', title: 'Linear poll', desc: 'last read 14:00 · next 14:30' }], log: [{ dot: 'g', title: 'Merged #14790 · Round late fees after tax', desc: 'merge queue · you approved 13:58 · 14:02' }, { dot: 'm', title: 'Opened draft PR #14790', desc: 'fix job · you said Yes · 10:52' }] }), point: 'rollout' },
    { who: 'app', say: 'The fix is on demo. Check on demo starts by itself: a dev test scoped to this bug. It writes only test data on demo.', screen: bug({ stage: 5, next: next('app', 'Next by itself: Check on demo · 4 cases', 'Watch rollouts, check fixes on demo is By itself', btn('Watch', { p: 1 }), 'next'), tl: [T.check, T.demo, T.merged, T.pr, T.earlier(5)], chat: 'ver', ctx: '29%' }), point: 'tl' },
    { who: 'see', say: 'Check on demo passed. The chat column is the one session that investigated, fixed and checked this bug, so you can ask it anything.', screen: bug({ stage: 5, next: next('app', 'Next by itself: move ANCR-9112 to Ready for QA', 'Check on demo passed · 4 of 4', btn('Watch the run', { p: 1 }), 'next'), tl: [T.passed, T.demo, T.merged, T.earlier(6)], chat: 'done', ctx: '34%' }), point: 'chat' },
    { who: 'see', say: 'Moving your fixed tickets was Ask me, like the fix PR. You promoted it to By itself last week, so this time Autopilot moves it.', note: 'With Ask me it would wait in your Inbox, like the fix PR did.', screen: bug({ stage: 5, next: next('app', 'Next by itself: move ANCR-9112 to Ready for QA', 'Check on demo passed · 4 of 4', btn('Watch the run'), 'next'), tl: [T.passed, T.demo, T.merged, T.earlier(6)], chat: 'done', ctx: '34%', overlay: movePolicy }), point: 'pol-move' },
    { who: 'see', say: 'Next time you open the Inbox, "While you were away" says what Autopilot did: fix merged, checked on demo, ticket moved.', screen: inboxX({ count: 2, sub: '2 blocked on you · 1 new', strip: S.strip('While you were away', 'ANCR-9112: Check on demo passed, Autopilot moved it to Ready for QA.', btn('See all 3', { ghost: 1 }), 'away'), blocked: [qRow(), { ...repliesRow(), right: btn('Read', { p: 1 }) }], newr: [readyRow()] }), point: 'away' },
    { who: 'see', say: 'Every automatic write is in the Activity log with where it wrote. A Linear move can be undone from here.', screen: activity({ run: '1', now: [{ dot: 'bl', title: 'Review run · #14737', desc: 'dev-vm · 6 min · writes code', right: btn('Watch', { p: 1 }) }], log: [{ dot: 'g', title: 'Moved ANCR-9112 to Ready for QA', desc: 'Autopilot · By itself · Check on demo passed · 14:31', right: btn('Undo', { h: 'undo' }), h: 'r-moved' }, { dot: 'g', title: 'Check on demo · ANCR-9112 passed', desc: 'read-only · 4 of 4 cases · 6 min', right: btn('Watch the run', { ghost: 1 }) }, { dot: 'g', title: 'Merged #14790', desc: 'merge queue · you approved · 14:02' }, { dot: 'm', title: 'Opened draft PR #14790', desc: 'fix job · you said Yes · 10:52' }] }), point: 'undo' },
  ],
})

/* ---------- flow: a Slack alert to closed ---------- */
const alertHead = (sub = 'From Slack #production · no ticket yet · anchor-mac') => `<div class="hd"><div>${redPill('Bug')} <span class="mu">${esc(sub)}</span><h4 style="margin-top:5px">Payout settings crash on save</h4></div><span class="rt"><span class="mu">Autopilot</span>${sw(true)}${btn('⋯', { h: 'more' })}</span></div>`
const ALERT_MSGS = {
  inv: [{ text: 'Reading the alert and Sentry. Reproducing on demo, read-only.' }],
  res: [{ text: 'The bank form sends the routing number as a number, so a leading 0 is dropped. The save gets a 400 and the page throws.' }, { html: '<b>Frontend · confident.</b> Dana owns this screen. Hand it over?' }],
  hand: [{ text: 'Frontend · confident.' }, { me: true, text: 'Hand it to Dana' }, { text: 'Created ANCR-9141, assigned Dana and sent her the DM.' }],
  close: [{ text: 'Created ANCR-9141, assigned Dana and sent her the DM.' }, { text: 'Dana\'s #14802 merged and is on demo. I drafted the reply for the alert thread.' }],
}
const alertPage = (o) => app({
  nav: 'work',
  main: alertHead(o.sub) + track(o.stage, {}, 'track') + o.next + (o.extra ?? '') + label('Timeline') + timeline(o.tl, 'tl'),
  chat: chat(`Claude · alert session · anchor-mac · context ${o.ctx ?? '12%'}`, ALERT_MSGS[o.chat], 'Message Claude…', null, 'chat'),
  overlay: o.overlay,
})
const slackMsg = card(`<span class="mu sm">#production · sentry-bot · 08:47</span><div style="margin-top:2px">PayoutSettings: TypeError on save · 14 users in 30 min</div><div style="margin-top:6px"><span class="ch">👀 1</span> <span class="mu sm">added by the app</span></div>`, 'slack')
const alertResult = card(`<b>Cause</b> ${pill('frontend', 'b')} ${pill('confident', 'g')}<div class="mu" style="margin-top:5px">The bank form sends the routing number as a number, so a leading 0 is dropped and the save fails.</div><div class="sm mu" style="margin-top:6px">Example on demo: routing 021000021 · BankForm.tsx:112</div>`, 'result')
const AT = {
  read: { tone: 'g', text: 'Read from #production 09:00 · alert at 08:47' },
  inv: { tone: 'bl', text: 'Investigating on anchor-mac · read-only · 2 min' },
  eyes: { tone: 'g', text: 'Added 👀 to the alert in Slack' },
  invd: { tone: 'g', text: 'Investigated · frontend, confident · 7 min' },
  ticket: { tone: 'g', text: 'Created ANCR-9141 and assigned Dana · you confirmed', action: btn('Undo', { ghost: 1 }) },
  dm: { tone: 'g', text: 'DM sent to Dana in Slack', action: btn('Open', { ghost: 1 }) },
  merged: { tone: 'g', text: 'Dana\'s #14802 merged 16:40 · on demo 16:58' },
  earlier: (n) => ({ tone: 'm', text: `▸ ${n} earlier events` }),
}
const closeRows = (res) => [
  ['Reply in the alert thread', res ? pill('Posted ✓', 'g') : `<span class="mu sm">Draft ready</span>${btn('Edit', { ghost: 1 })}`, 'row-reply'],
  ['Move ANCR-9141 to Done', res ? redPill('Failed · Linear timed out') + btn('Retry', { ghost: 1 }) : '', 'row-move'],
  ['Flag opened in production', res ? pill('Ticked ✓', 'g') : '', 'row-flag'],
  ['Cancel 1 open sub-ticket', res ? pill('Canceled ✓', 'g') : `<span class="mu sm">ANCR-9143 copy tweak</span>`, 'row-cancel'],
  ['Archive the item', res ? `<span class="mu sm">after the rest</span>` : '', 'row-archive'],
].map(([t, r, h]) => opt(true, t, r, h)).join('')
const closeSheet = (res) => sheet(`<b class="t">Close ANCR-9141</b>${muted('Payout settings crash on save')}` +
  `<div style="margin:6px 0 2px">${chips(['Fixed', 'Not a bug', 'Won\'t do'], 0, 'outcome')}</div>` +
  closeRows(res) +
  `<div class="mu sm" style="margin-top:4px">${res ? '3 of 5 done · archive waits for the rest · a retry runs only what failed' : 'Ticket state checked just now: In Review'}</div>` +
  `<div class="hd" style="margin-top:8px"><span class="rt">${btn('Not yet')}${res ? btn('Retry 1 failed', { p: 1, h: 'retry1' }) : btn('Close it', { p: 1, h: 'closeit' })}</span></div>`, 'closesheet')
const handSheet = sheet(`<b class="t">Hand over to Dana</b>${muted('Slack DMs and new tickets are Ask me, so nothing is sent until you confirm.')}` +
  opt(true, 'Create a Linear ticket and assign Dana', '<span class="mu sm">ANCR-9141</span>') +
  opt(true, 'DM Dana in Slack', '') +
  `<div class="fld"><span class="mu">Message to Dana</span><div style="font-size:13px">Hi Dana, the payout settings page crashes on save when the routing number starts with 0 (BankForm.tsx:112). ANCR-9141 has the cause and an example on demo.</div></div>` +
  `<div class="hd" style="margin-top:8px"><span class="rt">${btn('Cancel')}${btn('Send and assign', { p: 1, h: 'sendassign' })}</span></div>`, 'handsheet')
const waitingDana = alertPage({ sub: 'ANCR-9141 · from Slack #production · anchor-mac', stage: 6, next: next('m', 'Next: Dana, fixing ANCR-9141', 'Handed over 09:20 · the app watches her ticket and PR', btn('Close…'), 'next'), tl: [AT.ticket, AT.dm, AT.invd, AT.eyes, AT.read], chat: 'hand', ctx: '15%' })
const closeBase = (overlay) => alertPage({ sub: 'ANCR-9141 · from Slack #production · anchor-mac', stage: 6, next: next('you', 'Next: you, close it', 'Dana\'s fix #14802 merged and is on demo', overlay ? btn('Close…', { h: 'close' }) : btn('Close…', { p: 1, h: 'close' }), 'next'), tl: [AT.merged, AT.ticket, AT.dm, AT.earlier(3)], chat: 'close', ctx: '17%', overlay })

FLOWS.push({
  id: 'alert', order: 7, group: 'Bugs and the factory', title: 'A Slack alert to closed', summary: 'Alert, investigate, hand over, close',
  scenes: [
    { who: 'app', say: 'Every hour the app reads #production. A new alert becomes a Bug item, even before any ticket exists.', screen: activity({ run: '1', now: [{ dot: 'bl', title: 'Investigate · Payout settings page crashes on save', desc: 'anchor-mac · read-only · started 09:00', right: btn('Open', { p: 1 }) }], watch: [{ dot: 'g', title: 'Alert read · #production, #rnd-escalations', desc: 'hourly · last read 09:00 · 1 new alert · next 10:00', h: 'alertread' }, { dot: 'g', title: 'Linear poll', desc: 'last read 09:00 · next 09:30' }] }), point: 'alertread' },
    { who: 'you', say: 'It shows in your Inbox under "New for you", already being investigated. You open it.', screen: inboxX({ count: 2, sub: '2 blocked on you · 2 new', blocked: [qRow(), repliesRow()], newr: [{ dot: 'bl', title: 'New bug from Slack · Payout settings page crashes on save', desc: '#production 08:47 · no ticket yet · investigating on anchor-mac', right: btn('Open', { p: 1, h: 'openalert' }), h: 'r-alert' }, readyRow()] }), point: 'openalert', click: true },
    { who: 'app', say: 'Investigation runs read-only on the investigations machine, anchor-mac. It adds 👀 to the alert so the channel sees someone is on it: the one outward write an investigation may make.', screen: alertPage({ stage: 0, next: next('app', 'Next by itself: investigating on anchor-mac · read-only', 'Investigate new bugs is By itself · 2 min so far', btn('Watch', { p: 1 }), 'next'), extra: slackMsg, tl: [AT.inv, AT.eyes, AT.read], chat: 'inv', ctx: '8%' }), point: 'slack' },
    { who: 'see', say: 'Claude found the cause: frontend, confident. You decide what happens: Fix it here, Hand over to a teammate, or Not a bug.', screen: alertPage({ stage: 1, next: next('you', 'Next: you, decide', 'Frontend · Dana owns the payout settings screen', btn('Fix', { h: 'fix' }) + btn('Hand over', { p: 1, h: 'handover' }) + btn('Not a bug', { h: 'notbug' }), 'next'), extra: alertResult, tl: [AT.invd, AT.eyes, AT.read], chat: 'res', ctx: '12%' }), point: 'next' },
    { who: 'you', say: 'Dana owns this screen, so you press Hand over.', screen: alertPage({ stage: 1, next: next('you', 'Next: you, decide', 'Frontend · Dana owns the payout settings screen', btn('Fix', { h: 'fix' }) + btn('Hand over', { p: 1, h: 'handover' }) + btn('Not a bug', { h: 'notbug' }), 'next'), extra: alertResult, tl: [AT.invd, AT.eyes, AT.read], chat: 'res', ctx: '12%' }), point: 'handover', click: true },
    { who: 'you', say: 'The app proposes the hand-over: a ticket assigned to Dana and a Slack DM. DMs are Ask me, so you confirm it.', note: 'You can edit the message first. Promote it to By itself in Autopilot if you trust it.', screen: alertPage({ stage: 1, next: next('you', 'Next: you, decide', 'Frontend · Dana owns the payout settings screen', btn('Hand over', { h: 'handover' }), 'next'), extra: alertResult, tl: [AT.invd, AT.eyes, AT.read], chat: 'res', ctx: '12%', overlay: handSheet }), point: 'sendassign', click: true },
    { who: 'app', say: 'The bug now has its ticket, ANCR-9141. A hand-over goes straight to Close: the next move is Dana\'s, and the app watches her ticket and PR.', screen: waitingDana, point: 'next' },
    { who: 'you', say: 'Dana\'s fix merges and reaches demo. The app sees it and the Next line asks you to close. You press Close…', screen: closeBase(), point: 'close', click: true },
    { who: 'you', say: 'The Close sheet: pick the outcome, then each write is one row. The reply to the alert thread is already drafted. You press Close it.', note: 'It rechecks the ticket state before writing anything.', screen: closeBase(closeSheet(false)), point: 'closeit', click: true },
    { who: 'you', say: 'Each write shows its own result. The reply was posted, but the move to Done failed. You retry only what failed.', note: 'Every click carries a key, so a double click never writes twice.', screen: closeBase(closeSheet(true)), point: 'retry1', click: true },
    { who: 'app', say: 'The retry worked. The item is closed and archived, and every write is on its timeline, with Undo for the ticket move.', screen: alertPage({ sub: 'ANCR-9141 · closed as Fixed · archived', stage: 7, next: next('m', 'Closed · Fixed by Dana', '5 of 5 writes done · in the Activity log too', btn('Back to Inbox', { p: 1 }), 'next'), tl: [{ tone: 'g', text: 'Closed as Fixed · archived' }, { tone: 'g', text: 'Moved ANCR-9141 to Done · on retry', action: btn('Undo', { ghost: 1 }) }, { tone: 'g', text: 'Replied in the alert thread', action: btn('Open', { ghost: 1 }) }, { tone: 'g', text: 'Canceled ANCR-9143 · ticked flag opened' }, AT.merged], chat: 'close', ctx: '17%' }), point: 'tl' },
  ],
})

/* ---------- flow: dev test a feature on demo ---------- */
const featHead = `<div class="hd"><div>${pill('Feature')} <span class="mu">ANCR-5737 · dev-vm</span><h4 style="margin-top:5px">Return an ad-hoc invoice</h4></div><span class="rt"><span class="mu">Autopilot</span>${sw(true)}${btn('⋯', { h: 'more' })}</span></div>`
const LEAD = {
  start: [{ text: 'All 7 PRs are merged and on demo.' }, { text: 'Ready for a dev test of the whole feature.' }],
  run: [{ text: 'Wrote a test plan: 12 cases from the ticket and the 7 PRs.' }, { text: 'Running them with Playwright on demo.' }],
  rep: [{ text: '9 of 12 passed in 2 CI runs.' }, { html: '<b>3 bugs</b>, 2 confident. <b>2 questions</b> only Product can answer.' }],
  wait: [{ text: 'Created ANCR-9150, 9151 and 9152.' }, { text: 'Posted 2 questions in #product-ancr. I will read the thread every 30 min.' }],
  ans: [{ text: 'Posted 2 questions in #product-ancr.' }, { html: '<b>Noa replied.</b> Both answers are below. Shall I add them to the plan?' }],
}
const feat = (o) => app({
  nav: 'work', pinnedOn: 0,
  main: featHead + track(5, { Review: 0, Ship: 0, Verify: o.verify ?? 7 }, 'track') + (o.next ?? '') + o.body,
  chat: chat(`Claude · lead of ANCR-5737 · context ${o.ctx ?? '44%'}`, LEAD[o.chat], 'Message the lead…', null, 'chat'),
  overlay: o.overlay,
})
const FT = {
  spec: { tone: 'm', text: 'Spec check 10:00 · no differences' },
  merged: { tone: 'g', text: 'S7 #14741 merged · all 7 PRs on demo' },
  run: { tone: 'bl', text: 'Dev test · CI run 2 of up to 3 · 18 min', action: btn('Watch the run', { ghost: 1 }) },
  report: { tone: 'g', text: 'Dev test report · 9 of 12 passed', action: btn('Open', { ghost: 1 }) },
  tickets: { tone: 'g', text: 'Created ANCR-9150, 9151, 9152 · you said Yes' },
  wait: { tone: 'o', text: 'Waiting on Product · thread in #product-ancr', action: btn('Open', { ghost: 1 }) },
  replied: { tone: 'g', text: 'Product replied · wait ended', action: btn('Open', { ghost: 1 }) },
}
const startNext = (p) => next('you', 'Next: you, check the whole feature on demo', 'All 7 PRs merged · on demo since 09:40', btn('Run…', { p }), 'next')
const menu = (sub) => `<div class="grp" style="position:absolute;top:92px;right:302px;width:240px;z-index:6;box-shadow:0 14px 40px rgba(0,0,0,.6);border:1px solid #48484a"${hl('menu')}>` +
  [['Run…  ▸', 'm-run', 1], ['Wait for an answer…'], ['Hold'], ['Start a fresh lead'], ['Close…'], ['Archive']].map(([t, h, sel]) => `<div class="it${sel && sub ? ' sel' : ''}" style="grid-template-columns:minmax(0,1fr);padding:7px 14px"${hl(h)}><span>${esc(t)}</span></div>`).join('') + '</div>' +
  (sub ? `<div class="grp" style="position:absolute;top:92px;right:550px;width:250px;z-index:6;box-shadow:0 14px 40px rgba(0,0,0,.6);border:1px solid #48484a"${hl('submenu')}>` +
    [['Dev test the feature', 'plan, Playwright on demo, report', 'm-dt', 1], ['Compare spec now', 'spec vs design vs Slack'], ['What is still open', ''], ['Check production', 'read-only']].map(([t, d, h, sel]) => `<div class="it${sel ? ' sel' : ''}" style="grid-template-columns:minmax(0,1fr);padding:7px 14px"${hl(h)}><div><b>${esc(t)}</b>${d ? `<div class="d">${esc(d)}</div>` : ''}</div></div>`).join('') + '</div>' : '')
const startTl = label('Timeline') + timeline([FT.merged, FT.spec, { tone: 'g', text: 'Check on demo passed · ANCR-5790 moved to Ready for QA', action: btn('Undo', { ghost: 1 }) }], 'tl')

const BUGS = [
  { dot: 'r', title: 'Return keeps the late fee on the credit note', pill: ['backend · confident', 'b'], desc: 'Case 7 · credit note shows a $10.01 fee', right: btn('Not a bug', { ghost: 1, h: 'notbug' }) },
  { dot: 'o', title: 'Return button shows on draft invoices', pill: ['frontend · confident', 'o'], desc: 'Case 3 · seen in both runs', right: btn('Not a bug', { ghost: 1 }) },
  { dot: 'm', title: 'Return email arrives twice', pill: ['backend · not sure'], desc: 'Case 11 · seen once in 2 runs', right: btn('Not a bug', { ghost: 1 }) },
]
const QUESTIONS = [
  { dot: 'o', title: 'Can a partly paid invoice be returned?', desc: 'Case 5 · the ticket does not say' },
  { dot: 'o', title: 'Should the client get the return email too?', desc: 'Case 9 · only the seller gets it today' },
]
const reportTop = (o = {}) => `<div class="hd">${label('Dev test report · 10:40 · 2 of up to 3 CI runs')}<span class="rt">${btn('Watch the run', { h: 'watchrun' })}${btn('Test cases (12)', { ghost: 1 })}</span></div>` +
  stats([['Score', '9 / 12', 'score'], ['CI runs', '2 of 3'], ['Bugs found', o.bugs ?? '3'], ['Questions', '2']])
const reportBugs = (p = 1) => reportTop() + `<div class="hd">${label('Bugs found')}<span class="rt">${muted('New tickets are Ask me, batched')}${btn('Create 3 tickets', { p, h: 'create' })}</span></div>` + group(BUGS, 'bugs') +
  `<div class="hd">${label('Questions for product · 2')}<span class="rt">${btn('Post questions to Slack')}</span></div>`
const reportQs = (p = 1) => reportTop({ bugs: '3 · ticketed' }) + group([{ dot: 'g', title: '3 bugs · tickets created', desc: 'ANCR-9150 backend · ANCR-9151 frontend · ANCR-9152 not sure', right: btn('Show', { ghost: 1 }) }], 'ticketed') +
  `<div class="hd">${label('Questions for product · 2')}<span class="rt">${btn('Post questions to Slack', { p, h: 'post' })}</span></div>` + group(QUESTIONS, 'questions')
const postSheet = sheet(`<b class="t">Post questions to Slack</b>${muted('A new thread in #product-ancr. Slack posts are Ask me, so this waits for you.')}` +
  `<div class="crd" style="background:#1c1c1e;font-size:12.5px">ANCR-5737 Return an ad-hoc invoice. The dev test found 2 open questions:<div style="margin-top:4px">1. Can a partly paid invoice be returned?</div><div>2. Should the client get the return email too?</div></div>` +
  opt(true, 'Wait for the answer', '<span class="mu sm">read every 30 min</span>') +
  `<div class="hd" style="margin-top:8px"><span class="rt">${btn('Cancel')}${btn('Post', { p: 1, h: 'postit' })}</span></div>`, 'postsheet')
const ANSWERS = card(`<b>Product replied</b> <span class="mu sm">· Noa in #product-ancr · 15:12</span>` +
  `<div style="margin-top:8px"><span class="mu">Can a partly paid invoice be returned?</span><div>No. Refund the paid part first, then return the rest.</div></div>` +
  `<div style="margin-top:8px"><span class="mu">Should the client get the return email too?</span><div>Yes, same template, without the internal note.</div></div>` +
  `<div class="hd" style="margin-top:10px"><span class="rt">${btn('Ask a follow-up')}${btn('Add to the plan', { p: 1, h: 'addplan' })}</span></div>`, 'answers')

FLOWS.push({
  id: 'devtest', order: 8, group: 'Bugs and the factory', title: 'Dev test a feature on demo', summary: 'Plan, Playwright, report, tickets, questions',
  scenes: [
    { who: 'you', say: 'All PRs of the feature are on demo. Item ⋯ holds Run…, the jobs you start by hand. You open it.', note: 'The Next line offers the same Run… button.', screen: feat({ next: startNext(1), body: startTl, chat: 'start', overlay: menu(false) }), point: 'm-run', click: true },
    { who: 'you', say: 'You pick Dev test the feature.', note: 'Same list in ⌘K: type "dev test".', screen: feat({ next: startNext(1), body: startTl, chat: 'start', overlay: menu(true) }), point: 'm-dt', click: true },
    { who: 'app', say: 'The app writes a test plan from the ticket and its PRs, then runs it with Playwright on demo, up to 3 CI runs. Activity shows it working.', screen: activity({ run: '1', now: [{ dot: 'bl', title: 'Dev test · ANCR-5737 on demo', desc: 'test plan: 12 cases · Playwright CI run 2 of up to 3 · 18 min', right: btn('Watch', { p: 1 }), h: 'dtrun' }], log: [{ dot: 'g', title: 'CI run 1 done · 2 cases flaky, run again', desc: 'dev test · ANCR-5737 · 10:31' }, { dot: 'g', title: 'Test plan written · 12 cases', desc: 'dev test · ANCR-5737 · 10:14' }] }), point: 'dtrun' },
    { who: 'see', say: 'The Dev test report lands in the item, in Verify: a score, and Watch the run for the video of every case.', screen: feat({ verify: 7, body: reportBugs(1), chat: 'rep', ctx: '47%' }), point: 'score' },
    { who: 'see', say: 'Each bug says backend or frontend, and confident or not sure. A wrong one is one click: Not a bug.', screen: feat({ verify: 7, body: reportBugs(1), chat: 'rep', ctx: '47%' }), point: 'bugs' },
    { who: 'you', say: 'New Linear tickets are Ask me, so Autopilot batches them into one proposal. You press Create 3 tickets.', note: 'Then confident backend bugs go on to the fix flow, like any Linear bug.', screen: feat({ verify: 7, body: reportBugs(1), chat: 'rep', ctx: '47%' }), point: 'create', click: true },
    { who: 'you', say: 'Two questions only Product can answer. Post questions to Slack shows the thread first, and posts only when you confirm.', screen: feat({ verify: 7, body: reportQs(0), chat: 'rep', ctx: '48%', overlay: postSheet }), point: 'postit', click: true },
    { who: 'app', say: 'The posted thread becomes a Wait on the timeline. The app reads the thread every 30 minutes, so you do not have to.', screen: feat({ verify: 7, next: next('m', 'Next: Product, answer 2 questions', 'Wait started 10:52 · thread read every 30 min', btn('Open the thread', { p: 1 }), 'next'), body: label('Timeline') + timeline([FT.wait, FT.tickets, FT.report, FT.merged, FT.spec], 'tl'), chat: 'wait', ctx: '49%' }), point: 'tl' },
    { who: 'you', say: 'Later, a reply arrives. "Product replied" lands in Blocked on you, since the feature waits on it. You open it.', screen: inboxX({ count: 3, sub: '3 blocked on you · 1 new', blocked: [{ dot: 'o', title: 'Product replied · ANCR-5737', pill: ['ANCR-5737'], desc: 'Noa answered 2 questions in #product-ancr · 5 min', right: btn('Open', { p: 1, h: 'openreply' }), h: 'r-replied' }, qRow(), repliesRow()], newr: [readyRow()] }), point: 'openreply', click: true },
    { who: 'see', say: 'The answers show in the item, next to the lead\'s chat. One click adds them to the plan.', screen: feat({ verify: 7, body: ANSWERS + label('Timeline') + timeline([FT.replied, FT.wait, FT.tickets], 'tl'), chat: 'ans', ctx: '50%' }), point: 'answers' },
  ],
})

/* ---------- gallery pages ---------- */
window.PAGES = window.PAGES || []
window.PAGES.push(
  { name: 'Bug item', desc: 'A bug\'s page: stage track, the Next line, a timeline of investigate, fix and Check on demo, and the one Claude session that did it all.', screen: bugDone },
  { name: 'Close sheet', desc: 'Pick the outcome, one row per write, the ticket rechecked first. Each write shows its result; retry only what failed.', screen: closeBase(closeSheet(true)) },
  { name: 'Dev test report', desc: 'Score, Watch the run, bugs with confident or not sure and backend or frontend, Create N tickets, and questions for product.', screen: feat({ verify: 7, body: reportBugs(1), chat: 'rep', ctx: '47%' }) },
)
}
