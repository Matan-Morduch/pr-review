/* Software Factory mock UI kit. Every function returns an HTML string.
   Mark any element you want the cursor to point at with hl('key'), e.g. btn('Send', {p:1, h:'send'}).
   Native canvas size: 1040 x 640. */
{
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const hl = (k) => (k ? ` data-h="${esc(k)}"` : '')

/* atoms */
const btn = (label, o = {}) => `<span class="b${o.p ? ' p' : ''}${o.ghost ? ' g' : ''}${o.danger ? ' x' : ''}"${hl(o.h)}>${esc(label)}</span>`
const pill = (t, tone = '', h) => `<span class="pl ${tone}"${hl(h)}>${esc(t)}</span>`
const dot = (tone = '') => `<span class="dt ${tone}"></span>`
const tag = (t) => `<span class="tg ${t === 'logic' ? 'lg' : ''}">${esc(t)}</span>`
const sw = (on, h) => `<span class="sw${on ? ' on' : ''}"${hl(h)}></span>`
const chips = (list, on = 0, h) => `<div class="chs"${hl(h)}>${list.map((c, i) => `<span class="ch${i === on ? ' on' : ''}">${esc(c)}</span>`).join('')}</div>`
const tabs = (list, on = 0, h) => `<div class="tbs"${hl(h)}>${list.map((c, i) => `<span class="${i === on ? 'on' : ''}">${esc(c)}</span>`).join('')}</div>`
const title = (t, sub = '', right = '') => `<div class="hd"><h4>${esc(t)}</h4>${sub ? `<span class="mu">${esc(sub)}</span>` : ''}<span class="rt">${right}</span></div>`
const label = (t) => `<h5>${esc(t)}</h5>`
const muted = (t) => `<span class="mu">${esc(t)}</span>`

/* row: {dot, title, pill:[text,tone], desc, why, right (html), h} */
const row = (r) => `<div class="it${r.sel ? ' sel' : ''}"${hl(r.h)}>${r.dot !== undefined ? dot(r.dot) : '<span></span>'}<div><b>${esc(r.title)}</b>${r.pill ? ' ' + pill(r.pill[0], r.pill[1]) : ''}${r.desc ? `<div class="d">${esc(r.desc)}</div>` : ''}${r.why ? `<div class="why">${esc(r.why)}</div>` : ''}</div><span class="rc">${r.right ?? ''}</span></div>`
const group = (rows, h) => `<div class="grp"${hl(h)}>${rows.map(row).join('')}</div>`

/* banners and bars */
const strip = (bold, text, action = '', h) => `<div class="strip"${hl(h)}><b>${esc(bold)}</b> ${esc(text)}<span class="rt">${action}</span></div>`
const toast = (text, action = '', h) => `<div class="toast"${hl(h)}>${esc(text)} ${action}</div>`
const next = (who, text, sub, action = '', h) => `<div class="nx"${hl(h)}>${dot(who === 'you' ? 'o' : who === 'app' ? 'bl' : 'm')}<div><b>${esc(text)}</b><div class="d">${esc(sub)}</div></div><span class="rt">${action}</span></div>`
const stateBar = (tone, lab, sub, actions = '', h) => `<div class="st"${hl(h)}>${dot(tone)}<b>${esc(lab)}</b>${muted(sub)}<span class="rt">${actions}</span></div>`

/* stage track: stages = [[name, count|null]], cur = index of current, done = indexes before cur are done unless counts say otherwise */
const STAGES = ['Understand', 'Decide', 'Build', 'Review', 'Ship', 'Verify', 'Close']
const track = (cur, counts = {}, h) => `<div class="trk"${hl(h)}>${STAGES.map((s, i) => `<div class="${i < cur ? 'd' : i === cur ? 'n' : counts[s] ? 'al' : ''}"><span>${s}${counts[s] !== undefined ? ` <b>${counts[s]}</b>` : ''}</span></div>`).join('')}</div>`

/* timeline: [{tone, text, action}] */
const timeline = (items, h) => `<div class="grp tl"${hl(h)}>${items.map((t) => `<div>${dot(t.tone)}<span>${t.html ?? esc(t.text)}</span><span class="rc">${t.action ?? ''}</span></div>`).join('')}</div>`

/* chat column: msgs = [{me?, text, html?}] */
const chat = (head, msgs, composer = 'Message…', h, ch) => `<div class="cht"${hl(ch)}><div class="mu sm">${esc(head)}</div>${msgs.map((m) => `<div class="msg${m.me ? ' me' : ''}"${hl(m.h)}>${m.html ?? esc(m.text)}</div>`).join('')}<div class="cmp"${hl(h)}>${esc(composer)}<span class="rt">${btn('Ask')}</span></div></div>`

/* PR pieces */
const steps = (list, h) => `<div class="sps"${hl(h)}>${list.map((s) => `<div class="${s.v ? 'v' : ''}${s.on ? ' on' : ''}"${hl(s.h)}>${s.v ? '✓' : s.on ? '●' : '○'} ${esc(s.t)} ${s.tag ? tag(s.tag) : ''}</div>`).join('')}</div>`
const folded = (text, h) => `<div class="sps"><div class="fold"${hl(h)}>▸ ${esc(text)}</div></div>`
/* code: lines = [[kind ' '|'+'|'-', text]] , thread = html inserted after line index */
const code = (file, lines, thread = null, at = -1, right = 'Viewed, next step ⏎', h) => `<div class="cd"${hl(h)}><div class="fh"><span>${esc(file)}</span><span>${esc(right)}</span></div>${lines.map(([k, t], i) => `<div class="l ${k === '+' ? 'a' : k === '-' ? 'r' : ''}">${k === ' ' ? ' ' : k}  ${esc(t)}</div>${i === at && thread ? thread : ''}`).join('')}</div>`
const thread = (who, kind, text, composer = true, h, hAsk, hAdd) => `<div class="th"${hl(h)}><b>${esc(who)}</b> · ${esc(kind)}<div class="mu">${esc(text)}</div>${composer ? `<div class="cmp">Reply…<span class="rt">${btn('Ask', { h: hAsk })}${btn('Add to review ⌘↵', { h: hAdd })}</span></div>` : ''}</div>`
const sessionChip = (text, h) => `<span class="ch"${hl(h)}>${esc(text)} ▾</span>`

/* overlays */
const sheet = (inner, h) => `<div class="ov"><div class="sheet"${hl(h)}>${inner}</div></div>`
const palette = (query, rows, h) => `<div class="ov"><div class="pal"${hl(h)}><div class="q">${esc(query)}<span class="caret"></span></div>${rows.map(row).join('')}</div></div>`
const opt = (on, text, right = '', h) => `<div class="opt"${hl(h)}><span class="bx${on ? '' : ' off'}"></span>${esc(text)}<span class="rt">${right}</span></div>`
const radio = (list, on = 0) => `<div class="opt">${list.map((t, i) => `<span class="rd${i === on ? '' : ' off'}"></span>${esc(t)}`).join('<span style="width:12px"></span>')}</div>`
const policy = (name, sub, on, h) => `<div class="pol"${hl(h)}><div><b>${esc(name)}</b>${sub ? `<div class="d">${esc(sub)}</div>` : ''}</div><span class="seg">${['By itself', 'Ask me', 'Never'].map((s) => `<span class="${s === on ? 'on' : ''}">${s}</span>`).join('')}</span></div>`
const stat = (lab, val, h) => `<div class="stt"${hl(h)}><span class="mu">${esc(lab)}</span><b>${esc(val)}</b></div>`
const stats = (list) => `<div class="sts">${list.map(([l, v, h]) => stat(l, v, h)).join('')}</div>`
const card = (inner, h) => `<div class="crd"${hl(h)}>${inner}</div>`
const field = (lab, value, h) => `<div class="fld"${hl(h)}><span class="mu">${esc(lab)}</span><div>${esc(value)}<span class="caret"></span></div></div>`

/* window frames */
const NAV = [['inbox', 'Inbox', 'i1'], ['work', 'Work', 'i2'], ['activity', 'Activity', 'i3'], ['settings', 'Settings', 'i4']]
const PINNED = ['ANCR-5737 Ad-hoc invoice', 'ANCR-8052 Bulk create', 'ANCR-9078 QBO sync']
/* app({nav, count, running, pinnedOn, main, chat, overlay, solo}) */
const app = (o) => {
  const side = o.solo ? '' : `<div class="sb">${NAV.map(([k, l, c]) => `<a class="${o.nav === k ? 'on' : ''}"${hl('nav-' + k)}><span class="ico ${c}"></span>${l}${k === 'inbox' && o.count !== 0 ? `<span class="n bd">${o.count ?? 3}</span>` : ''}${k === 'activity' && o.running !== false ? `<span class="n spin"></span>` : ''}${k === 'activity' && o.failed ? `<span class="n red"></span>` : ''}</a>`).join('')}<h6>Pinned</h6>${o.pinned ?? PINNED.map((p, i) => `<a class="${o.pinnedOn === i ? 'on' : ''}"${hl('pin-' + i)}>${p}</a>`).join('')}<div class="sbf"${hl('pause')}>${o.paused ? '⏸ Autopilot paused' : 'Autopilot on'}</div></div>`
  const body = o.chat ? `<div class="split"><div class="mn">${o.main}</div>${o.chat}</div>` : `<div class="mn">${o.main}</div>`
  return `<div class="win${o.solo ? ' solo' : ''}"><div class="bar"><span class="lights"><i></i><i></i><i></i></span><span class="nm">Software Factory</span><span class="k"${hl('cmdk')}>⌘K  Open anything or run a command…</span></div>${side}${body}${o.overlay ?? ''}</div>`
}

/* Work header: a view switch, then filters. view 0 Items, 1 Projects, 2 Pull requests, 3 Tickets for you */
const WORK_VIEWS = ['Items', 'Projects', 'Pull requests', 'Tickets for you']
const WORK_FILTERS = ['Next: you', 'Next: app', 'Next: others', 'Features', 'Bugs', 'Tasks', 'Ideas', 'This app', 'Archived']
const workBar = (view = 0, filter = -1, h = 'filters', hp = '') => `<div class="hd" style="gap:10px"${hl(h)}><span class="seg"${hl('views')}>${WORK_VIEWS.map((t, i) => `<span class="${i === view ? 'on' : ''}"${hl(hp ? 'v-' + i : '')}>${esc(t)}</span>`).join('')}</span>${view < 2 ? `<div class="chs">${WORK_FILTERS.map((c, i) => `<span class="ch${i === filter ? ' on' : ''}"${hl(hp ? hp + i : '')}>${esc(c)}</span>`).join('')}</div>` : ''}</div>`
window.SF = { workBar, esc, hl, btn, pill, dot, tag, sw, chips, tabs, title, label, muted, row, group, strip, toast, next, stateBar, track, timeline, chat, steps, folded, code, thread, sessionChip, sheet, palette, opt, radio, policy, stat, stats, card, field, app, STAGES }
window.FLOWS = window.FLOWS || []
}
