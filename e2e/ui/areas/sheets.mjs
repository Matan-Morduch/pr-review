// Every sheet, menu and list that opens over a page, and what a page shows while it loads, when it is empty and when it fails.
// Nothing is saved: the server gets only GET.
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
const has = async (found) => (await found.count()) > 0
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

// Inside a sheet: every part starts on one line, and 12 or 24 is between them.
const inSheet = { edges: { of: '.sf-sheet-body > *, .sf-sheet > h2' }, gaps: [{ inside: '.sf-sheet-body', allowed: [8, 12, 24] }, { inside: '.sf-sheet-actions', allowed: [8] }] }
const answers = (matches, answer) => {
  const handler = (route) => (route.request().method() !== 'GET' ? route.abort() : matches(new URL(route.request().url())) ? answer(route) : route.fallback())
  return Object.assign((page) => page.route('**/api/**', handler), { handler })
}
const fails = (pattern) => answers((url) => pattern.test(url.pathname), (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'GitHub did not answer in 20 seconds' }) }))
const never = (pattern) => answers((url) => pattern.test(url.pathname), () => undefined)
const ITEM = /^\/api\/item$/

const sheets = [
  { name: 'sheet-new', page: 'inbox', act: pressAll(palette, type('new'), async (page) => void (await page.getByRole('option').first().click())) },
  { name: 'sheet-new-bug', page: 'work-items', act: pressAll(press('New…'), async (page) => void (await page.getByRole('radio').nth(1).check())) },
  { name: 'sheet-run', page: 'item-feature', act: itemMenu('Run…') },
  { name: 'sheet-wait', page: 'item-feature', act: itemMenu('Wait for an answer…') },
  { name: 'sheet-hold', page: 'item-feature', act: itemMenu('Hold…') },
  { name: 'sheet-sessions', page: 'item-feature', act: itemMenu('Sessions') },
  { name: 'sheet-close', page: 'item-feature', act: pressAll(itemMenu('Close…'), wait(1200)) },
  { name: 'sheet-close-bug', page: 'item-bug', act: pressAll(itemMenu('Close…'), wait(1200)) },
  { name: 'sheet-close-task', page: 'item-task', act: pressAll(itemMenu('Close…'), wait(1200)) },
  { name: 'sheet-rename', page: 'item-task', act: itemMenu('Rename…') },
  { name: 'sheet-restack', page: 'item-feature', act: press(/^Update (the stack|\d+)/) },
  { name: 'sheet-hand-over', page: 'item-bug', act: pressAll(press(/^Hand over/), wait(800)) },
  { name: 'sheet-autopilot', page: 'item-feature', act: pressAll(press(/Autopilot/), wait(800)) },
  { name: 'sheet-snooze', page: 'inbox', act: pressAll(press(/^More for /), press('Snooze until…')) },
  { name: 'sheet-later', page: 'inbox', act: press('Show later') },
  { name: 'sheet-away', page: 'inbox', act: press(/^See all/) },
  { name: 'sheet-activity-run', page: 'activity-now', act: pressAll(press(/^Watch|^Open|^Read/), wait(800)) },
  { name: 'sheet-limits', address: '/?at=settings&section=autopilot', act: press(/^Change/) },
  { name: 'sheet-quiet', page: 'settings-inbox', act: press('Change') },
  { name: 'sheet-reorder', page: 'pr-open', act: press(/^Reorder/) },
].map((state) => ({ checks: inSheet, ...state }))

const menus = [
  { name: 'menu-inbox', page: 'inbox', act: press(/^More for /) },
  { name: 'menu-item', page: 'item-feature', act: itemMenu() },
  { name: 'menu-pr', page: 'pr-open', act: press('More about this PR') },
  { name: 'menu-pick', page: 'inbox', act: press('Show one project') },
  { name: 'palette', page: 'inbox', act: pressAll(palette, wait(300)) },
  { name: 'palette-found', page: 'inbox', act: pressAll(palette, type('anc'), wait(400)) },
  { name: 'palette-none', page: 'inbox', act: pressAll(palette, type('zzzzqq'), wait(400)) },
]

const places = [
  ['inbox', '/?at=inbox', /^\/api\/inbox$/],
  ['items', '/?at=work', /^\/api\/items$/],
  ['projects', '/?at=work&view=projects', /^\/api\/(items|hub)$/],
  ['pulls', '/?at=work&view=pulls', /^\/api\/(items|hub|my-prs|open-prs|work)/],
  ['tickets', '/?at=work&view=tickets', /^\/api\/.*tickets/],
  ['now', '/?at=activity', /^\/api\/activity$/],
  ['merging', '/?at=activity&view=merging', /^\/api\/merge-queue$/],
  ['send', '/?at=activity&view=send', /^\/api\/send-queue$/],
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
