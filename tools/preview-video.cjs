// The videos of a preview test: a Playwright spec on the test's machine walks the pages, this records them with a spoken text and captions.
// The app puts this file on the machine (~/.pr-review/preview-video.cjs) before the run. "node preview-video.cjs setup" gets the voice, once per machine.
// It needs nothing from npm: the spec gives it a Playwright page.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFile, execFileSync } = require('node:child_process')
const { promisify } = require('node:util')
const run = promisify(execFile)

const VOICE_DIR = process.env.PR_REVIEW_VOICE_DIR || path.join(os.homedir(), '.pr-review', 'voice')
const PYTHON = path.join(VOICE_DIR, 'v', 'bin', 'python')
const RELEASE = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/'
const MODELS = [
  { file: 'kokoro.onnx', from: 'kokoro-v1.0.onnx', sha256: '7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5' },
  { file: 'voices.bin', from: 'voices-v1.0.bin', sha256: 'bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d' },
]
const PACKAGES = ['kokoro-onnx==0.7.0', 'soundfile==0.14.0', 'imageio-ffmpeg']
const SAY = `import sys,json,soundfile as sf
from kokoro_onnx import Kokoro
k=Kokoro('kokoro.onnx','voices.bin')
out=[]
for j in json.load(open(sys.argv[1])):
    a,r=k.create(j['text'],voice='af_heart',speed=0.98,lang='en-us');sf.write(j['out'],a,r);out.append(1000*len(a)/r)
print('@@'+json.dumps(out))
`

const W = 1280
const H = 720
const TITLE_MS = 2200
const MAX_SAY = 220
const MAX_BYTES = 24e6

const hashOf = (file) =>
  new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    fs.createReadStream(file).on('data', (part) => hash.update(part)).on('end', () => resolve(hash.digest('hex'))).on('error', reject)
  })

const hasVoice = () => fs.existsSync(path.join(VOICE_DIR, 'ready')) && fs.existsSync(PYTHON)

const setup = async () => {
  if (hasVoice()) return { voice: true, added: false }
  fs.mkdirSync(VOICE_DIR, { recursive: true })
  if (!fs.existsSync(PYTHON)) await run('python3', ['-m', 'venv', path.join(VOICE_DIR, 'v')])
  await run(PYTHON, ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', ...PACKAGES], { maxBuffer: 1e8 })
  for (const model of MODELS) {
    const target = path.join(VOICE_DIR, model.file)
    if (fs.existsSync(target) && (await hashOf(target)) === model.sha256) continue
    const answer = await fetch(RELEASE + model.from)
    if (!answer.ok) throw new Error(`the voice could not be downloaded (${answer.status})`)
    const part = `${target}.${process.pid}.part`
    fs.writeFileSync(part, Buffer.from(await answer.arrayBuffer()))
    if ((await hashOf(part)) !== model.sha256) {
      fs.rmSync(part, { force: true })
      throw new Error(`the downloaded ${model.file} is not the expected file`)
    }
    fs.renameSync(part, target)
  }
  fs.writeFileSync(path.join(VOICE_DIR, 'ready'), '')
  return { voice: true, added: true }
}

const ffmpegPath = () => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
    return 'ffmpeg'
  } catch {}
  try {
    return execFileSync(PYTHON, ['-c', 'import imageio_ffmpeg as f;print(f.get_ffmpeg_exe())'], { encoding: 'utf8' }).trim()
  } catch {
    throw new Error('ffmpeg is not on this machine, so no video can be made')
  }
}

const speak = async (beats, dir) => {
  const silent = () => beats.map((beat) => 900 + 380 * beat.say.split(/\s+/).length)
  if (!hasVoice()) return { voice: false, lengths: silent() }
  fs.writeFileSync(path.join(dir, 'say.py'), SAY)
  fs.writeFileSync(path.join(dir, 'say.json'), JSON.stringify(beats.map((beat, at) => ({ text: beat.speak || beat.say, out: path.join(dir, `${at}.wav`) }))))
  const { stdout } = await run(PYTHON, [path.join(dir, 'say.py'), path.join(dir, 'say.json')], { cwd: VOICE_DIR, maxBuffer: 1e8 })
  return { voice: true, lengths: JSON.parse(stdout.slice(stdout.lastIndexOf('@@') + 2)) }
}

