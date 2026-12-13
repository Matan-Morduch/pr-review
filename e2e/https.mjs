// The app behind HTTPS and HTTP/2, the way `tailscale serve` puts it there (see scripts/https.sh).
// The sandbox must accept the made-up name: PR_REVIEW_ALLOWED_HOSTS=homebox,.ts.net
// Usage: E2E_URL=http://127.0.0.1:5298 node e2e/https.mjs
import { chromium } from 'playwright-core'
import { BASE, requireSandbox } from './browser.mjs'
import { startProxy } from './https-proxy.mjs'

await requireSandbox()
const NAME = 'homebox.tail1234.ts.net'
const proxy = await startProxy(BASE)
const browser = await chromium.launch({ headless: true, args: [`--host-resolver-rules=MAP ${NAME} 127.0.0.1, MAP homebox 127.0.0.1`] })
const context = await browser.newContext({ ignoreHTTPSErrors: true })
const page = await context.newPage()
let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${more}`)
}
try {
  const secure = `https://${NAME}:${proxy.port}`
  const answer = await page.goto(`${secure}/?today=1`)
  check('the page opens under its tailnet name', answer.status() === 200, String(answer.status()))
  await page.waitForSelector('h1')
  const facts = await page.evaluate(() => ({ secure: isSecureContext, locks: 'locks' in navigator, uuid: typeof crypto.randomUUID, protocol: performance.getEntriesByType('navigation')[0].nextHopProtocol }))
  check('secure context, with locks', facts.secure && facts.locks && facts.uuid === 'function', JSON.stringify(facts))
  check('HTTP/2', facts.protocol === 'h2')
  const first = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const started = performance.now()
        const source = new EventSource('/api/improve/events')
        source.onmessage = () => (source.close(), resolve(performance.now() - started))
        setTimeout(() => (source.close(), resolve(null)), 5000)
      }),
  )
  check('an event stream is not held back', first !== null && first < 2000, `${Math.round(first ?? -1)} ms`)
  const held = await page.evaluate(async () => {
    const sources = Array.from({ length: 12 }, () => new EventSource('/api/improve/events'))
    const started = performance.now()
    const ok = await Promise.race([fetch('/api/timers').then((response) => response.ok), new Promise((resolve) => setTimeout(() => resolve(false), 4000))])
    sources.forEach((source) => source.close())
    return { ok, ms: Math.round(performance.now() - started) }
  })
  check('12 open streams do not block a request', held.ok, `${held.ms} ms`)

  const url = new URL(BASE)
  const old = await context.newPage()
  await old.goto(`http://homebox:${url.port}/?today=1`)
  check('the old address is not a secure context', !(await old.evaluate(() => isSecureContext)))
  await old.evaluate(() => localStorage.setItem('pr-review.e2e-mark', 'kept'))
  await old.evaluate(() => fetch('/api/https-address', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://homebox.tail1234.ts.net' }) }))
  await context.route(`https://${NAME}/**`, (route) => route.fulfill({ status: 302, headers: { location: route.request().url().replace(`https://${NAME}`, secure) } }))
  await old.reload()
  await old.locator('.notice-bell, [aria-label*="otification"]').first().click().catch(() => undefined)
  await old.getByText('Move this browser there').click({ timeout: 5000 })
  await old.waitForURL((address) => address.protocol === 'https:')
  await old.waitForSelector('h1')
  check('moving opens the same page and keeps what the browser kept', (await old.evaluate(() => localStorage.getItem('pr-review.e2e-mark'))) === 'kept' && new URL(old.url()).search === '?today=1', old.url())
} finally {
  await fetch(`${BASE}/api/https-address`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"url":null}' })
  await browser.close()
  proxy.close()
}
process.exit(failed ? 1 : 0)
