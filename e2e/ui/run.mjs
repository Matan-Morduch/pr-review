// Measures every page at both widths: alignment, gaps, sizes, touch areas, contrast (e2e/ui/measure.mjs).
// Usage: npx vite build && node e2e/ui/run.mjs [name starts with...]   It starts a server with the large data set (E2E_PORT, 5450).
//        With E2E_URL it measures that server. On real data nothing is clicked and only GET goes out.
// What only one area needs is in areas/<area>.mjs: `export const extra = { 'page name': { check: options } }` and `export const states = [{ name, page, act }]`.
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const here = path.dirname(new URL(import.meta.url).pathname)
const root = path.resolve(here, '..', '..')
const port = Number(process.env.E2E_PORT ?? 5450)
if (port === 5199) throw new Error('5199 is the live app')
let server = null
if (!process.env.E2E_URL) {
  const folder = path.join(mkdtempSync(path.join(tmpdir(), 'ui-')), 'scale')
  if (spawnSync(process.execPath, ['sandbox/scale.mjs', folder], { cwd: root, stdio: 'ignore' }).status !== 0) throw new Error('no data set')
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview'], { cwd: root, stdio: 'ignore', env: { ...process.env, PR_REVIEW_SANDBOX: folder, PR_REVIEW_DATA_DIR: path.join(folder, 'data'), PR_REVIEW_PORT: String(port) } })
  process.env.E2E_URL = `http://127.0.0.1:${port}`
}
process.on('exit', () => server?.kill())
const { BASE, open } = await import('../browser.mjs')
const { failed, measure } = await import('./measure.mjs')
const { pagesOf } = await import('./pages.mjs')
for (let tries = 0; (await fetch(`${BASE}/api/sandbox`).then((answer) => answer.json(), () => null))?.sandbox !== true; tries += 1) {
  if (tries > 100) throw new Error(`${BASE} did not start`)
  await new Promise((resolve) => setTimeout(resolve, 200))
}
const wanted = process.argv.slice(2)
const is = (name) => wanted.length === 0 || wanted.some((start) => name.startsWith(start))
const areas = await Promise.all(readdirSync(path.join(here, 'areas')).filter((file) => file.endsWith('.mjs')).map((file) => import(`./areas/${file}`)))
const extra = Object.assign({}, ...areas.map((area) => area.extra ?? {}))
const states = areas.flatMap((area) => area.states ?? [])
const pages = await pagesOf(BASE)
const unreached = []
// A page that is gone must not take its checks with it in silence. A kind of item this data has none of is only said.
const KINDS = /^(item|pr)-/
for (const { name, page, address } of states) {
  if (!is(name) || address || pages[page]) continue
  if (KINDS.test(page)) console.log(`none ${name}: this data has no ${page}`)
  else unreached.push(`${name}: there is no page called "${page}"`)
}
for (const [width, height] of [[1440, 900], [390, 844]]) {
  const { page, shot, close } = await open({ width, height, readOnly: true, touch: width < 761 })
  const go = async (address) => {
    await page.goto(BASE + address)
    await page.waitForLoadState('networkidle', { timeout: Number(process.env.E2E_IDLE ?? 8000) }).catch(() => {})
    await page.waitForTimeout(400)
  }
  for (const [name, address] of Object.entries(pages)) {
    if (!is(name)) continue
    await go(address)
    await shot(`ui-${name}-${width}`)
    await measure(page, `${name} ${width}`, extra[name])
  }
  // A state: an open menu, a sheet, a picked row. `only` is 'desk' or 'phone' when it exists at one width.
  // `address` is for a page that has no name, and `before` runs before it opens, for an answer that never comes or fails.
  for (const { name, page: from, address = pages[from], before, act, only, checks } of states) {
    if (!is(name) || (only && (only === 'phone') !== width < 761) || !address) continue
    await before?.(page)
    await go(address)
    // A state that cannot be opened counts as a fault, and the others are still measured.
    const there = await Promise.resolve(act?.(page, { phone: width < 761 })).catch((error) => {
      unreached.push(`${name} ${width}: ${error.message.split('\n')[0]}`)
      return null
    })
    await page.waitForTimeout(300)
    if (there === false) console.log(`none ${name} ${width}: this data has no such state`)
    else if (there !== null) {
      await shot(`ui-${name}-${width}`)
      await measure(page, `${name} ${width}`, checks)
    }
    if (before) await page.unroute('**/api/**', before.handler)
  }
  await close()
}
for (const line of unreached) console.log(`FAIL not opened: ${line}`)
const bad = failed() + unreached.length
console.log(bad === 0 ? '\nEverything lines up.' : `\n${bad} checks failed.`)
process.exit(bad === 0 ? 0 : 1)
