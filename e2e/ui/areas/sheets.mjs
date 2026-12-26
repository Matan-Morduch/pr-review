// Every sheet, menu and list that opens over a page, and what a page shows while it loads, when it is empty and when it fails.
// Nothing is saved: the server gets only GET. What the data does not have is said as "none"; the seed (E2E_URL of scripts/sandbox.sh) has most of it.
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
const has = (found) => found.waitFor({ timeout: 2500 }).then(() => true, () => false)
const press = (name) => async (page) => ((await has(button(page, name))) ? void (await button(page, name).click()) : false)
const itemMenu = (entry) => async (page) => {
  await button(page, 'More for this item').click()
  if (!entry) return
  const line = page.locator('.sf-menu-list').getByRole('button', { name: entry, exact: true })
  return (await has(line)) ? void (await line.click()) : false
}
const pressAll = (...steps) => async (page) => {
  for (const step of steps) if ((await step(page)) === false) return false
}
const palette = async (page) => void (await page.locator('.sf-open').click())
const type = (words) => async (page) => void (await page.keyboard.type(words))
const wait = (ms) => async (page) => void (await page.waitForTimeout(ms))

const openRun = async (page) => {
  const { runs } = await page.evaluate(() => fetch('/api/activity').then((answer) => answer.json()))
  const run = runs.find((one) => one.can.open)
  if (!run) return false
  await page.goto(`${new URL(page.url()).origin}/?at=activity&run=${encodeURIComponent(run.id)}`)
  await page.locator('.sf-sheet').waitFor()
  await page.waitForTimeout(800)
}

// Inside a sheet: every part starts on one line, and 12 or 24 is between them.
const inSheet = { edges: { of: '.sf-sheet-body > *, .sf-sheet > h2' }, gaps: [{ inside: '.sf-sheet-body', allowed: [8, 12, 24] }, { inside: '.sf-sheet-actions', allowed: [8] }] }
const answers = (matches, answer) => {
  const handler = (route) => (route.request().method() !== 'GET' ? route.abort() : matches(new URL(route.request().url())) ? answer(route) : route.fallback())
  return Object.assign((page) => page.route('**/api/**', handler), { handler })
}
const fails = (pattern) => answers((url) => pattern.test(url.pathname), (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'GitHub did not answer in 20 seconds' }) }))
const never = (pattern) => answers((url) => pattern.test(url.pathname), () => undefined)
const ITEM = /^\/api\/item$/

// A feature with a dev test report, in the seed and on real data.
const SEEDED = '/?item=feature:ANCR-5737'
const sheets = [
  { name: 'sheet-new', page: 'inbox', act: pressAll(palette, type('new'), async (page) => void (await page.getByRole('option').first().click())) },
  { name: 'sheet-new-bug', page: 'work-items', act: pressAll(press('New…'), async (page) => void (await page.getByRole('dialog').getByRole('button', { name: 'Bug', exact: true }).click())) },
  { name: 'sheet-new-options', page: 'work-items', act: pressAll(press('New…'), async (page) => void (await page.getByRole('dialog').getByRole('textbox').fill('ANCR-9301 Resend')), press('Options')) },
  { name: 'sheet-run', page: 'item-feature', act: itemMenu('Run…') },
  { name: 'sheet-wait', page: 'item-feature', act: itemMenu('Wait for an answer…') },
  { name: 'sheet-hold', page: 'item-feature', act: itemMenu('Hold…') },
  { name: 'sheet-sessions', page: 'item-feature', act: itemMenu('Sessions') },
  { name: 'sheet-close', page: 'item-feature', act: pressAll(itemMenu('Close…'), wait(1200)) },
  { name: 'sheet-close-bug', page: 'item-bug', act: pressAll(itemMenu('Close…'), wait(1200)) },
  { name: 'sheet-close-task', page: 'item-task', act: pressAll(itemMenu('Close…'), wait(1200)) },
  { name: 'sheet-rename', page: 'item-task', act: itemMenu('Rename…') },
  { name: 'sheet-restack', page: 'item-feature', act: press(/^Update (the stack|\d+)/) },
  { name: 'sheet-restack-few', address: SEEDED, act: press(/^Update (the stack|\d+)/) },
  { name: 'sheet-hand-over', address: '/?item=bug:alert:C2:1700000000.000300', act: pressAll(press(/^Hand over/), wait(800)) },
  { name: 'sheet-tickets', address: SEEDED, act: press(/^Create \d+ tickets?…/) },
  { name: 'sheet-post', address: SEEDED, act: press(/^Ask product all \d+…/) },
  { name: 'sheet-ticket', address: SEEDED, act: press('Ticket…') },
  { name: 'sheet-autopilot', page: 'item-feature', act: pressAll(press(/Autopilot/), wait(800)) },
  { name: 'sheet-snooze', page: 'inbox', act: pressAll(press(/^More for /), press('Snooze until…')) },
  { name: 'sheet-later', page: 'inbox', act: press('Show later') },
  { name: 'sheet-away', page: 'inbox', act: press(/^See all/) },
  { name: 'sheet-run-answer', page: 'activity-now', act: openRun },
  { name: 'sheet-limits', page: 'settings-general', act: press(/^Change/) },
  { name: 'sheet-quiet', page: 'settings-inbox', act: press('Change') },
  { name: 'sheet-reorder', page: 'pr-open', act: press(/^Reorder…/) },
].map((state) => ({ checks: inSheet, ...state }))

