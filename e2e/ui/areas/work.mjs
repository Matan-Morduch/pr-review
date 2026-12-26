// Work: the lists beside the page of open work, and what the Show menu opens. The rows themselves are in workRows.mjs.
const left = { of: '.sf-page > *' }
const page = { edges: [left, { of: '.sf-page .sf-group, .sf-page .sf-title', side: 'right' }], gaps: [{ inside: '.sf-row-actions', allowed: [8, 0] }] }
export const extra = { 'work-pulls': page, 'work-tickets': page }

const show = (name) => async (at) => {
  await at.getByRole('button', { name: /^Show: / }).click()
  await at.getByRole('button', { name, exact: true }).click()
  await at.waitForTimeout(500)
}
// .btn-primary is plain there: the page has no blue button.
const app = { buttons: { primary: '.sf-btn.primary' }, edges: [left, { of: '.sf-this-app .improve-page > *' }], rows: false }
export const states = [
  { name: 'work-show-menu', page: 'work', act: (at) => at.getByRole('button', { name: /^Show: / }).click(), checks: {} },
  { name: 'work-bugs', page: 'work', act: show('Bugs and alerts'), checks: {} },
  { name: 'work-finished', page: 'work', act: show('Finished'), checks: page },
  { name: 'work-archived', page: 'work', act: show('Archived'), checks: { edges: left } },
  { name: 'work-this-app', page: 'work', act: show('This app'), checks: app },
  { name: 'work-this-app-ideas', page: 'work', act: async (at) => { await show('This app')(at); await at.getByRole('tab', { name: 'Future ideas' }).click() }, checks: app },
  { name: 'work-pulls-add', page: 'work-pulls', act: async (at) => { const add = at.getByRole('button', { name: /^Add #\d+ to a project$/ }); if (await add.count()) await add.first().click() }, checks: { edges: left, touch: false } },
]
