// The Changes tab of a PR: steps and files, the head of a step, files and their lines, and what is written on them.
const columns = { edges: [
  { of: '.section-row > .pr-step-mark, .file-nav .tree > li > .tree-row > .tree-chevron' },
  // All of it viewed: no counts.
  { of: '.section-row > .tree-count, .file-nav .tree-count', side: 'right', optional: true },
] }
const files = { edges: [
  { of: '.layout main > :is(.file, .section-view, .claude-replies, .pr-unordered)' },
  { of: '.layout main .file-header > .icon-button:first-child' },
  { of: '.layout main .file-header > .diffstat', side: 'right' },
  { of: '.layout main .file-header > .viewed-toggle', side: 'right' },
] }
// Open or closed is remembered from page to page.
const list = async (page) => { const button = page.locator('.sidebar-expand'); if (await button.isVisible()) await button.click() }
const step = async (page, { phone }) => {
  if (phone) await list(page)
  await page.locator('.section-row').nth(1).click()
  if (phone) await page.locator('.sidebar-top > .icon-button').click()
  else await page.mouse.move(0, 0)
  await page.locator('.section-view .file .diff-row').first().waitFor()
}
const write = async (page, at) => {
  await step(page, at)
  const line = page.locator('.diff-row.diff-add').nth(1)
  // On real data the step that opens may only take lines away.
  if (!(await line.isVisible())) return false
  if (at.phone) await line.locator('.code').tap()
  else await line.hover()
  await line.locator('.add-comment').click()
  await page.locator('.inline-comments .composer textarea').first().waitFor()
}
// On a phone the list is behind a button, so there it is measured as a state.
export const extra = { 'pr-steps': { edges: files.edges.slice(0, 2) } }
export const states = [
  { name: 'pr-step', page: 'pr-steps', act: step, checks: { edges: files.edges.slice(1) } },
  { name: 'pr-step-details', page: 'pr-steps', act: async (page, at) => { await step(page, at); await page.locator('.section-toggle').click() }, checks: { edges: files.edges.slice(1) } },
  { name: 'pr-step-list', page: 'pr-steps', act: (page, { phone }) => (phone ? list(page) : null), checks: columns },
  { name: 'pr-files', page: 'pr-steps', act: async (page, { phone }) => { if (phone) await list(page); await page.locator('.mode-switch').getByRole('button', { name: 'Files' }).click(); await page.locator('.file-nav').waitFor() }, checks: { edges: [...columns.edges.slice(1), ...files.edges.slice(1)] } },
  { name: 'pr-write', page: 'pr-steps', act: write },
  { name: 'pr-find', page: 'pr-steps', only: 'desk', act: async (page) => { await page.keyboard.press('Meta+f'); await page.keyboard.type('err') }, checks: {} },
  { name: 'pr-full-screen', page: 'pr-steps', act: async (page, at) => { await step(page, at); await page.getByRole('button', { name: 'Full screen' }).click(); await page.mouse.move(0, 0) } },
]
