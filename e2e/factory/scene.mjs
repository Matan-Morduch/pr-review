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
  return { ...session, scene, see, gone, go, api, tick, finish }
}
