{
const flows = (window.FLOWS || []).slice().sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
const pages = window.PAGES || []
const $ = (id) => document.getElementById(id)
const stage = $('stage'), canvas = $('canvas'), list = $('list'), who = $('who'), say = $('say'), prog = $('prog'), count = $('count'), playBtn = $('play')
const screen = document.createElement('div')
canvas.prepend(screen)
const cursor = $('cursor'), ripple = $('ripple')
canvas.append(cursor, ripple)
const WHO = { you: 'You', app: 'App, by itself', see: 'Look' }
let flow = null, idx = 0, playing = false, timer = 0, raf = 0, started = 0, dur = 0, scale = 1

const fit = () => {
  scale = Math.min(1, stage.clientWidth / 1040)
  canvas.style.transform = `scale(${scale})`
  stage.style.height = `${Math.round(640 * scale)}px`
}
const resize = new ResizeObserver(fit)
resize.observe(stage)

const renderList = () => {
  let html = '', group = null
  for (const f of flows) {
    if (f.group !== group) { group = f.group; html += `<h3>${SF.esc(group)}</h3>` }
    html += `<button data-f="${SF.esc(f.id)}" aria-current="${flow && flow.id === f.id}"><b>${SF.esc(f.title)}</b><span>${SF.esc(f.summary)} · ${f.scenes.length} steps</span></button>`
  }
  list.innerHTML = html
}

const point = (scene) => {
  if (!scene.point) { cursor.style.opacity = '0'; return }
  const el = screen.querySelector(`[data-h="${CSS.escape(scene.point)}"]`)
  if (!el) { cursor.style.opacity = '0'; return }
  const r = el.getBoundingClientRect(), c = canvas.getBoundingClientRect()
  const x = (r.left - c.left + Math.min(r.width * 0.55, r.width - 6)) / scale
  const y = (r.top - c.top + r.height * 0.6) / scale
  cursor.style.opacity = '1'
  cursor.style.transform = `translate(${x}px, ${y}px)`
  setTimeout(() => {
    el.classList.add('lit')
    if (scene.click) {
      ripple.style.left = `${x}px`; ripple.style.top = `${y}px`
      ripple.classList.remove('go'); void ripple.offsetWidth; ripple.classList.add('go')
    }
  }, 720)
}

const tick = () => {
  const p = Math.min(1, (performance.now() - started) / dur)
  const cur = prog.querySelector('i.cur')
  if (cur) cur.style.setProperty('--p', p)
  if (p < 1 && playing) raf = requestAnimationFrame(tick)
}

const show = (i) => {
  clearTimeout(timer); cancelAnimationFrame(raf)
  idx = Math.max(0, Math.min(i, flow.scenes.length - 1))
  const s = flow.scenes[idx]
  screen.innerHTML = s.screen
  who.className = `who ${s.who || 'see'}`
  who.textContent = WHO[s.who || 'see']
  say.innerHTML = `${SF.esc(s.say)}${s.note ? `<small>${SF.esc(s.note)}</small>` : ''}`
  prog.innerHTML = flow.scenes.map((_, k) => `<i data-k="${k}" class="${k < idx ? 'done' : k === idx ? 'cur' : ''}" title="Step ${k + 1}"></i>`).join('')
  count.textContent = `${idx + 1} / ${flow.scenes.length}`
  requestAnimationFrame(() => point(s))
  dur = s.dur || Math.max(3800, s.say.length * 48 + (s.note ? s.note.length * 30 : 0))
  started = performance.now()
  if (playing) {
    raf = requestAnimationFrame(tick)
    timer = setTimeout(() => {
      if (idx < flow.scenes.length - 1) show(idx + 1)
      else { setPlaying(false); playBtn.textContent = 'Replay' }
    }, dur)
  } else {
    const cur = prog.querySelector('i.cur'); if (cur) cur.style.setProperty('--p', 1)
  }
}

const setPlaying = (on) => {
  playing = on
  playBtn.textContent = on ? 'Pause' : 'Play'
  playBtn.setAttribute('aria-label', on ? 'Pause' : 'Play')
  if (on) show(idx); else { clearTimeout(timer); cancelAnimationFrame(raf) }
}

const open = (f, autoplay) => {
  flow = f; idx = 0
  renderList()
  if (f.id && !f.page) history.replaceState(null, '', `#${f.id}`)
  setPlaying(false)
  show(0)
  if (autoplay) setPlaying(true)
}

list.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-f]'); if (!b) return
  const f = flows.find((x) => x.id === b.dataset.f); if (f) open(f, true)
})
playBtn.addEventListener('click', () => {
  if (!flow) return
  if (!playing && idx === flow.scenes.length - 1) { idx = 0 }
  setPlaying(!playing)
})
$('prev').addEventListener('click', () => { if (flow) show(idx - 1) })
$('nextb').addEventListener('click', () => { if (flow) show(idx + 1) })
prog.addEventListener('click', (e) => { const k = e.target.closest('i')?.dataset.k; if (k !== undefined) show(Number(k)) })
document.addEventListener('keydown', (e) => {
  if (!flow || e.target.closest('input,textarea')) return
  if (e.key === ' ') { e.preventDefault(); playBtn.click() }
  else if (e.key === 'ArrowRight') show(idx + 1)
  else if (e.key === 'ArrowLeft') show(idx - 1)
})

const gal = $('gal')
gal.innerHTML = pages.map((p, k) => `<button data-p="${k}"><div class="th"><div class="canvas">${p.screen}</div></div><div class="tx"><b>${SF.esc(p.name)}</b><span>${SF.esc(p.desc)}</span></div></button>`).join('')
gal.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-p]'); if (!b) return
  const p = pages[Number(b.dataset.p)]
  open({ id: 'page', page: true, title: p.name, summary: '', scenes: [{ who: 'see', say: `${p.name}. ${p.desc}`, note: p.note, screen: p.screen }] }, false)
  document.getElementById('list').scrollIntoView({ behavior: 'smooth', block: 'start' })
})

const fromHash = () => flows.find((f) => f.id === location.hash.slice(1))
window.addEventListener('hashchange', () => { const f = fromHash(); if (f && f !== flow) open(f, false) })
fit()
if (flows.length) open(fromHash() || flows[0], false)
}
