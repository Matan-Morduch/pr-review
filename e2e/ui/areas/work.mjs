// Work: its four views, what the filters leave over, "This app", and the open list of projects.
const left = { of: '.sf-page > *:not(.sf-chips-line)' }
const page = { edges: [left, { of: '.sf-page .sf-group, .sf-page .sf-title', side: 'right' }], gaps: [{ inside: '.sf-row-actions', allowed: [8, 0] }] }
const items = { edges: [...page.edges, { of: '.sf-group .sf-pill:not(.sf-kind *)', side: 'right' }] }
const bars = { edges: [...page.edges, { of: '.sf-prbar' }, { of: '.sf-prbar', side: 'right' }], gaps: page.gaps }
export const extra = { 'work-items': page, 'work-projects': bars, 'work-pulls': page, 'work-tickets': page }

// The filters are kept, so every state starts without them.
const clean = async (at) => {
  await at.evaluate(() => localStorage.removeItem('pr-review.work-filters'))
  await at.reload()
  await at.waitForTimeout(800)
}
const filter = (name) => async (at) => {
  await clean(at)
  await at.getByRole('group', { name: 'Filters' }).getByRole('button', { name, exact: true }).click()
  await at.waitForTimeout(500)
}
// .btn-primary is plain there: the blue button of the page is New….
const app = { buttons: { primary: '.sf-btn.primary' }, edges: [left, { of: '.sf-this-app .improve-page > *' }], rows: false }
export const states = [
  { name: 'work-items-you', page: 'work-items', act: filter('Next: you'), only: 'desk', checks: items },
  { name: 'work-items-bugs', page: 'work-items', act: filter('Bugs'), checks: page },
  { name: 'work-archived', page: 'work-items', act: filter('Archived'), checks: { edges: left } },
  { name: 'work-this-app', page: 'work-items', act: filter('This app'), checks: app },
  { name: 'work-this-app-ideas', page: 'work-items', act: async (at) => { await filter('This app')(at); await at.getByRole('tab', { name: 'Future ideas' }).click() }, checks: app },
  { name: 'work-finished', page: 'work-projects', act: async (at) => { await clean(at); const show = at.getByRole('button', { name: 'Show', exact: true }); if (await show.count()) await show.first().click() }, checks: bars },
  { name: 'work-pulls-add', page: 'work-pulls', act: async (at) => { const add = at.getByRole('button', { name: /^Add #\d+ to a project$/ }); if (await add.count()) await add.first().click() }, checks: { edges: left, touch: false } },
]
