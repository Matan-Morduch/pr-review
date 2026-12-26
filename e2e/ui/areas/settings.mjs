// Settings and the Autopilot table: one left edge for the parts of a section, 24 above a section's name and 8 below, the same right edge for every card.
const section = [
  { edges: { of: '.sf-settings > .sf-title, .sf-settings > .sf-sections' } },
  { of: '.sf-section > :is(.sf-group, .sf-line, .sf-card, .sf-block, .sf-empty, p, .sf-label)' },
  { of: '.sf-section > :is(.sf-group, .sf-line, .sf-card, .sf-block, .sf-empty)', side: 'right' },
]
const page = { edges: section.flatMap((one) => one.edges ?? one), gaps: { inside: '.sf-section, .sf-block', allowed: [8, 12, 24] } }
export const extra = Object.fromEntries(['autopilot', 'connections', 'review', 'display'].map((name) => [`settings-${name}`, page]))

const click = (name) => async (page) => page.getByRole('button', { name }).first().click()
const sheet = { edges: [{ of: '.sf-sheet > h2, .sf-sheet-body > *, .sf-form > :not([hidden])' }], gaps: { inside: '.sf-form', allowed: [12] } }
const autopilot = async (page) => {
  await page.getByRole('button', { name: /^Change Autopilot of ANCR/ }).first().click()
  await page.locator('.sf-sheet').getByRole('radio', { name: /^Custom/ }).check()
  await page.locator('.sf-sheet [data-action]').first().waitFor()
}
const at = (from, name, act, checks = sheet) => ({ name: `settings-${name}`, page: `settings-${from}`, act, checks })
export const states = [
  at('autopilot', 'work-hours', click('Change when messages may go out')),
  at('review', 'never-fold', click('Change the files that always stay open'), { edges: [{ of: '.sf-sheet > h2, .sf-sheet-body > *, .sf-rule' }] }),
  at('connections', 'add-machine', click('Add a machine')),
  at('connections', 'linear-key', click(/^(Change the Linear key|Connect Linear)$/)),
  at('display', 'recording', async (page) => page.locator('.sf-key').first().click(), {}),
  at('autopilot', 'levels', autopilot, { edges: { of: '.sf-sheet .apt > *' } }),
  at('autopilot', 'levels-draft', async (page) => {
    await autopilot(page)
    await page.locator('.sf-sheet [data-action] .sf-seg').first().locator('button[aria-pressed="false"]').first().click()
    await page.locator('.apt-save').waitFor()
  }, { edges: { of: '.sf-sheet .apt > *' }, buttons: { max: 2 } }),
]
