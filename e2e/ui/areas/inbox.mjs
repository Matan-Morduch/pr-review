// The Inbox: its rows share columns. On a wide page the time ends on one line and the buttons have one width; on a phone what to do starts at the text and ⋯ ends on the right edge.
const rows = '.sf-inbox .sf-group > .sf-row'
const desk = [
  { of: `${rows} .sf-inbox-when:not(.none)`, side: 'right' },
  { of: `${rows} > .sf-row-actions > .sf-btn`, side: 'left' },
  { of: `${rows} > .sf-row-actions > .sf-btn`, side: 'right' },
  { of: `${rows} > .sf-row-actions > .sf-menu`, side: 'right' },
]
const phone = [
  { of: `${rows} > .sf-row-actions > .sf-btn`, side: 'left' },
  { of: `${rows} > .sf-row-actions > .sf-menu`, side: 'right' },
  { of: `${rows} .sf-inbox-when:not(.none)`, side: 'right' },
]
const menu = async (page, label) => {
  await page.locator('.sf-inbox .sf-row .sf-menu > button').first().click()
  if (label) await page.getByRole('button', { name: label }).click()
}
const newList = (page) => page.locator('h2.sf-label', { hasText: 'New for you' }).evaluate((label) => label.scrollIntoView({ block: 'start' }))

export const states = [
  { name: 'inbox-columns', page: 'inbox', only: 'desk', act: async () => {}, checks: { edges: desk } },
  { name: 'inbox-columns', page: 'inbox', only: 'phone', act: async () => {}, checks: { edges: phone } },
  { name: 'inbox-new', page: 'inbox', only: 'desk', act: newList, checks: { edges: desk } },
  // Snooze and Clear lie over the text, so nothing else in the list moves.
  {
    name: 'inbox-hover',
    page: 'inbox',
    only: 'desk',
    act: async (page) => {
      await newList(page)
      await page.locator('ul[aria-label="New for you"] > li').first().hover()
    },
    checks: { edges: desk },
  },
  { name: 'inbox-selected', page: 'inbox', act: async (page) => page.keyboard.press('j'), checks: {} },
  { name: 'inbox-menu', page: 'inbox', act: (page) => menu(page), checks: {} },
  { name: 'inbox-why', page: 'inbox', act: (page) => menu(page, 'Why is this here?'), checks: {} },
  {
    name: 'inbox-answer',
    page: 'inbox',
    act: async (page) => {
      const row = page.locator('.sf-inbox .sf-row', { has: page.locator('.sf-row-actions > button.sf-btn', { hasText: /^Answer$/ }) }).filter({ hasNotText: '#' }).first()
      await row.locator('.sf-row-actions > button.sf-btn').click()
      await row.evaluate((one) => one.scrollIntoView({ block: 'center' }))
    },
    checks: {},
  },
  { name: 'inbox-snooze', page: 'inbox', act: (page) => menu(page, 'Snooze until…'), checks: { gaps: { inside: '.sf-snooze-choices', allowed: [8] } } },
  {
    name: 'inbox-later',
    page: 'inbox',
    act: async (page) => {
      await newList(page)
      await page.getByRole('button', { name: 'Show later' }).click()
    },
    checks: { edges: { of: '.sf-inbox-later .sf-row-actions > :last-child', side: 'right' } },
  },
  { name: 'inbox-filter', page: 'inbox', act: async (page) => page.locator('.sf-inbox .sf-title .sf-right button').last().click(), checks: {} },
]