const menus = [
  { name: 'menu-inbox', page: 'inbox', act: press(/^More for /) },
  { name: 'menu-item', page: 'item-feature', act: itemMenu() },
  { name: 'menu-pr', page: 'pr-open', act: press('More about this PR') },
  { name: 'menu-pick', page: 'inbox', act: press('Show one project') },
  { name: 'palette', page: 'inbox', act: pressAll(palette, wait(300)) },
  { name: 'palette-found', page: 'inbox', act: pressAll(palette, type('anc'), wait(400)) },
  { name: 'palette-none', page: 'inbox', act: pressAll(palette, type('zzzzqq'), wait(400)) },
].map((state) => ({ ...state, checks: { touch: { within: '.sf-menu-list, .sf-pick-list, .sf-palette' } } }))

const places = [
  ['inbox', '/?at=inbox', /^\/api\/(inbox|desk)$/],
  ['items', '/?at=work', /^\/api\/items$/],
  ['projects', '/?at=work&view=projects', /^\/api\/(items|hub)$/],
  ['pulls', '/?at=work&view=pulls', /^\/api\/(items|hub|my-prs|open-prs|work)/],
  ['tickets', '/?at=work&view=tickets', /^\/api\/.*tickets/],
  ['now', '/?at=activity', /^\/api\/activity$/],
  ['merging', '/?at=activity&view=merging', /^\/api\/merge-queue$/],
  ['send', '/?at=activity&view=waiting', /^\/api\/send-queue$/],
  ['watching', '/?at=activity&view=watching', /^\/api\/(activity\/watching|timers)$/],
  ['machines', '/?at=activity&view=machines', /^\/api\/activity\/machines$/],
  ['week', '/?at=activity&view=week', /^\/api\/events\/measures$/],
  ['log', '/?at=activity&view=log', /^\/api\/events$/],
  ['settings-general', '/?at=settings', /^\/api\/(autopilot|settings)/],
  ['settings-projects', '/?at=settings&section=projects', /^\/api\/settings\/projects$/],
  ['settings-inbox', '/?at=settings&section=inbox', /^\/api\/settings\/muted$/],
  ['settings-integrations', '/?at=settings&section=integrations', /^\/api\/(config|settings|linear|qa)/],
  ['fold', '/?at=inbox&check=fold', /^\/api\/fold-audit$/],
]
const waits = places.flatMap(([name, address, api]) => [
  { name: `loading-${name}`, address, before: never(api) },
  { name: `error-${name}`, address, before: fails(api) },
])

export const states = [
  ...sheets,
  ...menus,
  ...waits,
  { name: 'loading-item', page: 'item-feature', before: never(ITEM) },
  { name: 'error-item', page: 'item-feature', before: fails(ITEM) },
  { name: 'loading-pr', page: 'pr-open', before: never(/^\/api\/pr\b/) },
  { name: 'error-pr', page: 'pr-open', before: fails(/^\/api\/pr\b/) },
  { name: 'unknown-item', address: '/?item=work%3Aw-nothere' },
  { name: 'unknown-ticket', address: '/?item=feature%3AANCR-99999' },
  { name: 'unknown-place', address: '/?at=nowhere' },
  { name: 'unknown-pr', address: '/?pr=anchor-g%2Fmono%23999999' },
  { name: 'fold-check', address: '/?at=inbox&check=fold' },
]
