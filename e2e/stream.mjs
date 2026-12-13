// One event stream for every tab: how many connections are open, and how fast a change shows up everywhere.
// Usage: PR_REVIEW_ALLOWED_HOSTS=homebox,.ts.net for the sandbox, then E2E_URL=http://127.0.0.1:5298 node e2e/stream.mjs
import { chromium } from 'playwright-core'
import { BASE, requireSandbox } from './browser.mjs'
import { startProxy } from './https-proxy.mjs'

await requireSandbox()
const NAME = 'homebox.tail1234.ts.net'
const TICKET = 'ANCR-8052'
const proxy = await startProxy(BASE)
const browser = await chromium.launch({ headless: true, args: [`--host-resolver-rules=MAP ${NAME} 127.0.0.1, MAP homebox 127.0.0.1`] })
let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${more}`)
}
const api = (path, method = 'GET', body) => fetch(`${BASE}/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then((response) => response.json())
const connections = async (wanted) => {
  let open = -1
  for (let tries = 0; tries < 30 && open !== wanted; tries += 1) {
    open = (await api('/stream/connections')).open
    if (open !== wanted) await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return open
}
// Headless pages never hide by themselves.
const show = (page, visible) =>
  page.evaluate((state) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
    document.dispatchEvent(new Event('visibilitychange'))
  }, visible ? 'visible' : 'hidden')

const run = async (label, base, { shared }) => {
  console.log(`-- ${label}`)
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  const asked = []
  const open = async (path) => {
    const page = await context.newPage()
    page.on('request', (request) => request.url().includes('/api/') && asked.push(new URL(request.url()).pathname))
    await page.goto(`${base}${path}`)
    await page.waitForSelector('h1')
    return page
  }
  const tabs = [await open(`/?project=${TICKET}`), await open(`/?project=${TICKET}`)]
  const each = shared ? 1 : 2
  let now = await connections(each)
  check(`two visible tabs hold ${each}`, now === each, `open: ${now}`)
  await tabs[0].waitForTimeout(1500)

  const reason = `Word ${Date.now()}`
  const seen = tabs.map((page) => page.getByText(reason).first().waitFor({ timeout: 2000 }).then(() => Date.now(), () => null))
  const started = Date.now()
  await api('/waits', 'PUT', { ticket: TICKET, reason, thread: '', days: 3, onTicket: true })
  const times = (await Promise.all(seen)).map((at) => at && at - started)
  check('a change through the API shows in both within 2 s', times.every((ms) => ms !== null), times.map((ms) => `${ms} ms`).join(', '))

  await show(tabs[0], false)
  now = await connections(1)
  check('one hidden, one visible: the visible one holds the only connection', now === 1, `open: ${now}`)
  const again = `Again ${Date.now()}`
  await api('/waits', 'PUT', { ticket: TICKET, reason: again, thread: '', days: 3, onTicket: true })
  check('the visible one still hears changes', await tabs[1].getByText(again).first().waitFor({ timeout: 2000 }).then(() => true, () => false))
  check('the hidden one fetched nothing', (await tabs[0].getByText(again).count()) === 0)
  await show(tabs[1], false)
  now = await connections(0)
  check('both hidden: no connection', now === 0, `open: ${now}`)
  await show(tabs[0], true)
  check('a tab shown again catches up', await tabs[0].getByText(again).first().waitFor({ timeout: 2000 }).then(() => true, () => false))
  now = await connections(1)
  check('and holds the connection', now === 1, `open: ${now}`)

  await show(tabs[1], true)
  await tabs[0].waitForTimeout(3000)
  asked.length = 0
  await tabs[0].waitForTimeout(20_000)
  const quiet = asked.filter((path) => path !== '/api/stream')
  check('two idle tabs ask next to nothing in 20 s', quiet.length <= 6, `${quiet.length} requests ${[...new Set(quiet)].join(' ')}`)
  await api('/waits/stop', 'POST', { ticket: TICKET })
  await context.close()
  now = await connections(0)
  check('closed tabs leave no connection', now === 0, `open: ${now}`)
}
try {
  await run('secure context, HTTP/1.1', BASE, { shared: true })
  await run('HTTPS and HTTP/2, as on the tailnet', `https://${NAME}:${proxy.port}`, { shared: true })
  await run('plain http under a name', `http://homebox:${new URL(BASE).port}`, { shared: false })
} finally {
  await browser.close()
  proxy.close()
}
process.exit(failed ? 1 : 0)
