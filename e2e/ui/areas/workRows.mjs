// Work: its rows share columns. On a wide page the time and the buttons each end on one line (a rare long button is wider to the left); on a phone what to do starts at the text and ⋯ ends on the right edge.
// The name of a project and "Show more" have one wide button instead of the columns.
const rows = '.sf-inbox .sf-group > .sf-row:has(> .sf-row-actions > .sf-menu)'
const desk = [
  { of: `${rows} .sf-inbox-when:not(.none)`, side: 'right' },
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
  { name: 'work-rows-columns', page: 'work', only: 'desk', act: async () => {}, checks: { edges: desk } },
  { name: 'work-rows-columns', page: 'work', only: 'phone', act: async () => {}, checks: { edges: phone } },
  { name: 'work-rows-new', page: 'work', only: 'desk', act: newList, checks: { edges: desk } },
  // Snooze and Clear lie over the text, so nothing else in the list moves.
  {
    name: 'work-rows-hover',
    page: 'work',
    only: 'desk',
    act: async (page) => {
      await newList(page)
      await page.locator('ul[aria-label="New for you"] > li:has(.sf-menu)').first().hover()
    },
    checks: { edges: desk },
  },
  { name: 'work-rows-selected', page: 'work', act: async (page) => page.keyboard.press('j'), checks: {} },
  { name: 'work-rows-menu', page: 'work', act: (page) => menu(page), checks: {} },
  { name: 'work-rows-why', page: 'work', act: (page) => menu(page, 'Why is this here?'), checks: {} },
  {
    name: 'work-rows-answer',
    page: 'work',
    act: async (page) => {
      const row = page.locator('.sf-inbox .sf-row', { has: page.locator('.sf-row-actions > button.sf-btn', { hasText: /^Answer$/ }) }).filter({ hasNotText: '#' }).first()
      await row.locator('.sf-row-actions > button.sf-btn').click()
      await row.evaluate((one) => one.scrollIntoView({ block: 'center' }))
    },
    checks: {},
  },
  { name: 'work-rows-snooze', page: 'work', act: (page) => menu(page, 'Snooze until…'), checks: { gaps: { inside: '.sf-snooze-choices', allowed: [8] } } },
  {
    name: 'work-rows-later',
    page: 'work',
    act: async (page) => {
      await newList(page)
      await page.getByRole('button', { name: 'Show later' }).click()
    },
    checks: { edges: { of: '.sf-inbox-later .sf-row-actions > :last-child', side: 'right' } },
  },
  { name: 'work-rows-filter', page: 'work', act: async (page) => page.getByRole('button', { name: 'Show one project' }).click(), checks: { touch: { within: '.sf-pick-list' } } },
]
