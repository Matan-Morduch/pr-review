// How fast each page shows its content with the large data set. Build first: npx vite build
// Usage: node e2e/speed.mjs [--later] [--only name,name]   Port: E2E_PORT (5424). With E2E_URL it measures that server instead.
//   cold   a new browser, as after opening the app
//   warm   a click inside the app
//   later  --later: a new browser after a minute, when the app reads GitHub and Linear again
// GitHub and Linear answer after E2E_DELAY_MS (300), as the real ones do. It fails when a page needs more than a second.
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const LIMIT_MS = Number(process.env.E2E_LIMIT_MS ?? 1000)
const API_MS = 200
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const port = Number(process.env.E2E_PORT ?? 5424)
if (port === 5199) throw new Error('5199 is the live app')
const later = process.argv.includes('--later')
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null

let server = null
let folder = process.env.E2E_SANDBOX ?? null
const started = Date.now()
if (!process.env.E2E_URL) {
  folder = path.join(mkdtempSync(path.join(tmpdir(), 'speed-')), 'scale')
  if (spawnSync(process.execPath, ['sandbox/scale.mjs', folder], { cwd: root, stdio: 'inherit' }).status !== 0) process.exit(1)
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, PR_REVIEW_SANDBOX: folder, PR_REVIEW_DATA_DIR: path.join(folder, 'data'), PR_REVIEW_PORT: String(port), PR_REVIEW_SANDBOX_DELAY_MS: process.env.E2E_DELAY_MS ?? '300' } })
  process.env.E2E_URL = `http://127.0.0.1:${port}`
}
// Also when this script fails half way.
process.on('exit', () => server?.kill())
const { BASE, open } = await import('./browser.mjs')
const get = (address) => fetch(`${BASE}/api${address}`).then((answer) => answer.json())
for (let tries = 0; (await get('/sandbox').catch(() => null))?.sandbox !== true; tries += 1) {
  if (tries > 100) throw new Error(`${BASE} did not start`)
  await new Promise((resolve) => setTimeout(resolve, 100))
}
const upAt = Date.now()
const { projects } = await get('/hub')
const { items } = await get('/items')
console.log(`The first read of every project took ${Date.now() - upAt} ms after the start (GitHub and Linear are asked)`)

const largest = [...projects].sort((left, right) => right.prs.length - left.prs.length)[0]
const bug = items.find((item) => item.kind === 'bug' && item.ticket && item.project)
const idea = items.find((item) => item.kind === 'idea')
const reviewed = folder
  ? readdirSync(path.join(folder, 'data')).flatMap((name) => {
      const number = Number(/__(\d+)\.review\.json$/.exec(name)?.[1])
      const pr = projects.flatMap((project) => project.prs).find((entry) => entry.number === number && entry.state === 'open')
      return pr ? [{ pr, sections: JSON.parse(readFileSync(path.join(folder, 'data', name), 'utf8')).cycles.at(-1)?.sections?.length ?? 0 }] : []
    })
  : []
const largePr = reviewed.sort((left, right) => right.sections - left.sections)[0]?.pr ?? largest.prs.at(-1)
const prAt = (pr, tab = '') => `/?pr=${encodeURIComponent(`${pr.repo}#${pr.number}`)}${tab}`
// The app leaves out the ticket and the number of the slice.
const bare = (title) => title.replace(/^S\d+ /, '').replace(/\s*\[[A-Z]+-\d+\]$/, '')

// name: [address, what has to be on the page, how many of it, words that have to be there too]
const PAGES = {
  inbox: ['/?at=inbox', '.sf-main .sf-row', 20],
  'work items': ['/?at=work&view=items', '.sf-main .sf-row', 20],
  'work projects': ['/?at=work&view=projects', '.sf-main .sf-row', 20],
  'work pull requests': ['/?at=work&view=pulls', '.sf-main a[href*="pr="]', 20],
  'work tickets': ['/?at=work&view=tickets', '.sf-main .sf-row', 5],
  'activity now': ['/?at=activity&view=now', '.sf-main .sf-row', 5],
  'activity merging': ['/?at=activity&view=merging', '.sf-main .sf-row', 3],
  'activity waiting': ['/?at=activity&view=waiting', '.sf-main .sf-empty, .sf-main .sf-row', 1],
  'activity watching': ['/?at=activity&view=watching', '.sf-main .sf-row', 5],
  'activity machines': ['/?at=activity&view=machines', '.sf-main .sf-row', 3],
  'activity log': ['/?at=activity&view=log', '.sf-main .sf-row', 20],
  'activity week': ['/?at=activity&view=week', '.sf-main .sf-stat', 3],
  settings: ['/?at=settings', '.sf-main h2, .sf-main label', 2],
  'settings projects': ['/?at=settings&section=projects', '.sf-main', 1, largest.title.slice(0, 25)],
  [`project with ${largest.prs.length} PRs`]: [`/?item=feature:${largest.ticket}`, '.sf-main .sf-row', 10, largest.title.slice(0, 25)],
  bug: [`/?item=${bug.id}`, '.sf-main', 1, bug.title],
  idea: [`/?item=${idea.id}`, '.sf-main', 1, idea.title],
  'large PR': [prAt(largePr), '.section-head', 1, bare(largePr.title).slice(0, 40)],
  'large PR, files': [prAt(largePr, '&tab=changes&view=files'), '.file-body', 1, bare(largePr.title).slice(0, 40)],
}
const AWAY = '/?at=settings&section=general'

