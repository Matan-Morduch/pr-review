// npm run video -- <flow id> [voice] : seeds a sandbox, walks one flow of How to use, and writes <flow id>.mp4 and .srt.
// The spoken text is the text of that flow in src/help/howToUse.ts, so the two never differ. See README.md here.
import fs from 'node:fs'
import { execFileSync as run } from 'node:child_process'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { FLOWS } from '../../src/help/howToUse.ts'
import { startBox } from './box.mjs'
const name = process.argv[2]; const flow = FLOWS.find((one) => one.id === name)
if (!flow) throw new Error(`Name one of: ${FLOWS.map((one) => one.id).join(', ')}`)
const script = (await import(`./flows/${name}.mjs`)).default
if (script.steps.length !== flow.steps.length) throw new Error(`${name}: How to use has ${flow.steps.length} steps, the script has ${script.steps.length}`)
const sc = { ...script, title: flow.title, beats: flow.steps.map((say, i) => ({ say, ...script.steps[i] })) }
const OUT = path.resolve(process.env.VIDEO_OUT ?? 'tools/videos/out'); fs.mkdirSync(OUT, { recursive: true })
const T = path.join(OUT, `t-${name}`); fs.rmSync(T, { recursive: true, force: true }); fs.mkdirSync(T + '/f', { recursive: true })
const voice = process.argv[3] ?? 'af_heart', K = process.env.VIDEO_VOICE_DIR ? path.resolve(process.env.VIDEO_VOICE_DIR) + '/' : ''
if (!K) throw new Error('Set VIDEO_VOICE_DIR to the folder of the voice. See tools/videos/README.md')
fs.writeFileSync(`${T}/say.json`, JSON.stringify(sc.beats.map((b, i) => ({ text: b.speak ?? b.say, voice, speed: 0.98, out: `${T}/${i}.wav` }))))
run(K + 'v/bin/python', [path.join(import.meta.dirname, 'say.py'), `${T}/say.json`], { cwd: K })
sc.beats.forEach((b, i) => { b.len = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', `${T}/${i}.wav`])) * 1000 })
const { stop, base: BASE, dir: DIR } = await startBox(sc.prepare)
const browser = await chromium.launch({ headless: true })
try {
  const W = 1280, H = 640
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, colorScheme: 'dark' })
  const page = await ctx.newPage(); page.setDefaultTimeout(15000)
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort())
  // captions
  const cap = await ctx.newPage(); await cap.setViewportSize({ width: 1280, height: 80 })
  for (const [i, b] of sc.beats.entries()) { await cap.setContent(`<body style="margin:0;height:80px;background:#000;color:#fff;font:600 20px/1.35 -apple-system,sans-serif;display:grid;place-items:center;text-align:center;padding:0 70px;box-sizing:border-box"><span>${b.say}</span>`); await cap.screenshot({ path: `${T}/${i}.png` }) }
  await cap.setViewportSize({ width: 1280, height: 720 }); await cap.setContent(`<body style="margin:0;height:720px;background:#1c1c1e;color:#f5f5f7;font-family:-apple-system,sans-serif;display:grid;place-content:center;text-align:center"><div style="font-size:22px;color:#aeaeb2;margin-bottom:14px">Software Factory</div><div style="font-size:58px;font-weight:700;letter-spacing:-.02em">${sc.title}</div>`); await cap.screenshot({ path: `${T}/title.png` }); await cap.close()
  await page.goto(BASE + sc.start); await page.waitForTimeout(3000)
  let pos = [640, 420]
  const cursor = () => page.evaluate(([x, y]) => { let c = document.getElementById('rec-cur'); if (!c) { c = document.createElement('div'); c.id = 'rec-cur'; c.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;width:26px;height:26px;margin:-3px 0 0 -4px;transition:left .55s ease,top .55s ease'; c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11-7 1-4 7z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>'; c.style.left = x + 'px'; c.style.top = y + 'px'; document.body.append(c) } }, pos)
  const wait = (ms) => page.waitForTimeout(ms)
  const to = async (loc) => { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); pos = [b.x + Math.min(b.width / 2, 260), b.y + b.height / 2]; await cursor(); await page.evaluate(([x, y]) => { const c = document.getElementById('rec-cur'); c.getBoundingClientRect(); c.style.left = x + 'px'; c.style.top = y + 'px' }, pos); await wait(650) }
  const click = async (loc) => { await to(loc); await page.evaluate(([x, y]) => { const r = document.createElement('div'); r.style.cssText = `position:fixed;z-index:2147483646;pointer-events:none;left:${x - 20}px;top:${y - 20}px;width:40px;height:40px;border-radius:50%;border:3px solid #ffb340;box-sizing:border-box`; document.body.append(r); setTimeout(() => r.remove(), 450) }, pos); await loc.click(); await cursor() }
  const cams = []
  const zoom = (z = 1, box = null) => cams.push([Date.now(), z, box ? box.x + box.width / 2 : W / 2, box ? box.y + box.height / 2 : H / 2])
  const place = async (loc, y = 150) => { await loc.evaluate((e, top) => { const r = e.getBoundingClientRect(); let p = e.parentElement; while (p && !(p.scrollHeight > p.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement; (p ?? document.scrollingElement).scrollBy({ top: r.top - top, behavior: 'smooth' }) }, y); await wait(700); await cursor() }
  const area = async (loc, pad = 0) => { const b = await loc.boundingBox(); return { x: b.x - pad, y: b.y - pad, width: b.width + 2 * pad, height: b.height + 2 * pad } }
  const calm = () => page.evaluate(() => { const hide = document.getElementById('rec-calm') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'rec-calm' })); hide.textContent = '.sf-toast,.toast{animation:rec-out 0s 1.4s forwards!important}@keyframes rec-out{to{visibility:hidden}}' })
  await calm(); page.on('load', () => calm().catch(() => {}))
  const type = async (text) => { for (const ch of text) { await page.keyboard.type(ch); await wait(26) } }
  await cursor()
  const cdp = await ctx.newCDPSession(page); const frames = []
  cdp.on('Page.screencastFrame', ({ data, sessionId }) => { const f = `${T}/f/${frames.length}.jpg`; fs.writeFileSync(f, Buffer.from(data, 'base64')); frames.push([Date.now(), f]); cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {}) })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 2560, maxHeight: 1280 }); await wait(400)
  const t0 = Date.now(); const marks = []
  for (const b of sc.beats) { const at = Date.now(); marks.push(at - t0); await b.do?.({ page, wait, to, click, type, zoom, place, area, base: BASE, dir: DIR }); await cursor(); const left = b.len + 550 - (Date.now() - at); if (left > 0) await wait(left) }
  const end = Date.now() - t0; await cdp.send('Page.stopScreencast')
  const use = frames.filter(([t]) => t < t0 + end); const first = use.findLastIndex(([t]) => t <= t0); const list = use.slice(Math.max(first, 0))
  fs.writeFileSync(`${T}/f.txt`, list.map(([t, f], i) => `file '${f.replace(T + '/', '')}'\nduration ${(((list[i + 1]?.[0] ?? t0 + end) - Math.max(t, t0)) / 1000).toFixed(3)}`).join('\n') + `\nfile '${list.at(-1)[1].replace(T + '/', '')}'\n`)
  const ks = [[0, 1, W / 2, H / 2], ...cams.map(([t, z, x, y]) => [(t - t0) / 1000, z, x, y])], D = 0.7
  // eased from one camera position to the next
  const track = (k) => ks.slice(1).reduce((acc, key, i) => { const prev = ks[i][k], t = key[0].toFixed(3), u = `clip((it-${t})/${D},0,1)`; return `${acc}+(${(key[k] - prev).toFixed(3)})*${u}*${u}*(3-2*${u})` }, String(ks[0][k]))
  const S = 2.2, n = sc.beats.length, caps = sc.beats.map((_, i) => ['-loop', '1', '-t', String((end) / 1000), '-i', `${T}/${i}.png`]).flat(), aud = sc.beats.map((_, i) => ['-i', `${T}/${i}.wav`]).flat()
  let v = `[0:v]fps=30,scale=2560:1280,zoompan=z='${track(1)}':x='clip(${2}*(${track(2)})-iw/zoom/2,0,iw-iw/zoom)':y='clip(${2}*(${track(3)})-ih/zoom/2,0,ih-ih/zoom)':d=1:s=1920x960:fps=30,format=yuv420p,pad=1920:1080:0:0:black[b0]`
  sc.beats.forEach((_, i) => { v += `;[${i + 1}:v]scale=1920:120[c${i}];[b${i}][c${i}]overlay=0:960:enable='between(t,${marks[i] / 1000},${(marks[i + 1] ?? end) / 1000})'[b${i + 1}]` })
  v += `;[${2 * n + 1}:v]scale=1920:1080,fps=30,format=yuv420p,setsar=1[ti];[b${n}]format=yuv420p,setsar=1[m];[ti][m]concat=n=2:v=1[out]`
  const a = sc.beats.map((_, i) => `[${n + 1 + i}:a]adelay=${Math.round(marks[i] + S * 1000 + 200)}:all=1[a${i}]`).join(';') + ';' + sc.beats.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${n}:normalize=0,loudnorm=I=-16:TP=-1.5[aud]`
  run('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', `${T}/f.txt`, ...caps, ...aud, '-loop', '1', '-t', String(S), '-i', `${T}/title.png`, '-filter_complex', v + ';' + a, '-map', '[out]', '-map', '[aud]', '-c:v', 'libx264', '-crf', '20', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-movflags', '+faststart', '-t', String(S + end / 1000 + .3), `${OUT}/${name}.mp4`], { stdio: 'inherit' })
  const stamp = (ms) => new Date(ms + S * 1000).toISOString().slice(11, 23).replace('.', ',')
  fs.writeFileSync(`${OUT}/${name}.srt`, sc.beats.map((b, i) => `${i + 1}\n${stamp(marks[i])} --> ${stamp(marks[i + 1] ?? end)}\n${b.say}\n`).join('\n'))
  console.log(name, ((end + S * 1000) / 1000).toFixed(1) + 's', (fs.statSync(`${OUT}/${name}.mp4`).size / 1e6).toFixed(1) + ' MB', frames.length, 'frames', marks.map((m) => (m / 1000).toFixed(1)).join(' '))
} finally { await browser.close(); stop() }
