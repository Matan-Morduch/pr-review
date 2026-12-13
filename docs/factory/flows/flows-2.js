/* Flows 2: building features. Start a feature from a ticket, an idea becomes a feature, ship a stack.
   Scene: { who: 'you'|'app'|'see', say, note?, screen, point?, click? } */
{
const S = window.SF
const X = window.SFX
const { app, esc, hl, title, label, group, btn, pill, sw, next, track, chat, stateBar, card, field, sheet, opt, toast, stats } = S

/* ---------- small atoms built from existing classes ---------- */
const timeline = (items, h) => S.timeline(items, h).replace('class="grp tl"', 'class="grp tl" style="display:block"')
const muted = (t) => `<span class="mu">${esc(t)}</span>`
const dim = (label, h) => `<span class="b" style="opacity:.45"${hl(h)}>${esc(label)}</span>`
const split = (label, h, hCaret) => `<span class="b p"${hl(h)}>${esc(label)}<span${hl(hCaret)} style="border-left:1px solid #ffffff66;margin-left:9px;padding-left:8px">▾</span></span>`
const kindRow = (r) => `<div class="it"${hl(r.h)}>${pill(r.kind, r.tone ?? '')}<div><b>${esc(r.title)}</b><div class="d">${esc(r.desc)}</div></div><span class="r">${r.right ?? ''}</span></div>`
const box = (inner, h, style = '') => `<div class="crd"${hl(h)} style="${style}">${inner}</div>`

/* ---------- Work page ---------- */
const WORK_ROWS = [
  { kind: 'Feature', title: 'ANCR-5737 Return an ad-hoc invoice', desc: 'Review 4 · Ship 1 · Next: you, read replies on #14737', right: pill('You', 'o') },
  { kind: 'Feature', title: 'ANCR-8052 Bulk create: pricing from history', desc: 'Ship 1 · Done 46 · Next by itself: merge #14140', right: pill('App', 'b') },
  { kind: 'Bug', tone: 'r', title: 'ANCR-9078 Invoices won\'t sync to QBO', desc: 'Decide · backend, confident · fix proposed', right: pill('You', 'o') },
  { kind: 'Bug', tone: 'r', title: 'SCOUT-4X Agreement PDF render failed', desc: 'Understand · investigating on anchor-mac · 4 min', right: pill('App', 'b') },
  { kind: 'Task', title: 'Burn down the anchorlint baseline', desc: 'Build · 2 slices building', right: pill('App', 'b') },
  { kind: 'Idea', tone: 'g', title: 'Weekly digest of merged fixes', desc: 'Decide · 3 open questions · Idle: nobody is moving it', right: pill('Idle') },
]
const FILTERS = ['In progress', 'Projects', 'Bugs', 'Tasks', 'Ideas', 'Pull requests', 'Tickets for you', 'This app', 'Archived']
const work = (o = {}) => app({
  nav: 'work',
  main: title('Work', '', btn('New…', { p: o.overlay ? 0 : 1, h: 'new' })) + S.workBar(o.view ?? 0, o.filter ?? -1) +
    `<div class="grp">${(o.rows ?? WORK_ROWS).map(kindRow).join('')}</div>`,
  overlay: o.overlay,
})

/* ---------- New… sheet ---------- */
const KINDS = [
  ['Feature', 'From a ticket: understand, decide, build a stack of PRs'],
  ['Bug', 'Investigate read-only, then fix, hand over or not a bug'],
  ['Task', 'Plan, approve, one PR'],
  ['Idea', 'Think it through with Claude, then draft a ticket'],
]
const kinds = (on) => KINDS.map(([k, d], i) => `<div class="opt"${hl('k-' + k.toLowerCase())}><span class="rd${i === on ? '' : ' off'}"></span><b style="width:58px">${k}</b><span class="mu">${esc(d)}</span></div>`).join('')
const TICKETS = [
  { dot: 'bl', title: 'ANCR-9301 Late fee waivers', desc: 'Engineering · assigned to you · design and 2 Slack threads linked', h: 'tix-9301' },
  { dot: 'm', title: 'ANCR-9288 Export aging report as CSV', desc: 'Engineering · assigned to you' },
  { dot: 'm', title: 'ANCR-9270 Retry failed card payouts', desc: 'Payments · mentioned you' },
]
const newSheet = (o = {}) => sheet(
  `<b class="t">New…</b>` + kinds(o.kind ?? 0) +
  (o.body ?? (field('Ticket', o.ticket ?? 'Paste a ticket link or id', 'paste') + label('Tickets for you') +
    `<div class="grp">${TICKETS.map((t, i) => S.row({ ...t, sel: o.picked && i === 0 })).join('')}</div>`)) +
  `<div class="hd" style="margin-top:8px"><span class="rt">${btn('Cancel', { ghost: 1 })}${btn(o.go ?? 'Start', { p: 1, h: 'start' })}</span></div>`, 'sheet')

/* ---------- item page ---------- */
const header = (o) => `<div class="hd"><div>${pill(o.kind ?? 'Feature', o.kindTone ?? '', 'kind')} <span class="mu"${hl('key')}>${esc(o.key ?? 'ANCR-9301')} · ${esc(o.where ?? 'dev-vm · matan/late-fee-waivers')}</span><h4 style="margin-top:5px">${esc(o.name ?? 'Late fee waivers')}</h4></div><span class="rt"><span class="mu">Autopilot</span>${sw(true, 'autopilot')}${btn('⋯')}</span></div>`
const item = (o = {}) => app({
  nav: o.nav ?? 'work', count: o.count ?? 3, running: o.running,
  main: header(o) + track(o.cur ?? 0, o.counts ?? {}, 'track') + (o.next ?? '') + (o.body ?? ''),
  chat: o.chat === false ? undefined : (o.chat ?? lead(o.msgs ?? [])),
  overlay: o.overlay,
})
const lead = (msgs, composer = 'Message the lead…', ctx = '12%') => chat(`Claude · lead of ANCR-9301 · context ${ctx}`, msgs, composer, 'composer', 'chat')

/* ---------- decision cards ---------- */
const dcard = (d) => box(
  `<div class="hd" style="gap:8px"><b>${esc(d.q)}</b><span class="rt mu sm">${esc(d.n)}</span></div>` +
  (d.why ? `<div class="mu sm" style="margin:2px 0 4px">${esc(d.why)}</div>` : '') +
  d.opts.map((t, i) => `<div class="opt"${hl(d.h ? `${d.h}-${i}` : '')}><span class="rd${d.on === i ? '' : ' off'}"></span>${esc(t)}${i === d.rec ? ' ' + pill('Recommended', 'b') : ''}</div>`).join('') +
  `<div class="opt"${hl(d.h ? `${d.h}-own` : '')}><span class="rd${d.on === 'own' ? '' : ' off'}"></span>${d.own ? `<span class="cmp" style="margin:0;flex:1;color:var(--tx)">${esc(d.own)}<span class="caret"></span></span>` : 'My own answer…'}</div>`, d.h)
const CARD1 = { q: 'Who can waive a late fee?', n: '1 of 3', why: 'The ticket says "admins", the design shows the button to every seller.', opts: ['Admins only', 'Any seller on the account'], rec: 0, h: 'c1' }
const CARD2 = { q: 'Waive in bulk from the invoice list?', n: '2 of 3', opts: ['Yes, up to 100 invoices at once', 'No, one invoice at a time for now'], rec: 0, h: 'c2' }
const CARD3 = { q: 'Email the client when a fee is waived?', n: '3 of 3', opts: ['Yes, a short notice', 'No email'], rec: 1, h: 'c3' }

/* ---------- inbox with a question from Claude ---------- */
const inboxQ = () => app({
  nav: 'inbox', count: 4,
  main: title('Inbox', '4 blocked on you · 3 new', S.chips(['All', 'ANCR-9301', 'ANCR-5737'], 0)) +
    label('Blocked on you · most blocking first') + group([
      { dot: 'o', title: 'Questions from Claude · ANCR-9301 · blocks the build', pill: ['3 decision cards'], desc: 'Who can waive a late fee? and 2 more · just now', why: 'Here because the spec waits on your answers. Leaves when you press Write answers.', right: btn('Answer', { p: 1, h: 'answer' }), h: 'r-cards' },
      { dot: 'r', title: 'Merge stopped · #14166 · blocks 4 PRs', pill: ['ANCR-8725'], desc: 'Merging master needs a decision about the payment-method fallback · 2 h', right: btn('Resolve') },
      { dot: 'o', title: 'Question from Claude · #14736 · blocks 1 PR', pill: ['ANCR-5737'], desc: 'Should the activity log keep the old event name? · 40 min', right: btn('Answer') },
    ], 'blocked') +
    label('New for you') + group(X.newRows().slice(0, 2), 'new'),
})

/* ---------- feature flow screens ---------- */
const READS = [
  { tone: 'g', text: 'Read ANCR-9301 and its 4 comments' },
  { tone: 'g', text: 'Read the design: 6 frames, waiver button and bulk bar' },
  { tone: 'bl', text: 'Reading 2 Slack threads in #billing-product · read-only' },
]
const SPEC = box(`<b>Spec · Late fee waivers</b> ${muted('written by Claude · 1 page')}<div class="mu sm" style="margin-top:4px">A waived late fee is removed from the invoice and logged with who and why. Needs your answers on 3 open points.</div>`, 'spec')
const SLICES = ['S1 Waiver model and migration', 'S2 Waive API', 'S3 Bulk waive job', 'S4 Invoice page waive button', 'S5 Activity-log entry']
const machines = (list, h) => `<div class="grp"${hl(h)} style="padding:8px 14px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px">${list.map(([n, pct, txt]) => `<div><div style="display:flex;justify-content:space-between"><b>${esc(n)}</b><span class="mu sm">${pct}%</span></div><div style="height:6px;border-radius:3px;background:#3a3a3c;margin:5px 0 3px"><div style="height:6px;border-radius:3px;width:${pct}%;background:${pct > 85 ? '#ff9f0a' : '#30d158'}"></div></div><div class="mu sm">${esc(txt)}</div></div>`).join('')}</div>`
const sliceRows = (state) => SLICES.map((s, i) => ({ dot: state[i][0], title: s, desc: state[i][1], right: state[i][2] ?? '' }))

FLOWS.push({
  id: 'feature', order: 3, group: 'Building features', title: 'Start a feature from a ticket', summary: 'From a ticket to a stack of draft PRs',
  scenes: [
    { who: 'you', say: 'Everything starts in Work. One list with filters replaces the old project, PR and investigation pages. You press New….', screen: work(), point: 'new', click: true },
    { who: 'you', say: 'New… asks what kind of work: feature, bug, task or idea, all one kind of item on the same seven stages. Feature is picked, and ANCR-9301 waits in Tickets for you.', note: 'Or paste any ticket link or id in the Ticket field.', screen: work({ overlay: newSheet({ ticket: 'ANCR-9301', picked: 1 }) }), point: 'tix-9301', click: true },
    { who: 'you', say: 'Start. One item page is made for the ticket, with its own branch and one lead conversation for its whole life.', screen: work({ overlay: newSheet({ ticket: 'ANCR-9301', picked: 1 }) }), point: 'start', click: true },
    { who: 'app', say: 'Understand runs by itself: Claude reads the ticket, the design and the Slack threads. Reading is safe, so Autopilot never asks for it.', note: 'Read-only runs get real tool limits: no edits, no pushes, no messages.', screen: item({ cur: 0, next: next('app', 'Next by itself: understand ANCR-9301', 'reading on dev-vm · 2 min · read-only', btn('Watch', { p: 1 })), body: label('Timeline') + timeline(READS, 'reads'), msgs: [{ text: 'Reading the ticket, the design and the two Slack threads it links. I will write a spec next.' }] }), point: 'reads' },
    { who: 'app', say: 'Claude writes a spec and turns every open point into a decision card. Each card has a recommended answer and room for your own.', screen: item({ cur: 1, next: next('you', 'Next: you, answer 3 decision cards', 'the build waits on them', btn('Write answers', { p: 1, h: 'write' })), body: SPEC + dcard(CARD1) + dcard({ ...CARD2, h: '' }), msgs: [{ text: 'Spec is written. 3 points are open: who can waive, bulk or not, and the client email.' }] }), point: 'c1' },
    { who: 'see', say: 'You were not watching. The cards waiting on you land in the Inbox as Questions from Claude, under Blocked on you.', screen: inboxQ(), point: 'r-cards' },
    { who: 'you', say: 'You take the recommended answer on the first card. On the second you write your own: bulk, but only from the overdue filter.', screen: item({ cur: 1, next: next('you', 'Next: you, answer 3 decision cards', '1 answered · 2 open', btn('Write answers', { p: 1, h: 'write' })), body: dcard({ ...CARD1, on: 0 }) + dcard({ ...CARD2, on: 'own', own: 'Yes, but only from the Overdue filter' }), chat: false }), point: 'c2-own', click: true },
    { who: 'you', say: 'Write answers sends all of them in one go. Claude folds them into the spec, so nothing is lost in chat.', screen: item({ cur: 1, next: next('you', 'Next: you, answer 3 decision cards', '3 answered · ready to send', btn('Write answers', { p: 1, h: 'write' })), body: dcard({ ...CARD1, on: 0, h: '' }) + dcard({ ...CARD3, on: 1, h: '' }), chat: false }), point: 'write', click: true },
    { who: 'app', say: 'Claude plans 5 slices and runs audits on the plan. An open audit blocks Build, so a risky plan never starts by accident.', screen: item({ cur: 2, next: next('you', 'Next: you, answer 1 audit', 'Build waits: 1 audit open', dim('Build 5 slices ▾', 'build')), body: box(`<div class="hd" style="gap:8px">${pill('Audit', 'o')}<b>S3 writes every invoice in one transaction</b></div><div class="mu sm" style="margin:4px 0 6px">A bulk waive of 100 invoices would lock the table for seconds.</div>${opt(true, 'Batch by 20, one transaction each', pill('Recommended', 'b'))}${opt(false, 'Keep one transaction, cap bulk at 20')}<div class="hd" style="margin-top:6px"><span class="rt">${btn('Answer', { p: 1, h: 'audit-answer' })}</span></div>`, 'audit') + label('Plan') + group(SLICES.slice(0, 3).map((s) => ({ dot: 'm', title: s, desc: 'planned' }))), msgs: [{ text: 'Plan: 5 slices, stacked. The audit found one risk in S3.' }] }), point: 'audit-answer', click: true },
    { who: 'you', say: 'Audit answered, Build is open. It is one button: no mode to pick and no limit to set.', note: 'Every slice runs in its own herdr session. The app decides where.', screen: item({ cur: 2, next: next('you', 'Next: you, start the build', '5 slices planned · audit answered · 3 PRs already wait for your review', btn('Build 5 slices', { p: 1, h: 'build-go' })), body: label('Plan') + group(SLICES.map((s, i) => ({ dot: 'm', title: s, desc: ['no dependencies', 'needs S1', 'needs S1', 'needs S1', 'needs S4'][i] }))), msgs: [{ text: 'S3 now batches by 20. Ready to build.' }] }), point: 'build-go', click: true },
    { who: 'app', say: 'Every slice that is ready starts at once, each in its own session. Slices that need another slice wait for it and start by themselves.', note: 'Stacking comes from the plan\'s dependencies, so a stack is just how the slices connect.', screen: item({ cur: 2, counts: { Build: 5 }, running: true, next: next('app', 'Next by itself: build 5 slices', '1 building · 4 waiting on the slice they need', btn('Watch', { p: 1 })), body: machines([['dev-vm', 58, '1 session'], ['anchor-mac', 22, 'idle'], ['homebox', 30, 'idle']], 'machines') + label('Stack') + group(sliceRows([['bl', 'dev-vm · building 2 min', pill('Building', 'b')], ['m', 'waits for S1'], ['m', 'waits for S1'], ['m', 'waits for S1'], ['m', 'waits for S4']]), 'stack'), msgs: [{ text: 'S1 is building on dev-vm. The others start as soon as what they need is pushed.' }] }), point: 'stack' },
    { who: 'app', say: 'There is no cap on sessions. Each new one goes to the machine with the most free CPU, memory and disk, so no machine gets overloaded.', note: 'S1 was pushed, so S2, S3 and S4 became ready together and went to three different machines.', screen: item({ cur: 2, counts: { Build: 4, Review: 1 }, running: true, next: next('app', 'Next by itself: build S2, S3, S4, then S5', '1 draft PR · 3 building on 3 machines', btn('Watch', { p: 1 })), body: machines([['dev-vm', 71, '1 session'], ['anchor-mac', 64, '1 session'], ['homebox', 60, '1 session']], 'machines') + label('Stack') + group(sliceRows([['o', '#15021 · draft · checks passed', pill('Draft PR', 'o')], ['bl', 'dev-vm · building 3 min', pill('Building', 'b')], ['bl', 'anchor-mac · building 3 min', pill('Building', 'b')], ['bl', 'homebox · building 3 min', pill('Building', 'b')], ['m', 'waits for S4']]), 'stack'), msgs: [{ text: 'S2 on dev-vm, S3 on anchor-mac, S4 on homebox.' }] }), point: 'machines' },
    { who: 'app', say: 'If every machine is near full, a ready slice waits for room instead of slowing the others down, and starts by itself the moment there is room.', screen: item({ cur: 2, counts: { Build: 1, Review: 4 }, running: true, next: next('app', 'Next by itself: start S5 when a machine has room', '4 draft PRs · S5 waiting for room', btn('Watch', { p: 1 })), body: machines([['dev-vm', 92, '4 sessions · full'], ['anchor-mac', 88, '3 sessions · full'], ['homebox', 90, '3 sessions · full']], 'machines') + label('Stack') + group(sliceRows([['o', '#15021 · draft · checks passed', pill('Draft PR', 'o')], ['o', '#15022 · draft · checks passed', pill('Draft PR', 'o')], ['o', '#15023 · draft · checks running', pill('Draft PR', 'o')], ['o', '#15024 · draft · checks passed', pill('Draft PR', 'o')], ['m', 'ready · waiting for room on a machine']]), 'stack'), msgs: [{ text: 'All three machines are busy with other work. S5 starts as soon as one frees up.' }] }), point: 'machines' },
    { who: 'app', say: 'When every slice has a PR, the stage moves to Review by itself. The Next line says whose move it is: yours, review S1.', note: 'It does not wait for anything else: each session reports its PR, and the app sees it.', screen: item({ cur: 3, counts: { Review: 5 }, running: false, next: next('you', 'Next: you, review S1 #15021', 'bottom of the stack · 5 PRs wait on it', btn('Review S1', { p: 1, h: 'review' }), 'next'), body: label('Stack') + group(sliceRows([['o', '#15021 · ready to review · 318 lines, 120 mechanical', pill('Review', 'o')], ['m', '#15022 · draft · waiting on parent'], ['m', '#15023 · draft · waiting on parent'], ['m', '#15024 · draft · waiting on parent'], ['m', '#15025 · draft · waiting on parent']]), 'stack'), msgs: [{ text: 'All 5 slices have PRs. S1 is first: the rest stack on it.' }] }), point: 'next' },
  ],
})

/* ---------- idea flow ---------- */
const IDEA = { kind: 'Idea', kindTone: 'g', key: 'No ticket yet', where: 'dev-vm · matan/weekly-digest', name: 'Weekly digest of merged fixes' }
const ideaDoc = (o = {}) => box(
  `<div class="hd"><b>Idea so far</b>${muted('kept by Claude · updated just now')}</div>` +
  `<div class="sm" style="margin-top:6px"><b>Problem</b> ${muted('Product does not see which bugs got fixed each week.')}</div>` +
  `<div class="sm"><b>Who reads it</b> ${muted('Product and support leads.')}</div>` +
  `<div class="sm"${hl('shape')}${o.lit ? ' style="background:#0a84ff26;border-radius:6px;padding:2px 4px;margin:0 -4px"' : ''}><b>Shape</b> ${muted(o.shape ?? 'A short list of merged fixes with ticket links.')}</div>` +
  `<div class="sm"><b>Open</b> ${muted(o.open ?? 'Where it goes, who it covers, how it is sent.')}</div>`, 'ideadoc')
const IDEA_MSGS = [{ me: true, text: 'A weekly digest of the fixes we merged, for product.' }, { text: 'Got it. I started the idea page. Who reads it, and where should it go?' }]
const ideaChat = (msgs, composer) => chat('Claude · Weekly digest · context 6%', msgs, composer ?? 'Message Claude…', 'composer', 'chat')
const ICARD1 = { q: 'Where does the digest go?', n: '1 of 2', opts: ['#product-updates in Slack', 'An email to product'], rec: 0, h: 'i1' }
const ICARD2 = { q: 'Which fixes count?', n: '2 of 2', opts: ['Bugs with a ticket only', 'Every merged fix PR'], rec: 0, h: 'i2' }
const ticketSheet = (o = {}) => sheet(
  `<b class="t">Draft ticket</b>` + field('Title', o.title ?? 'Weekly digest of merged fixes', 'tk-title') +
  `<div class="fld"${hl('tk-body')}><span class="mu">Description</span><div class="sm" style="margin-top:3px">Every Friday at 16:00, post the bugs with a ticket that merged this week to #product-updates. One line each with the ticket link.${o.edit ? ' <b>Skip the post when the week has no fixes.</b><span class="caret"></span>' : ''}</div></div>` +
  `<div class="hd sm">${pill('Engineering')}${pill('Feature')}${muted('from the idea page and 2 decision cards')}</div>` +
  `<div class="hd" style="margin-top:8px"><span class="rt">${btn('Keep editing', { ghost: 1 })}${btn('Create in Linear…', { p: 1, h: 'create' })}</span></div>`, 'ticket')
const confirm = sheet(
  `<b class="t">Create a ticket in Linear?</b><div class="mu">This writes outside the app: one new ticket in Engineering, assigned to you. New tickets always ask first unless you promote them in Autopilot.</div>` +
  box(`<b>Weekly digest of merged fixes</b><div class="mu sm">Engineering · Feature · Matan</div>`, '', 'background:#1c1c1e') +
  `<div class="hd" style="margin-top:8px"><span class="rt">${btn('Cancel', { ghost: 1 })}${btn('Yes, create it', { p: 1, h: 'yes' })}</span></div>`)
const ideaPage = (o) => item({ ...IDEA, ...o })

FLOWS.push({
  id: 'idea', order: 4, group: 'Building features', title: 'An idea becomes a feature', summary: 'Think it through, draft a ticket, keep going',
  scenes: [
    { who: 'you', say: 'Not every feature starts as a ticket. In New… you pick Idea, write one line and press Start thinking.', screen: work({ overlay: newSheet({ kind: 3, go: 'Start thinking', body: field('The idea in one line', 'Weekly digest of merged fixes', 'idea-line') + `<div class="mu sm">No ticket yet. Claude keeps an idea page while you talk.</div>` }) }), point: 'start', click: true },
    { who: 'app', say: 'You talk on the right. On the left Claude keeps an "Idea so far" page, so the thinking does not get buried in the chat.', screen: ideaPage({ cur: 0, next: next('you', 'Next: you, keep talking or ask for cards', 'nobody is building yet', btn('Ask for decision cards', { p: 1 })), body: ideaDoc(), chat: ideaChat(IDEA_MSGS) }), point: 'ideadoc' },
    { who: 'you', say: 'You add a detail in the chat. The page updates its Shape line by itself.', screen: ideaPage({ cur: 0, next: next('you', 'Next: you, keep talking or ask for cards', 'nobody is building yet', btn('Ask for decision cards', { p: 1 })), body: ideaDoc({ lit: 1, shape: 'Every Friday at 16:00: merged fixes, one line each, ticket links.' }), chat: ideaChat([...IDEA_MSGS, { me: true, text: 'Friday afternoon, one line per fix.' }, { text: 'Added to the page under Shape.' }], 'Message Claude…') }), point: 'shape' },
    { who: 'you', say: 'The open points become decision cards, like in a feature. You take the recommended answers.', screen: ideaPage({ cur: 1, next: next('you', 'Next: you, answer 2 cards, then draft a ticket', '2 answered', btn('Draft ticket', { p: 1, h: 'draft' })), body: dcard({ ...ICARD1, on: 0 }) + dcard({ ...ICARD2, on: 0, h: '' }), chat: false }), point: 'i1-0', click: true },
    { who: 'you', say: 'Draft ticket writes a Linear ticket from the idea page and your answers. Nothing is sent yet.', screen: ideaPage({ cur: 1, next: next('you', 'Next: you, draft a ticket', 'the idea page and 2 answers are ready', btn('Draft ticket', { p: 1, h: 'draft' })), body: ideaDoc({ shape: 'Every Friday at 16:00: merged fixes, one line each, ticket links.', open: 'Nothing open.' }), chat: ideaChat([...IDEA_MSGS.slice(1), { text: 'Both cards answered. Ready to draft a ticket.' }]) }), point: 'draft', click: true },
    { who: 'you', say: 'The draft is yours to edit. You add one line, then press Create in Linear….', screen: ideaPage({ cur: 1, next: next('you', 'Next: you, draft a ticket', '', btn('Draft ticket')), body: ideaDoc(), chat: false, overlay: ticketSheet({ edit: 1 }) }), point: 'tk-body', click: true },
    { who: 'you', say: 'Creating a ticket writes to Linear, so the app asks once more. You press Yes, create it.', note: 'New tickets are Ask me by default. You can promote them to By itself in Autopilot.', screen: ideaPage({ cur: 1, next: next('you', 'Next: you, draft a ticket', '', btn('Draft ticket')), body: ideaDoc(), chat: false, overlay: confirm }), point: 'yes', click: true },
    { who: 'app', say: 'The same item becomes a Feature: the pill changes, the ticket id appears, and the chat and branch stay the same.', note: 'History keeps the change of kind, so nothing about the idea is lost.', screen: item({ ...IDEA, kind: 'Feature', kindTone: '', key: 'ANCR-9310', cur: 0, next: next('app', 'Next by itself: Understand ANCR-9310', 'reads the ticket and the idea page · read-only', btn('Watch', { p: 1 })), body: label('History') + timeline([{ tone: 'bl', html: '<b>Became a feature, ANCR-9310</b> · same chat, same branch' }, { tone: 'g', text: 'Created ANCR-9310 in Linear · you confirmed', action: btn('Open', { ghost: 1 }) }, { tone: 'm', text: '2 decision cards answered' }, { tone: 'm', text: 'Idea started · Weekly digest of merged fixes' }], 'history'), chat: ideaChat([...IDEA_MSGS, { me: true, text: 'Friday afternoon, one line per fix.' }, { html: '<b>Created ANCR-9310.</b> This is a feature now. I will read it and start Understand.' }]) }), point: 'kind' },
    { who: 'see', say: 'From here it is the feature flow: Understand runs by itself, then decisions, build and review.', screen: item({ ...IDEA, kind: 'Feature', kindTone: '', key: 'ANCR-9310', cur: 0, next: next('app', 'Next by itself: Understand ANCR-9310', 'reads the ticket and the idea page · read-only', btn('Watch', { p: 1 }), 'next'), body: label('History') + timeline([{ tone: 'bl', html: '<b>Became a feature, ANCR-9310</b> · same chat, same branch' }, { tone: 'g', text: 'Created ANCR-9310 in Linear · you confirmed', action: btn('Open', { ghost: 1 }) }, { tone: 'm', text: 'Idea started · Weekly digest of merged fixes' }]), chat: ideaChat([...IDEA_MSGS.slice(1), { html: '<b>Created ANCR-9310.</b> This is a feature now. I will read it and start Understand.' }]) }), point: 'next' },
  ],
})

/* ---------- stack flow ---------- */
const STACK5737 = { kind: 'Feature', key: 'ANCR-5737', where: 'dev-vm', name: 'Return an ad-hoc invoice' }
const stackRows = (o = {}) => [
  o.after
    ? { dot: 'g', title: 'S1 Story 1 test and the return', desc: '#14734 · merged · checked on demo', right: pill('Done', 'g') }
    : { dot: 'g', title: 'S1 Story 1 test and the return', desc: '#14734 · merged · check on demo pending', right: pill('Verify', 'g') },
  o.after
    ? { dot: 'g', title: 'S2 Event readers', desc: '#14736 · merged by the queue · check on demo pending', right: pill('Verify', 'g') }
    : { dot: 'bl', title: 'S2 Event readers', desc: '#14736 · checks running', right: pill('Merging', 'b') },
  o.after
    ? { dot: 'g', title: 'S3 Ad-hoc return flow', desc: '#14737 · merged by the queue · check on demo pending', right: pill('Verify', 'g'), h: 's3' }
    : { dot: 'o', title: 'S3 Ad-hoc return flow', desc: '#14737 · all steps viewed', right: pill('Review', 'o'), h: 's3' },
  o.restacked
    ? { dot: 'm', title: 'S4 Return email', desc: '#14738 · up to date with S3', right: pill('Review') }
    : { dot: 'r', title: 'S4 Return email', desc: '#14738 · behind its parent: S3 has 2 new commits', right: pill('Behind', 'r'), h: 'behind' },
  { dot: 'm', title: 'S5, S6 and S7', desc: '#14739 to #14741 · in review', right: btn('Show', { ghost: 1 }) },
]
const stackPage = (o) => item({
  ...STACK5737, cur: 3, counts: o.counts ?? { Review: 5, Ship: 1, Verify: 1 }, running: o.running, chat: false,
  next: o.next, body: label('Stack · 7 PRs') + group(stackRows(o), 'stack') + (o.tl ? label('Timeline') + timeline(o.tl, 'tl') : ''),
})
const prNext = (sub) => next('you', 'Next: you, approve S3 #14737', sub, btn('Open #14737', { p: 1, h: 'open' }), 'next')
const approveBar = (o = {}) => stateBar('o', 'In review', 'All 5 steps viewed · 0 requests', btn('Reorder…', { ghost: 1 }) + split('Approve and merge when ready', 'approve', 'caret'), 'state')
const menu = `<div class="ov" style="background:transparent;justify-items:end;padding:150px 22px 0 0"><div class="sheet" style="width:300px;padding:8px;gap:0">` +
  `<div class="opt" style="padding:7px 8px;background:#0a84ff33;border-radius:7px"${hl('m-merge')}>✓ Approve and merge when ready</div>` +
  `<div class="opt" style="padding:7px 8px"${hl('m-only')}>Approve only <span class="rt mu sm">merge later</span></div></div></div>`
const viewedSteps = X.STEPS(-1, 5).map((s) => ({ ...s, v: true }))
const mergingBar = stateBar('bl', 'Merging', 'In the merge queue behind #14736 · checks running 4 of 7', btn('Stop merging', { h: 'stopmerge' }), 'state')

FLOWS.push({
  id: 'stack', order: 5, group: 'Building features', title: 'Ship a stack', summary: 'Keep the stack up to date, approve and merge',
  scenes: [
    { who: 'see', say: 'A feature with 7 PRs. The track counts where they are: 5 in Review, 1 in Ship, 1 in Verify. The feature sits at its earliest unfinished stage.', screen: stackPage({ next: prNext('+1 more for you · 1 merging') }), point: 'track' },
    { who: 'see', say: 'S4 is behind its parent: S3 got 2 new commits after your review requests. Its diff now mixes in S3\'s changes.', screen: stackPage({ next: next('you', 'Next: you, update the stack · S4 is behind S3', 'S4 to S7 build on S3', btn('Update the stack', { p: 1, h: 'restack' })) }), point: 'behind' },
    { who: 'you', say: 'Update the stack rebases S4 and everything above it on the new S3, in order.', screen: stackPage({ next: next('you', 'Next: you, update the stack · S4 is behind S3', 'S4 to S7 build on S3', btn('Update the stack', { p: 1, h: 'restack' })) }), point: 'restack', click: true },
    { who: 'app', say: 'The update runs in the background. Activity shows it next to everything else that is running, with its machine and time.', screen: app({ nav: 'activity', running: true, main: title('Activity', '', btn('Pause all', { ghost: 1 })) + stats([['Running', '2'], ['Queued', '1'], ['Autopilot runs · of 60', '24'], ['Cost · of $40', '$15']]) + label('Now') + group([{ dot: 'bl', title: 'Update the stack · ANCR-5737', desc: 'dev-vm · 1 min · rebasing S4 of S4 to S7 · writes code', right: btn('Watch', { p: 1 }), h: 'run' }, { dot: 'bl', title: 'Investigate · SCOUT-4X', desc: 'anchor-mac · 4 min · read-only', right: btn('Open') }]) + label('Watching') + group([{ dot: 'g', title: 'Merge queue', desc: 'last tick 20 s ago · next in 40 s · #14736 checks running' }]) }), point: 'run' },
    { who: 'app', say: 'Done: S4 to S7 are up to date, pushed, and the timeline says so. Next goes back to you: approve S3.', screen: stackPage({ restacked: 1, next: prNext('S3 is fully reviewed'), tl: [{ tone: 'g', text: 'Stack updated · S4 to S7 rebased on S3 · 4 PRs pushed' }] }), point: 'tl' },
    { who: 'you', say: 'On #14737 every step is viewed. Approving and merging is one split button. The arrow holds the other choice.', screen: X.pr({ steps: viewedSteps, state: approveBar(), readLine: 'You read 152 of 412 lines · 260 mechanical folded' }), point: 'caret', click: true },
    { who: 'see', say: 'Approve only approves and leaves the PR out of the queue. Most of the time you want both, so it is the default.', screen: X.pr({ steps: viewedSteps, state: approveBar(), readLine: 'You read 152 of 412 lines · 260 mechanical folded', overlay: menu }), point: 'm-only' },
    { who: 'you', say: 'You press Approve and merge when ready. Merges only ever go through the queue, after your approval.', screen: X.pr({ steps: viewedSteps, state: approveBar(), readLine: 'You read 152 of 412 lines · 260 mechanical folded' }), point: 'approve', click: true },
    { who: 'app', say: 'The bar says Merging, with a queue note: it waits behind #14736 while checks run. You can move on.', note: 'Stop merging takes it out of the queue and keeps your approval. Unapprove is a separate action.', screen: X.pr({ steps: viewedSteps, state: mergingBar, readLine: 'Approved by you · in the merge queue' }), point: 'stopmerge' },
    { who: 'app', say: 'The queue merges #14736, then #14737. Nobody pressed merge: it happened because you approved.', screen: X.pr({ steps: viewedSteps, state: stateBar('g', 'Merged', 'by the merge queue at 10:42 · check on demo starts by itself', btn('Next: #14738', { p: 1, h: 'nextpr' }), 'state'), readLine: 'Merged' }), point: 'state' },
    { who: 'see', say: 'Back on the item the counts moved: Ship is empty, Verify has 2, S1 is done. The timeline logs each merge.', screen: stackPage({ restacked: 1, after: 1, counts: { Review: 4, Verify: 2 }, next: next('app', 'Next by itself: check S2 and S3 on demo', '+1 for you: review S4 #14738', btn('Review S4', { p: 1 })), tl: [{ tone: 'g', text: '#14736 and #14737 merged by the queue · 10:31, 10:42 · S1 checked on demo' }] }), point: 'tl' },
  ],
})

/* ---------- gallery pages ---------- */
window.PAGES.push(
  { name: 'Work', desc: 'Browse and start everything. Filters replace six pages; each row shows its kind, stage and who moves next.', screen: work() },
  { name: 'New…', desc: 'One sheet for every kind of work: Feature, Bug, Task or Idea. Paste a ticket or pick from Tickets for you.', screen: work({ overlay: newSheet({ ticket: 'ANCR-9301', picked: 1 }) }) },
  { name: 'Decision cards', desc: 'Each open point is a card with a recommended answer and room for your own. Write answers sends them all.', screen: item({ cur: 1, next: next('you', 'Next: you, answer 3 decision cards', '1 answered · 2 open', btn('Write answers', { p: 1 })), body: dcard({ ...CARD1, on: 0, h: '' }) + dcard({ ...CARD2, on: 'own', own: 'Yes, but only from the Overdue filter', h: '' }), chat: false }) },
)
}
