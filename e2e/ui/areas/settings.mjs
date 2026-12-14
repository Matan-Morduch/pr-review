// Settings and the Autopilot table: one left edge for the parts of a section, 24 above a section's name and 8 below, the same right edge for every card.
const section = [
  { edges: { of: '.sf-settings > .sf-title, .sf-settings > .sf-sections' } },
  { of: '.sf-section > :is(.sf-group, .sf-line, .sf-card, .sf-block, .sf-empty, p, .sf-label)' },
  { of: '.sf-section > :is(.sf-group, .sf-line, .sf-card, .sf-block, .sf-empty)', side: 'right' },
]
const page = { edges: section.flatMap((one) => one.edges ?? one), gaps: { inside: '.sf-section, .sf-block', allowed: [8, 12, 24] } }
export const extra = Object.fromEntries(['general', 'projects', 'review', 'inbox', 'integrations', 'machines', 'keyboard', 'device'].map((name) => [`settings-${name}`, page]))

const click = (name) => async (page) => page.getByRole('button', { name }).first().click()
const sheet = { edges: [{ of: '.sf-sheet > h2, .sf-sheet-body > *, .sf-form > :not([hidden])' }], gaps: { inside: '.sf-form', allowed: [12] } }
const autopilot = async (page) => {
  await page.getByRole('button', { name: /^Autopilot of / }).first().click()
  await page.locator('.sf-sheet [data-action]').first().waitFor()
}
const at = (from, name, act, checks = sheet) => ({ name: `settings-${name}`, page: `settings-${from}`, act, checks })
export const states = [
  at('general', 'quiet-hours', async (page) => page.getByRole('button', { name: 'Change', exact: true }).last().click()),
  at('general', 'daily-limits', click('Change the daily limits')),
  at('general', 'work-hours', click('Change the work hours')),
  at('review', 'never-fold', click('Edit the paths that never fold'), { edges: [{ of: '.sf-sheet > h2, .sf-sheet-body > *, .sf-rule' }] }),
  at('machines', 'add-machine', click('Add a machine')),
  at('projects', 'add-project', click('Add a project')),
  at('projects', 'edit-project', click(/^Edit /)),
  at('integrations', 'linear-key', click(/^(Change the Linear key|Connect Linear)$/)),
  at('integrations', 'mailbox', click(/^(Change|Set) the dev test mailbox$/)),
  at('keyboard', 'recording', async (page) => page.locator('.sf-key').first().click(), {}),
  at('projects', 'autopilot', autopilot, { edges: { of: '.sf-sheet .apt > *' } }),
  at('projects', 'autopilot-draft', async (page) => {
    await autopilot(page)
    await page.locator('.sf-sheet [data-action] .sf-seg').first().locator('button[aria-pressed="false"]').first().click()
    await page.locator('.apt-save').waitFor()
  }, { edges: { of: '.sf-sheet .apt > *' }, buttons: { max: 2 } }),
  at('projects', 'autopilot-limits', async (page) => {
    await autopilot(page)
    await page.locator('.sf-sheet .sf-next').getByRole('button', { name: 'Change' }).click()
  }, { edges: { of: '.sf-overlay:last-of-type .sf-sheet > h2, .sf-overlay:last-of-type .sf-sheet-body > *' } }),
]