// Where each moment of the recording lands in the video: a step that waited long for a page is played faster, at most four times.
const retime = (beats) => {
  let at = 0
  const pieces = beats.map(({ start, end, voice }) => {
    const raw = end - start
    const length = raw <= voice + 1500 ? raw : Math.max(voice + 700, raw / 4)
    const piece = { start, end, at, length }
    at += length
    return piece
  })
  const map = (time) => {
    const piece = pieces.findLast((one) => time >= one.start) ?? pieces[0]
    const part = Math.min(1, Math.max(0, (time - piece.start) / Math.max(1, piece.end - piece.start)))
    return piece.at + part * piece.length
  }
  return { marks: pieces.map((piece) => piece.at), total: at, map }
}

const problemsOf = ({ out, title, beats, page }) => {
  if (!page) return 'give the Playwright page'
  if (!/\.mp4$/.test(out || '')) return 'out must be the path of an .mp4 file'
  if (!title) return 'give a title'
  if (!Array.isArray(beats) || beats.length === 0) return 'give the beats'
  const long = beats.findIndex((beat) => !beat.say || beat.say.length > MAX_SAY)
  return long >= 0 ? `beat ${long + 1} needs a "say" of at most ${MAX_SAY} characters` : null
}

const escape = (text) => String(text).replace(/[&<>]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[sign])
const FONT = "-apple-system,'Segoe UI',Roboto,Ubuntu,'DejaVu Sans',sans-serif"
const chipOf = (flag) => (flag ? { text: flag.on ? 'FLAG ON' : 'FLAG OFF', colour: flag.on ? '#30d158' : '#ff9f0a' } : null)
const captionHtml = (say, flag) => {
  const chip = chipOf(flag)
  return `<body style="margin:0;height:80px;background:#000;color:#fff;font:600 20px/1.3 ${FONT};display:flex;align-items:center;gap:20px;padding:0 24px;box-sizing:border-box">${chip ? `<b style="flex:none;font-size:13px;letter-spacing:.04em;color:#000;background:${chip.colour};border-radius:6px;padding:4px 8px">${chip.text}</b>` : ''}<span style="flex:1;text-align:center">${escape(say)}</span>`
}
const titleHtml = (title, subtitle, flag) => {
  const chip = chipOf(flag)
  return `<body style="margin:0;height:800px;background:#1c1c1e;color:#f5f5f7;font-family:${FONT};display:grid;place-content:center;text-align:center;padding:0 90px;box-sizing:border-box">${chip ? `<div style="font-size:20px;font-weight:700;letter-spacing:.06em;color:${chip.colour};margin-bottom:16px">${chip.text}</div>` : ''}<div style="font-size:50px;font-weight:700;letter-spacing:-.02em">${escape(title)}</div>${subtitle ? `<div style="font-size:22px;color:#aeaeb2;margin-top:16px">${escape(subtitle)}</div>` : ''}`
}

// Turns a frontend flag on or off in this browser only: the app's own answer about its flags is changed on the way in. Nobody else on demo sees it.
const setFlag = async (context, key, on) => {
  const flag = { key, on, served: 0 }
  await context.route(/\/feature-flags\/fe/, async (route) => {
    const response = await route.fetch()
    const json = await response.json().catch(() => null)
    if (!json || typeof json !== 'object') return route.fulfill({ response })
    flag.served += 1
    return route.fulfill({ response, json: { ...json, [key]: on } })
  })
  return flag
}

