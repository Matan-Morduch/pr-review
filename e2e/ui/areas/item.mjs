// The page of one feature, bug, task or idea.
const items = {
  edges: [
    { of: '.sf-item-main > *:not(.sf-flush), .sf-item-meta > .sf-pill, .sf-item-head h1, .sf-track li:first-child, .sf-item-main > .sf-item-part > *' },
    { of: '.sf-item-main > :is(.sf-track, .sf-next, .sf-group, .sf-card, .sf-item-part), .sf-item-main > .sf-item-part > .sf-group', side: 'right' },
  ],
  // 12 between the parts of the page, 24 above the name of a section and 8 below it.
  gaps: [{ inside: '.sf-item-main', allowed: [8, 12, 24] }, { inside: '.sf-item-part', allowed: [8, 24] }, { inside: '.sf-cards', allowed: [12] }],
}
const PAGES = ['item-feature', 'item-bug', 'item-task', 'item-idea']
export const extra = Object.fromEntries(PAGES.map((name) => [name, items]))

const chat = (page) => page.getByRole('complementary', { name: 'Chat with Claude' })
const menu = (page) => page.getByRole('button', { name: 'More for this item' }).click()
// A project whose PRs are all merged but a few opens with them folded, and its views are behind that row.
const unfold = async (page) => {
  const fold = page.getByRole('button', { name: /: show every PR$/ })
  if (await fold.waitFor({ timeout: 2500 }).then(() => true, () => false)) await fold.click()
}
const inChat = { edges: { of: '.sf-chat > ol > li:not(.me, .sf-step)' } }
export const states = [
  { name: 'item-feature-menu', page: 'item-feature', only: 'desk', act: menu },
  // The open menu covers a part of the switch.
  { name: 'item-feature-menu', page: 'item-feature', only: 'phone', act: menu, checks: { touch: { skip: '.sf-item-auto' } } },
  { name: 'item-feature-stage', page: 'item-feature', act: async (page) => { await unfold(page); await page.getByRole('button', { name: 'By stage' }).click() }, checks: items },
  { name: 'item-feature-tickets', page: 'item-feature', act: async (page) => { await unfold(page); await page.getByRole('button', { name: 'Tree', exact: true }).click(); await page.getByRole('switch', { name: 'Show the tickets' }).click() }, checks: items },
  { name: 'item-feature-run', page: 'item-feature', act: async (page) => { await page.getByRole('button', { name: 'More for this item' }).click(); await page.locator('.sf-menu-list').getByRole('button', { name: 'Run…', exact: true }).click() } },
  { name: 'item-feature-chat', page: 'item-feature', act: (page, { phone }) => chat(page).getByRole('button', { name: phone ? 'Open the conversation' : 'Expand' }).click(), checks: inChat },
  { name: 'item-task-docs', page: 'item-task', act: async (page) => { await menu(page); await page.locator('.sf-menu-list').getByRole('button', { name: 'Docs…', exact: true }).click() } },
  { name: 'item-idea-chat', page: 'item-idea', only: 'phone', act: (page) => chat(page).getByRole('button', { name: 'Open the conversation' }).click(), checks: inChat },
]
