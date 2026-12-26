// Small helpers for the flow scripts: each scene checks what the flow player shows, and takes a screenshot.
import { BASE, open } from '../browser.mjs'

export const startFlow = async (name, options) => {
  const session = await open(options)
  const { page } = session
  let failed = 0
  let count = 0
  const scene = async (title, work) => {
    count += 1
    const label = `${name}-${String(count).padStart(2, '0')}`
    try {
      await work()
      console.log(`ok   ${label} ${title}`)
    } catch (error) {
      failed += 1
      console.log(`FAIL ${label} ${title}\n     ${String(error.message ?? error).split('\n').slice(0, 6).join('\n     ')}`)
    }
    await session.shot(label)
  }
  const see = (text, where = page) => where.getByText(text).first().waitFor({ state: 'visible', timeout: 10_000 })
  const gone = (text, where = page) => where.getByText(text).first().waitFor({ state: 'hidden', timeout: 10_000 })
  const go = (address) => page.goto(BASE + address)
  // Work with every project open and nothing behind "Show more".
  const goWork = async (extra = '') => {
    await go(`/?at=work${extra}`)
    await page.locator('.sf-inbox :is(.sf-group, .sf-empty)').first().waitFor()
    // In the page itself: forty clicks one by one wait for a still page each time. A project whose rows come in later is opened too, each one once.
    await page.evaluate(async () => {
      const opened = new Set()
      const next = () => {
        const closed = [...document.querySelectorAll('.sf-board-head .ghost[aria-expanded="false"], .sf-board-more button')].find((button) => !opened.has(button.getAttribute('aria-label')))
        if (closed) opened.add(closed.getAttribute('aria-label'))
        closed?.click()
        return Boolean(closed)
      }
      while (next()) await new Promise((done) => setTimeout(done, 10))
      setInterval(next, 100)
    })
  }
  const api = async (path, body, method = body === undefined ? 'GET' : 'POST') => {
    const response = await fetch(`${BASE}/api${path}`, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${await response.text()}`)
    return response.json()
  }
  const tick = (timer) => api(`/sandbox/tick?name=${timer}`, {})
  const finish = async () => {
    const errors = session.errors.filter((error) => !/Failed to load resource|net::ERR|Failed to fetch/.test(error))
    if (errors.length > 0) console.log(`FAIL ${name}: page errors\n     ${errors.join('\n     ')}`)
    await session.close()
    process.exit(failed > 0 || errors.length > 0 ? 1 : 0)
  }
  return { ...session, scene, see, gone, go, goWork, api, tick, finish }
}