const pointerAt = (page, from, to) =>
  page.evaluate(
    ([start, end]) => {
      let pointer = document.getElementById('pv-pointer')
      if (!pointer) {
        pointer = document.createElement('div')
        pointer.id = 'pv-pointer'
        pointer.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;width:26px;height:26px;margin:-3px 0 0 -4px;transition:left .55s ease,top .55s ease;left:${start[0]}px;top:${start[1]}px`
        pointer.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11-7 1-4 7z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>'
        document.body.append(pointer)
        pointer.getBoundingClientRect()
      }
      pointer.style.left = `${end[0]}px`
      pointer.style.top = `${end[1]}px`
    },
    [from, to],
  )

const ring = (page, at) =>
  page.evaluate(([x, y]) => {
    const mark = document.createElement('div')
    mark.style.cssText = `position:fixed;z-index:2147483646;pointer-events:none;left:${x - 20}px;top:${y - 20}px;width:40px;height:40px;border-radius:50%;border:3px solid #ff9f0a;box-sizing:border-box`
    document.body.append(mark)
    setTimeout(() => mark.remove(), 450)
  }, at)

const tell = async (story) => {
  const wrong = problemsOf(story)
  if (wrong) throw new Error(`preview-video: ${wrong}`)
  const { out, title, subtitle = '', flag = null, beats } = story
  const ffmpeg = ffmpegPath()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-video-'))
  try {
    fs.mkdirSync(path.join(dir, 'f'))
    fs.mkdirSync(path.dirname(out), { recursive: true })
    const { voice, lengths } = await speak(beats, dir)
    const drawing = await story.page.context().browser().newContext({ viewport: { width: W, height: 80 }, deviceScaleFactor: 1.5 })
    const paper = await drawing.newPage()
    for (const [at, beat] of beats.entries()) {
      await paper.setContent(captionHtml(beat.say, flag))
      await paper.screenshot({ path: path.join(dir, `${at}.png`) })
    }
    await paper.setViewportSize({ width: W, height: H + 80 })
    await paper.setContent(titleHtml(title, subtitle, flag))
    await paper.screenshot({ path: path.join(dir, 'title.png') })
    await drawing.close()

    const frames = []
    const cameras = []
    const sessions = new Map()
    const pointers = new Map()
    let showing = null
    const show = async (page) => {
      if (showing === page) return
      if (showing) await sessions.get(showing).send('Page.stopScreencast')
      showing = page
      await page.setViewportSize({ width: W, height: H })
      await page.bringToFront()
      if (!sessions.has(page)) {
        const cdp = await page.context().newCDPSession(page)
        sessions.set(page, cdp)
        pointers.set(page, [W / 2, H / 2])
        cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
          const file = `f/${frames.length}.jpg`
          fs.writeFileSync(path.join(dir, file), Buffer.from(data, 'base64'))
          frames.push([Date.now(), file])
          cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
        })
      }
      await pointerAt(page, pointers.get(page), pointers.get(page))
      await sessions.get(page).send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 2 * W, maxHeight: 2 * H })
      cameras.push([Date.now(), 1, W / 2, H / 2])
    }
    const helpers = (page) => {
      const wait = (ms) => page.waitForTimeout(ms)
      const to = async (locator) => {
        await locator.scrollIntoViewIfNeeded()
        const box = await locator.boundingBox()
        if (!box) throw new Error('preview-video: the thing to point at is not on the page')
        const before = pointers.get(page)
        const next = [box.x + Math.min(box.width / 2, 260), box.y + box.height / 2]
        pointers.set(page, next)
        await pointerAt(page, before, next)
        await wait(650)
      }
      const click = async (locator) => {
        await to(locator)
        await ring(page, pointers.get(page))
        await locator.click()
      }
      const type = async (locator, text) => {
        await click(locator)
        await locator.pressSequentially(text, { delay: 30 })
      }
      const zoom = async (locator, by = 1.5) => {
        const box = locator ? await locator.boundingBox() : null
        cameras.push(box ? [Date.now(), by, box.x + box.width / 2, box.y + box.height / 2] : [Date.now(), 1, W / 2, H / 2])
      }
      return { page, wait, to, click, type, zoom }
    }

    const spoken = []
    for (const [at, beat] of beats.entries()) {
      const page = beat.page || story.page
      await show(page)
      const start = Date.now()
      try {
        await beat.do?.(helpers(page))
      } catch (error) {
        error.message = `Beat ${at + 1} ("${beat.say}"): ${error.message}`
        throw error
      }
      await pointerAt(page, pointers.get(page), pointers.get(page)).catch(() => {})
      // The end of a step stays on screen for a moment, also when the step was slow.
      await page.waitForTimeout(Math.max(600, lengths[at] + 550 - (Date.now() - start)))
      spoken.push({ start, end: Date.now(), voice: lengths[at] })
    }
    await sessions.get(showing).send('Page.stopScreencast')
    if (flag && flag.served === 0) throw new Error(`preview-video: the page never asked for its flags after ${flag.key} was set, so this does not show it ${flag.on ? 'on' : 'off'}. Set the flag before you sign in or load the page`)
    if (frames.length === 0) throw new Error('preview-video: nothing was recorded')

    for (let at = 1; at < spoken.length; at++) spoken[at - 1].end = spoken[at].start
    const time = retime(spoken)
    const first = Math.max(0, frames.findLastIndex(([when]) => when <= spoken[0].start))
    const list = frames.slice(first)
    const placed = list.map(([when, file], at) => [at === 0 ? 0 : time.map(when), file])
    const lines = placed.flatMap(([when, file], at) => [`file '${file}'`, `duration ${(Math.max(0, (placed[at + 1]?.[0] ?? time.total) - when) / 1000).toFixed(4)}`])
    fs.writeFileSync(path.join(dir, 'f.txt'), [...lines, `file '${placed.at(-1)[1]}'`].join('\n'))

    // Eased from one camera position to the next.
    const keys = [[0, 1, W / 2, H / 2], ...cameras.map(([when, zoom, x, y]) => [time.map(when) / 1000, zoom, x, y])]
    const track = (field) =>
      keys.slice(1).reduce((all, key, at) => {
        const step = key[field] - keys[at][field]
        if (step === 0) return all
        const part = `clip((it-${key[0].toFixed(3)})/0.7,0,1)`
        return `${all}+(${step.toFixed(3)})*${part}*${part}*(3-2*${part})`
      }, String(keys[0][field]))
    const n = beats.length
    const seconds = time.total / 1000
    let filter = `[0:v]fps=30,scale=${2 * W}:${2 * H}:force_original_aspect_ratio=decrease,pad=${2 * W}:${2 * H}:-1:-1,setsar=1,zoompan=z='${track(1)}':x='clip(2*(${track(2)})-iw/zoom/2,0,iw-iw/zoom)':y='clip(2*(${track(3)})-ih/zoom/2,0,ih-ih/zoom)':d=1:s=1920x1080:fps=30,format=yuv420p,pad=1920:1200:0:0:black[b0]`
    beats.forEach((_, at) => {
      filter += `;[${at + 1}:v]scale=1920:120[c${at}];[b${at}][c${at}]overlay=0:1080:enable='between(t,${time.marks[at] / 1000},${(time.marks[at + 1] ?? time.total + 1000) / 1000})'[b${at + 1}]`
    })
    filter += `;[${n + 1}:v]scale=1920:1200,fps=30,format=yuv420p,setsar=1[title];[b${n}]format=yuv420p,setsar=1[main];[title][main]concat=n=2:v=1[out]`
    if (voice) filter += `;${beats.map((_, at) => `[${n + 2 + at}:a]adelay=${Math.round(time.marks[at] + TITLE_MS + 200)}:all=1[a${at}]`).join(';')};${beats.map((_, at) => `[a${at}]`).join('')}amix=inputs=${n}:normalize=0,loudnorm=I=-16:TP=-1.5[aud]`
    const make = (crf) =>
      run(
        ffmpeg,
        ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', 'f.txt', ...beats.flatMap((_, at) => ['-loop', '1', '-t', String(seconds + 1), '-i', `${at}.png`]), '-loop', '1', '-t', String(TITLE_MS / 1000), '-i', 'title.png', ...(voice ? beats.flatMap((_, at) => ['-i', `${at}.wav`]) : []), '-filter_complex', filter, '-map', '[out]', ...(voice ? ['-map', '[aud]', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000'] : []), '-c:v', 'libx264', '-crf', String(crf), '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-t', String(TITLE_MS / 1000 + seconds + 0.3), path.resolve(out)],
        { cwd: dir, maxBuffer: 1e8 },
      )
    await make(22)
    if (fs.statSync(out).size > MAX_BYTES) await make(30)
    const bytes = fs.statSync(out).size
    if (bytes > MAX_BYTES) throw new Error('preview-video: the video is too big. Tell the story in fewer beats')
    const made = { file: path.basename(out), seconds: Math.round(TITLE_MS / 1000 + seconds), megabytes: Number((bytes / 1e6).toFixed(1)), voice }
    console.log(`preview-video: ${JSON.stringify(made)}`)
    return made
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

module.exports = { tell, setFlag, setup, hasVoice, retime, problemsOf }

if (require.main === module) {
  if (process.argv[2] !== 'setup') {
    console.error('Use: node preview-video.cjs setup')
    process.exit(1)
  }
  setup().then(
    (made) => console.log(JSON.stringify(made)),
    (error) => {
      console.error(String((error && error.stderr) || (error && error.message) || error).slice(-600))
      process.exit(1)
    },
  )
}
