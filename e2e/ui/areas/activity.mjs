// Activity: one left edge, the stat cards in even gaps, the views in one line, numbers in one right-aligned column, and the run sheet.
const page = { edges: { of: '.sf-page > *' }, gaps: { inside: '.sf-stats' } }
const views = { of: '.act-views .sf-seg button', side: 'top' }
export const extra = {
  ...Object.fromEntries(['now', 'history'].map((view) => [`activity-${view}`, { ...page, edges: [page.edges, views] }])),
}
const openRun = async (page) => {
  await page.locator('.sf-row-actions button', { hasText: 'Open' }).first().click()
  await page.locator('.sf-sheet').waitFor()
}
export const states = [
  {
    name: 'activity-week',
    page: 'activity-history',
    act: async (page) => page.getByRole('button', { name: 'All numbers' }).click(),
    checks: { edges: [{ of: '.sf-page > *' }, { of: '.sf-group[aria-label="Measures"] .act-value', side: 'right' }, { of: '.sf-group[aria-label="By tag"] .act-value', side: 'right', optional: true }] },
  },
  { name: 'activity-run', page: 'activity-history', act: openRun, checks: { edges: { of: '.sf-sheet > h2, .sf-sheet-body > *' } } },
  {
    name: 'activity-log-empty',
    page: 'activity-history',
    act: async (page) => page.getByRole('searchbox', { name: 'Filter the log' }).fill('nothing has these words'),
    checks: { edges: { of: '.sf-page > *' } },
  },
]
