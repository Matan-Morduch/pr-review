/* Flows 5: projects, the stacked PR tree, tracking a ticket already started, open PRs. */
{
const S = window.SF
const { app, esc, hl, title, label, group, btn, pill, next, track, timeline, sheet, field, chips, row } = S

const seg = (list, on, h) => `<span class="seg"${hl(h)}>${list.map((t, i) => `<span class="${i === on ? 'on' : ''}">${esc(t)}</span>`).join('')}</span>`
const bar = (parts) => `<span class="bar6">${parts.map(([n, c]) => `<span style="flex:${n};background:${c}"></span>`).join('')}</span>`
const C = { g: '#30d158', bl: '#0a84ff', o: '#ff9f0a', r: '#ff453a', m: '#636366' }
const sq = (c) => `<span class="sq" style="background:${C[c]}"></span>`

/* ---------- the tree ---------- */
/* rails: array per depth level: 'l' = branch to this row, 'v' = line passing, 'e' = empty */
const rails = (r) => (r.rails ?? []).map((k) => `<i class="${k}"></i>`).join('') + (r.rails?.length ? '<i class="h"></i>' : '')
const treeRow = (r) => `<div class="it tri${r.sel ? ' sel' : ''}"${hl(r.h)}><span class="ind">${rails(r)}${r.sq ? sq(r.sq) : S.dot(r.dot)}</span><div><b>${esc(r.title)}</b>${r.desc ? ` <span class="d">${esc(r.desc)}</span>` : ''}</div><span class="rc">${r.right ?? ''}</span></div>`
const tree = (rows, h) => `<div class="grp"${hl(h)}>${rows.map(treeRow).join('')}</div>`

const PRS = {
  s1: { dot: 'g', title: 'S1 Story 1 test and the return', desc: '#14734 · merged', right: S.pill('Merged', 'g') },
  s2: { dot: 'bl', title: 'S2 Event readers', desc: '#14736 · +210', right: S.pill('Merging', 'b') },
  s3: { dot: 'o', title: 'S3 Ad-hoc return flow', desc: '#14737 · +412', right: btn('Read replies', { h: 'act' }), h: 's3' },
  s4: { dot: 'r', title: 'S4 Return email', desc: '#14738 · +96 · behind its parent', right: btn('Start review') , h: 's4' },
  s5: { dot: 'm', title: 'S5 Activity-log entry', desc: '#14739 · +58 · waits on S4', right: btn('Start review', { ghost: 1 }), h: 's5' },
  s6: { dot: 'bl', title: 'S6 Return button', desc: '#14740 · +130 · ready to review', right: btn('Start review'), h: 's6' },
  s7: { dot: 'm', title: 'S7 Docs for returns', desc: '#14741 · draft · nothing to read yet', right: '', h: 's7' },
}
const TREE = [
  { ...PRS.s1, rails: [] },
  { ...PRS.s2, rails: ['l'] },
  { ...PRS.s3, rails: ['v', 'l'] },
  { ...PRS.s4, rails: ['v', 'e', 'l'] },
  { ...PRS.s5, rails: ['v', 'e', 'e', 'l'] },
  { ...PRS.s6, rails: ['v', 'e', 'l'] },
  { ...PRS.s7, rails: ['l'] },
]
const TREE_TICKETS = [
  { sq: 'bl', title: 'ANCR-5738 Return on the backend', desc: 'In Progress · 4 PRs', right: S.pill('Linear') },
  { ...PRS.s1, rails: ['l'] }, { ...PRS.s2, rails: ['l'] }, { ...PRS.s3, rails: ['l'] }, { ...PRS.s4, rails: ['l'] },
  { sq: 'bl', title: 'ANCR-5739 Return in the app', desc: 'In Progress · 1 PR', right: S.pill('Linear') },
  { ...PRS.s6, rails: ['l'] },
  { sq: 'm', title: 'ANCR-5737 on the parent ticket itself', desc: '2 PRs: S5, S7', right: btn('Show', { ghost: 1 }) },
]
const FILTER_TREE = [
  { ...PRS.s3, rails: [] },
  { ...PRS.s6, rails: ['l'] },
]

/* ---------- sidebar with a project open ---------- */
const sub = (d, dot, text, on) => `<a class="sub${on ? ' on' : ''}" style="padding-left:${22 + d * 11}px">${S.dot(dot)}${esc(text)}</a>`
const sideTree = (o = {}) =>
  `<a class="${o.on ? 'on' : ''}"${hl('pin-0')}>${o.open ? '▾' : '▸'} ANCR-5737 Ad-hoc invoice</a>` +
  (o.open ? `<div${hl('sidetree')}>` + sub(0, 'g', '#14734 S1') + sub(1, 'bl', '#14736 S2') + sub(2, 'o', '#14737 S3', o.subOn) + sub(3, 'r', '#14738 S4') + sub(4, 'm', '#14739 S5') + sub(3, 'bl', '#14740 S6') + sub(1, 'm', '#14741 S7') + '</div>' : '') +
  `<a${hl('pin-1')}>▸ ANCR-8052 Bulk create</a><a${hl('pin-2')}>▸ ANCR-9301 Late fee waivers</a>`

/* ---------- item page for 5737 with the tree ---------- */
const header = (key, name, where) => `<div class="hd"><div>${pill('Feature')} <span class="mu">${esc(key)} · ${esc(where)}</span><h4 style="margin-top:5px">${esc(name)}</h4></div><span class="rt"><span class="mu">Autopilot</span>${S.sw(true)}${btn('⋯')}</span></div>`
const stackHead = (o = {}) => `<div class="hd" style="margin-top:2px"><h5 style="margin:0">Stack · 7 PRs</h5>${o.chips ?? ''}<span class="rt"><span class="mu sm">Tickets</span>${S.sw(!!o.tickets, 'tickets')}${seg(['Tree', 'By stage'], 0, 'view')}</span></div>`
const statusChips = (on) => S.chips(['All 7', 'Needs you 2', 'Claude 1', 'Merging 1', 'Merged 1'], on, 'status')
const item5737 = (o = {}) => app({
  nav: 'work', pinned: sideTree({ open: o.sideOpen ?? true, on: !o.subOn, subOn: o.subOn }),
  main: header('ANCR-5737', 'Return an ad-hoc invoice', 'dev-vm') + track(3, { Build: 0, Review: 5, Ship: 1, Verify: 1 }, 'track') +
    (o.next ?? next('you', 'Next: you, read replies on S3 #14737 · blocks 3', '+1 more for you: review S6', btn('Read replies', { p: 1 }), 'next')) +
    stackHead(o) + (o.chipsRow ? statusChips(o.chipsRow) : '') +
    tree(o.rows ?? TREE, 'tree') + (o.after ?? ''),
  overlay: o.overlay,
})
const parallel = `<div class="strip"${hl('parallel')}><b>Review side by side:</b> S4 and S6 build on S3 but not on each other. Two sessions can take them at once.<span class="rt">${btn('Open both')}</span></div>`
const behindStrip = `<div class="strip"${hl('behind')} style="background:#ff453a1f"><b>S4 is behind S3.</b> S3 has 2 new commits; S4 and S5 sit on the old one.<span class="rt">${btn('Update the stack…', { p: 1, h: 'restack' })}</span></div>`

/* ---------- restack sheet ---------- */
const plan = (t, d) => `<div class="opt"><span class="mu" style="width:18px">${t}</span>${d}</div>`
const restackSheet = sheet(
  `<b class="t">Update the stack</b><span class="mu sm">Rebases in this order and pushes each PR. Nothing is merged.</span>` +
  `<div${hl('plan')} style="margin:6px 0">` +
  plan('1', '<b>S4 #14738</b>&nbsp;onto the new S3 · 2 commits') +
  plan('2', '<b>S5 #14739</b>&nbsp;onto the new S4') + '</div>' +
  `<span class="mu sm">Starts 2 CI runs.</span>` +
  `<span class="mu sm"${hl('safety')}>Runs in S3's session on dev-vm, which knows the code. It is busy now, so the update waits its turn and starts by itself. A conflict stops it and lands in your Inbox; nothing is force-pushed over your own commits.</span>` +
  `<div class="hd" style="margin-top:8px"><span class="rt">${btn('Cancel', { ghost: 1 })}${btn('Update 2 PRs', { p: 1, h: 'go' })}</span></div>`, 'sheet')

/* ---------- Work: projects ---------- */
const FILTERS = ['In progress', 'Projects', 'Bugs', 'Tasks', 'Ideas', 'Pull requests', 'Tickets for you', 'This app', 'Archived']
const projRow = (r) => `<div class="it${r.sel ? ' sel' : ''}"${hl(r.h)}>${S.dot(r.dot)}<div><b>${esc(r.title)}</b> <span class="mu sm">${esc(r.meta)}</span><div class="d">${esc(r.desc)}</div></div><span class="rc">${bar(r.bar)}${r.right ?? ''}</span></div>`
const PROJECTS = [
  { dot: 'r', title: 'ANCR-8725 Payment-method fallback', meta: '4 PRs · anchor-mac', desc: 'Next: you, decide · merge stopped on #14166, blocks 4', bar: [[1, C.r], [3, C.m]], right: pill('You', 'o'), h: 'p-8725' },
  { dot: 'o', title: 'ANCR-5737 Return an ad-hoc invoice', meta: '7 PRs · dev-vm', desc: 'Next: you, read replies on #14737 · +1 for you', bar: [[1, C.g], [1, C.bl], [2, C.o], [3, C.m]], right: pill('You', 'o'), h: 'p-5737' },
  { dot: 'bl', title: 'ANCR-8052 Bulk create: pricing from history', meta: '48 PRs · homebox', desc: 'Next by itself: merge #14140 · 46 merged', bar: [[46, C.g], [1, C.bl], [1, C.m]], right: pill('App', 'b') },
  { dot: 'bl', title: 'ANCR-9301 Late fee waivers', meta: '5 slices · 3 machines', desc: 'Build · S2 to S4 building, S5 waits for room', bar: [[1, C.g], [3, C.bl], [1, C.m]], right: pill('App', 'b') },
]
const WAITING = [
  { dot: 'm', title: 'ANCR-7710 Partial refunds', meta: '3 PRs, all merged', desc: 'With QA · Dana · since Tuesday', bar: [[3, C.g]], right: '' },
  { dot: 'm', title: 'ANCR-7602 Dunning emails', meta: '2 PRs', desc: 'Waits on support for copy · ping due tomorrow', bar: [[1, C.g], [1, C.m]], right: '' },
]
const projects = (o = {}) => app({
  nav: 'work', pinned: sideTree({ open: false }),
  main: title('Work', '', btn('New…', { p: !o.overlay, h: 'new' })) + S.workBar(1, -1) +
    `<div class="grp"${hl('projects')}>${PROJECTS.map(projRow).join('')}</div>` +
    `<h5${hl('waiting')}>Waiting on others · 2</h5><div class="grp">${WAITING.map(projRow).join('')}</div>` +
    `<div class="strip" style="background:var(--cd)"${hl('finished')}><b>4 finished</b><span class="mu">parent ticket Done in Linear</span><span class="rt">${btn('Show', { ghost: 1 })}</span></div>`,
  overlay: o.overlay,
})

/* ---------- New… → Track ---------- */
const trackSheet = (o = {}) => sheet(
  `<b class="t">New feature</b>` + field('Ticket', 'ANCR-8052', 'ticket') +
  `<div class="opt"${hl('start')}><span class="rd${o.track ? ' off' : ''}"></span><div><b>Start it</b><div class="d">Claude reads the ticket, asks, plans the slices and builds.</div></div></div>` +
  `<div class="opt"${hl('track')}><span class="rd${o.track ? '' : ' off'}"></span><div><b>I already work on it</b><div class="d">Finds its sub-tickets and every PR of yours on them. No planning run.</div></div></div>` +
  `<div class="opt"${hl('machine')}><span class="mu" style="width:70px">Machine</span>homebox <span class="mu">· least busy · picked for you</span><span class="rt">${btn('Change', { ghost: 1 })}</span></div>` +
  `<div class="hd" style="margin-top:6px"><span class="rt">${btn('Cancel', { ghost: 1 })}${btn(o.track ? 'Track ANCR-8052' : 'Start ANCR-8052', { p: 1, h: 'go' })}</span></div>`, 'sheet')

/* ---------- a 48 PR stack, grouped by ticket ---------- */
const BIG = [
  { sq: 'g', title: 'ANCR-8053 Pricing engine', desc: 'Done · 14 PRs merged', right: btn('Show', { ghost: 1 }) },
  { sq: 'g', title: 'ANCR-8054 History import', desc: 'Done · 18 PRs merged', right: btn('Show', { ghost: 1 }) },
  { sq: 'bl', title: 'ANCR-8055 Bulk create screen', desc: 'In Progress · 14 PRs, 12 merged', right: '', h: 'open8055' },
  { dot: 'g', title: '#14138 Save drafts in bulk', desc: 'merged', rails: ['l'], right: S.pill('Merged', 'g') },
  { dot: 'bl', title: '#14140 Pricing preview column', desc: 'in the merge queue · checks 5 of 7', rails: ['l'], right: S.pill('Merging', 'b') },
  { dot: 'm', title: '#14152 Empty state copy', desc: 'draft · waits on #14140', rails: ['e', 'l'], right: '' },
  { sq: 'g', title: 'ANCR-8052 on the parent ticket itself', desc: '2 PRs merged', right: btn('Show', { ghost: 1 }) },
]
const item8052 = (o = {}) => app({
  nav: 'work', pinned: sideTree({ open: false }),
  main: header('ANCR-8052', 'Bulk create: pricing from history', 'homebox') + track(4, { Review: 0, Ship: 1, Verify: 0, Close: 46 }, 'track') +
    next('app', 'Next by itself: merge #14140', 'Nothing needs you · 46 of 48 merged', btn('Open #14140'), 'next') +
    `<div class="hd"><h5 style="margin:0">Stack · 48 PRs · by ticket</h5><span class="rt"><span class="mu sm">Tickets</span>${S.sw(true)}${seg(['Tree', 'By stage'], 0)}</span></div>` +
    tree(BIG, 'big') + (o.tl ? timeline([{ tone: 'm', text: 'Tracked from 48 PRs on 4 tickets · you started it by hand on Oct 2 · no Understand run' }], 'tl') : ''),
})

/* ---------- Work: open PRs ---------- */
const prRow = (r) => row({ dot: r[0], title: r[1], desc: r[2], right: r[3] })
const openPrs = () => app({
  nav: 'work', pinned: sideTree({ open: false }),
  main: title('Work', '', btn('New…', { p: 1 })) + S.workBar(2, -1) +
    label('ANCR-5737 Return an ad-hoc invoice · 6 open') + group([
      ['o', '#14737 Ad-hoc return flow', 'Replies to read · updated 15 min ago', btn('Read replies')],
      ['r', '#14738 Return email', 'Behind its parent · 3 h ago', btn('Open')],
      ['m', '4 more · in review or draft', '', btn('Show', { ghost: 1 })],
    ].map(prRow)) +
    label('ANCR-8052 Bulk create · 2 open') + group([['bl', '#14140 Pricing preview column', 'Merging · checks 5 of 7', btn('Open')], ['m', '#14152 Empty state copy', 'Draft', '']].map(prRow)) +
    label('Asked to review you · 1') + group([['bl', '#14820 Partial refunds: CSV export', 'Omer · 2 h ago · ~15 min', btn('Start review')]].map(prRow)) +
    `<h5${hl('loose')}>Not in a project · 2</h5>` + group([
      ['m', '#14801 Bump eslint to 9.3', 'mono · draft · 2 days ago', btn('Add to a project…', { h: 'addto' })],
      ['m', 'infra#212 Terraform lock file', 'Matan-Morduch/infra · open · GitHub ↗', btn('Open')],
    ].map(prRow), 'loose-grp'),
})

/* ---------- herdr blocked in Inbox ---------- */
const herdrInbox = app({
  nav: 'inbox', count: 4, pinned: sideTree({ open: false }),
  main: title('Inbox', '4 blocked on you · 3 new', '') + label('Blocked on you · most blocking first') + group([
    { dot: 'r', title: 'Merge stopped · #14166 · blocks 4 PRs', pill: ['ANCR-8725'], desc: 'Merging master needs a decision about the payment-method fallback · 2 h', right: btn('Resolve', { p: 1 }) },
    { dot: 'o', title: 'Waiting in herdr · S3 of ANCR-9301 on dev-vm', pill: ['ANCR-9301'], desc: '"Keep the waiver audit table, or use the events log?" · 6 min · S4 waits on it', why: 'Here because a build session stopped to ask you. Leaves when you answer.', right: btn('Answer', { h: 'answer' }), h: 'herdr' },
    { dot: 'o', title: 'Replies to read · #14737', desc: 'Claude did 5 of 6 requests, left 1 as is · 15 min', right: btn('Read') },
  ]),
})

FLOWS.push({
  id: 'projects', order: 5.5, group: 'Building features', title: 'Projects and the stack tree', summary: 'See every project, its PR tree, track a ticket you started by hand, update the stack',
  scenes: [
    { who: 'you', say: 'Work › Projects is the old hub, quieter. A project is a Feature item with its sub-tickets and PRs. One row per project: its PR bar, the machine, and who moves next. The ones that need you are on top.', screen: projects(), point: 'views', click: true },
    { who: 'see', say: 'The colour bar is the stack at a glance: green merged, blue moving by itself, orange needs you, red stopped, grey waiting.', screen: projects(), point: 'p-5737' },
    { who: 'see', say: 'Projects where everything is with QA or another person sit in Waiting on others. Finished ones fold away once the parent ticket is Done in Linear.', screen: projects(), point: 'waiting' },
    { who: 'you', say: 'A ticket you already work on by hand? New… → Feature, paste the ticket, and choose "I already work on it".', screen: projects({ overlay: trackSheet({ track: true }) }), point: 'track', click: true },
    { who: 'see', say: 'The machine is picked for you by free CPU, memory and disk. Change is there if you want a specific one.', screen: projects({ overlay: trackSheet({ track: true }) }), point: 'machine' },
    { who: 'app', say: 'It finds the 4 sub-tickets and all 48 PRs. No planning run. With Tickets on, each ticket folds its own PRs, so a big stack stays short.', note: 'Done tickets start folded. Only what is still open is shown.', screen: item8052({ tl: 1 }), point: 'big' },
    { who: 'you', say: 'In the sidebar, a pinned project opens with ▸ into its PR tree. Each PR sits under the PR it builds on.', screen: item5737({ sideOpen: true }), point: 'sidetree' },
    { who: 'see', say: 'On the project the same tree, bigger: status, size, and one button per row for what that PR needs from you.', screen: item5737(), point: 'tree' },
    { who: 'you', say: 'Tickets shows the Linear tickets between the project and its PRs, with their Linear state.', screen: item5737({ tickets: 1, rows: TREE_TICKETS }), point: 'tickets', click: true },
    { who: 'you', say: 'Filter by status. "Needs you" shows 2 of 7; a PR whose parent is hidden hangs under the nearest one shown.', screen: item5737({ chipsRow: 1, rows: FILTER_TREE }), point: 'status', click: true },
    { who: 'see', say: 'The app reads the tree for you: S4 and S6 do not depend on each other, so you can review them side by side.', screen: item5737({ after: parallel }), point: 'parallel' },
    { who: 'see', say: 'S3 got new commits, so S4 is behind. The tree marks it red, and the project says what to do.', screen: item5737({ after: behindStrip, next: next('you', 'Next: you, update the stack · S4 is behind S3', 'S4 and S5 sit on the old S3', btn('Update the stack…', { p: 1 }), 'next') }), point: 'behind' },
    { who: 'you', say: 'Update the stack shows the plan before it runs: which PR goes onto which, in order, and in which session.', screen: item5737({ after: behindStrip, overlay: restackSheet }), point: 'plan' },
    { who: 'see', say: 'It never runs two writers in one checkout: if that session is busy it waits its turn. A conflict comes to your Inbox.', screen: item5737({ after: behindStrip, overlay: restackSheet }), point: 'safety' },
    { who: 'you', say: 'Work › Pull requests lists every open PR of yours by project, other repos too. A loose PR can join a project.', screen: openPrs(), point: 'loose' },
    { who: 'see', say: 'A herdr session that stops to ask you is not hidden in a terminal: it is Blocked on you in the Inbox, with what waits on it.', screen: herdrInbox, point: 'herdr' },
  ],
})

window.PAGES = window.PAGES || []
window.PAGES.push(
  { name: 'Projects', desc: 'Work › Projects: one row per project with its PR bar, machine and Next line. Waiting on others and finished ones fold away.', screen: projects() },
  { name: 'Stack tree', desc: 'Each PR under the PR it builds on, with one action per row. Tickets groups them by Linear sub-ticket; status chips filter.', screen: item5737() },
  { name: 'Update the stack', desc: 'The plan before it runs: which PR goes onto which, in which session, and what happens on a conflict.', screen: item5737({ after: behindStrip, overlay: restackSheet }) },
  { name: 'Pull requests', desc: 'Every open PR of yours, grouped by project, other repos included. A loose PR can join a project.', screen: openPrs() },
)
}
