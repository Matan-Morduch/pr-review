// The pull request page apart from the code: head, tabs, state bar, the Claude and GitHub tabs, the sheets and menus.
const LEFT = '.pr-top-text, .pr-tabs > .sf-seg, .cycle, .console-head, .console-start, .pr-meta > .state, .tl-comment, .explain-head, .page > .sf-card'
// On a phone the state bar goes from edge to edge at the bottom.
const head = {
  // Links in a text that somebody wrote on GitHub stay as high as their line.
  touch: { skip: '.code, .diff-row, .markdown-body' },
  edges: [{ of: LEFT }, { of: '.pr-top .sf-menu > .sf-btn, .cycle, .console-head', side: 'right' }],
  gaps: [{ inside: '.page > .pr-bar', allowed: [12] }, { inside: '.pr-top-text', allowed: [4] }, { inside: '.cycles', allowed: [12] }, { inside: '.pr-state .sf-right', allowed: [8] }, { inside: '.conv-main', allowed: [16] }],
}
export const extra = Object.fromEntries(['pr-open', 'pr-claude', 'pr-github', 'pr-merged'].map((name) => [name, head]))
const press = (name) => (page) => page.getByRole('button', { name }).first().click()
const inHistory = (name) => async (page) => { await page.getByRole('button', { name: 'History', exact: true }).click(); await press(name)(page) }
export const states = [
  { name: 'pr-state-cycles', page: 'pr-claude', act: inHistory(/^Rounds/), checks: head },
  { name: 'pr-state-history', page: 'pr-claude', act: inHistory('How it was prepared'), checks: head },
  { name: 'pr-state-history-all', page: 'pr-claude', act: async (page) => { await inHistory('How it was prepared')(page); await page.getByLabel('all PRs').check() }, checks: head },
  { name: 'pr-state-menu', page: 'pr-open', act: press('More about this PR'), checks: { ...head, touch: { within: '.sf-menu-list' }, edges: { of: '.sf-menu-list > .pr-more' } } },
  { name: 'pr-state-walkthrough', page: 'pr-open', act: async (page) => { await press(/^Walkthrough/)(page) }, checks: head },
  { name: 'pr-state-session', page: 'pr-github', act: (page) => page.locator('.pr-chip > button').click(), checks: head },
]
