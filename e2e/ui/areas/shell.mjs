// The sidebar, the top bar and the bar of the PR page: icons, marks, section names and counts on columns, the bar text on one baseline, 44 to touch on a phone.
const side = (inside) => [
  // The icons of the places, the names of the sections, the filter's text and the footer start on one line.
  { of: `${inside} > a > svg, ${inside} > .sf-projects > :is(h2, h3), ${inside} footer > .sf-side-note` },
  // Under them the marks of the projects, one column; the names of the projects start with the names of the places.
  { of: `${inside} .sf-side-row > .sf-mark` },
  { of: `${inside} .sf-side-row > a:not(.sf-count)` },
]
// On the PR page only the bar and the drawer are of this area.
const PR_PAGE = '.app > :not(.sf)'
const openDrawer = async (page, { phone }) => {
  if (phone) await page.click('.sf-side-toggle')
}
const openTree = async (page, context) => {
  await openDrawer(page, context)
  await page.click('.sf-side-caret[aria-expanded="false"]')
}
const openPrDrawer = (page) => page.click('.sf-solo button[aria-label="Projects"]')
// The marks of the first level of a tree, and of its merged ones, sit under the project's name.
const tree = { of: '.sf-side-row ~ .sf-tree :is(.sf-tree-pr[data-level="0"], .sf-tree-merged) > .sf-mark, .sf-side-row > a:not(.sf-count)' }
const bar = { of: '.sf-solo > b, .sf-solo-crumbs > a, .sf-solo > .sf-btn.ghost, .sf-solo > .sf-open' }
export const states = [
  { name: 'shell-side', page: 'inbox', only: 'desk', act: openDrawer, checks: { edges: [...side('.sf-side'), { of: '.sf-side .sf-end > .sf-count, .sf-side-row > .sf-count', side: 'right' }], gaps: { inside: '.sf-side-list', allowed: [0] }, focus: { times: 30 } } },
  { name: 'shell-side', page: 'inbox', only: 'phone', act: openDrawer, checks: { edges: side('.sf-side'), gaps: { inside: '.sf-side-list', allowed: [0] }, touch: { skip: '.sf-main' } } },
  { name: 'shell-tree', page: 'inbox', only: 'desk', act: openTree, checks: { edges: tree } },
  { name: 'shell-tree', page: 'inbox', only: 'phone', act: openTree, checks: { edges: tree, touch: { skip: '.sf-main' } } },
  { name: 'shell-pr-bar', page: 'pr-open', only: 'desk', act: async () => {}, checks: { baselines: bar } },
  { name: 'shell-pr-bar', page: 'pr-open', only: 'phone', act: async () => {}, checks: { baselines: bar, touch: { skip: PR_PAGE } } },
  { name: 'shell-pr-drawer', page: 'pr-open', only: 'desk', act: openPrDrawer, checks: { edges: side('.sf-drawer') } },
  { name: 'shell-pr-drawer', page: 'pr-open', only: 'phone', act: openPrDrawer, checks: { edges: side('.sf-drawer'), touch: { skip: PR_PAGE } } },
]
