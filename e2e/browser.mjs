// Shared helpers for headless checks. They only ever talk to a sandboxed server.
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'

export const BASE = process.env.E2E_URL ?? 'http://127.0.0.1:5298'
export const SHOTS = path.resolve(process.env.E2E_SHOTS ?? path.join(process.env.TMPDIR ?? '/tmp', 'pr-review-shots'))
if (new URL(BASE).port === '5199') throw new Error('5199 is the live app. These checks click real buttons: use a sandbox.')

export const requireSandbox = async () => {
  const answer = await fetch(`${BASE}/api/sandbox`).then((response) => response.json())
  if (answer?.sandbox !== true) throw new Error(`${BASE} is not a sandbox, so nothing is clicked there`)
}

export const open = async ({ width = 1440, height = 900, readOnly = false, touch = false } = {}) => {
  await requireSandbox()
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: 'dark', reducedMotion: 'reduce', hasTouch: touch, isMobile: touch })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost|homebox|100\.)/, (route) => route.abort())
  if (readOnly) await page.route('**/api/**', (route) => (route.request().method() === 'GET' ? route.continue() : route.abort()))
  mkdirSync(SHOTS, { recursive: true })
  return { browser, page, errors, shot: (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) }), close: () => browser.close() }
}