const slow = new Map()
const watchApi = (page, name) =>
  page.on('requestfinished', (request) => {
    const address = new URL(request.url())
    if (!address.pathname.startsWith('/api/') || address.pathname === '/api/stream') return
    const { responseStart } = request.timing()
    const key = address.pathname.slice(4)
    if (responseStart > API_MS && responseStart > (slow.get(key)?.ms ?? 0)) slow.set(key, { ms: Math.round(responseStart), page: name })
  })

const shown = (page, [, selector, count, text], since) =>
  page.evaluate(
    ([selector, count, text, since]) =>
      new Promise((resolve) => {
        const look = () => {
          const isThere = document.querySelectorAll(selector).length >= count && (!text || document.body.innerText.includes(text))
          // The next frame has it on the screen.
          if (isThere) return requestAnimationFrame(() => setTimeout(() => resolve(Math.round(performance.now() - since))))
          if (performance.now() - since > 20_000) return resolve(20_000)
          requestAnimationFrame(look)
        }
        look()
      }),
    [selector, count, text ?? '', since],
  )

const rows = []
const visit = async (name, page, how) => {
  const wanted = PAGES[name]
  if (how !== 'warm') {
    await page.goto(BASE + wanted[0], { waitUntil: 'commit' })
    return shown(page, wanted, 0)
  }
  await page.goto(BASE + AWAY)
  await page.waitForTimeout(600)
  const since = await page.evaluate((address) => {
    const link = document.createElement('a')
    link.href = address
    document.body.append(link)
    const now = performance.now()
    link.click()
    link.remove()
    return now
  }, wanted[0])
  return shown(page, wanted, since)
}
// From the click on ▸ in the sidebar to the last pull request of the largest stack, and then with the merged ones.
const openTree = async (page) => {
  const place = `.sf-side li:is([data-project="${largest.ticket}"], [data-pin*="${largest.ticket}"])`
  const toggle = async (selector, count) => {
    const button = page.locator(`${place} ${selector}`).first()
    await button.waitFor()
    if ((await button.getAttribute('aria-expanded')) === 'true') await button.click()
    const since = await page.evaluate((found) => {
      const now = performance.now()
      document.querySelector(found).click()
      return now
    }, `${place} ${selector}`)
    return shown(page, [null, `${place} .sf-tree-pr`, count], since)
  }
  const open = largest.prs.filter((pr) => pr.state === 'open').length
  const first = await toggle('.sf-side-caret', open)
  const all = open === largest.prs.length ? first : await toggle('.sf-tree-merged', largest.prs.length)
  rows.push({ name: `sidebar, open ${largest.ticket}`, warm: first }, { name: `sidebar, all ${largest.prs.length} PRs`, warm: all })
}

const browserErrors = (errors) => errors.filter((error) => !/Failed to load resource|net::ERR/.test(error))
if (server && !only) {
  // The first page after a start also waits for the first answer of every machine. It is told, not judged.
  const { page, close } = await open()
  console.log(`The first page after the start (the Inbox) took ${await visit('inbox', page, 'cold')} ms`)
  await close()
}
for (const name of Object.keys(PAGES).filter((entry) => !only || only.some((word) => entry.includes(word)))) {
  const { page, shot, errors, close } = await open()
  watchApi(page, name)
  const cold = await visit(name, page, 'cold')
  if (name === 'activity machines') console.log(`The machines told their load ${await shown(page, [null, '.sf-main .sf-row', 3, 'CPU'], 0)} ms after that page was first opened (they count for a second)`)
  await page.waitForTimeout(400)
  await shot(`speed-${name.replace(/\W+/g, '-')}`)
  const warm = await visit(name, page, 'warm')
  if (name === 'inbox') {
    await openTree(page)
    await shot('speed-sidebar')
  }
  rows.push({ name, cold, warm, errors: browserErrors(errors) })
  await close()
}
if (later)
  for (const name of ['inbox', 'work projects', Object.keys(PAGES).find((entry) => entry.startsWith('project with')), 'large PR']) {
    await new Promise((resolve) => setTimeout(resolve, 62_000))
    const { page, close } = await open()
    watchApi(page, `${name}, later`)
    rows.find((row) => row.name === name).later = await visit(name, page, 'later')
    await close()
  }

const cell = (value, width) => String(value ?? '-').padStart(width)
console.log(`\n${'page'.padEnd(26)}${cell('cold', 8)}${cell('warm', 8)}${later ? cell('later', 8) : ''}   ms until its content shows`)
let failed = 0
for (const row of rows) {
  const isSlow = [row.cold, row.warm, row.later].some((value) => value > LIMIT_MS)
  if (isSlow || row.errors?.length > 0) failed += 1
  console.log(`${row.name.padEnd(26)}${cell(row.cold, 8)}${cell(row.warm, 8)}${later ? cell(row.later, 8) : ''}   ${isSlow ? 'TOO SLOW' : 'ok'} ${(row.errors ?? []).join(' | ').slice(0, 200)}`)
}
console.log(slow.size === 0 ? `\nNo API answer took more than ${API_MS} ms.` : `\nAPI answers over ${API_MS} ms (the slowest of each):`)
for (const [address, { ms, page }] of [...slow].sort((left, right) => right[1].ms - left[1].ms)) console.log(`${cell(ms, 7)} ms  ${address}  on ${page}`)
console.log(`\nDone in ${Math.round((Date.now() - started) / 1000)} s`)
if (server) {
  const stopped = new Promise((resolve) => server.once('exit', resolve))
  server.kill()
  await stopped
  rmSync(path.dirname(folder), { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
}
process.exit(failed > 0 ? 1 : 0)
