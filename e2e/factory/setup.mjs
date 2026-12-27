// The first setup on a copy the installer just made (sandbox/new.mjs): all five steps, with something missing, and what stays on Work.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { startFlow } from './scene.mjs'

const root = process.env.E2E_SANDBOX
if (!root) throw new Error('Set E2E_SANDBOX to the folder of a sandbox made with sandbox/new.mjs')
const machine = (state) => writeFileSync(path.join(root, 'setup-fake.json'), JSON.stringify({ local: state }))
const outward = () => {
  try {
    return readFileSync(path.join(root, 'outward.jsonl'), 'utf8').split('\n').filter(Boolean).length
  } catch {
    return 0
  }
}
const skillOf = (host, step) => path.join(root, 'home', host, '.claude', 'skills', `speckit-bug-${step}`)
const skillsOn = (host) => ['assess', 'fix', 'test'].filter((step) => existsSync(path.join(skillOf(host, step), 'SKILL.md'))).length
const LINEAR = 'claude.ai Linear: https://mcp.linear.app/mcp - ✔ Connected'
const SLACK = 'claude.ai Slack: https://mcp.slack.com/mcp - '

const { page, scene, see, gone, go, api, finish } = await startFlow('setup')
const button = (name) => page.getByRole('button', { name, exact: true })
const row = (name) => page.locator('.su-row').filter({ has: page.locator('b', { hasText: new RegExp(`^${name}`) }) })
const at = (step) => page.waitForURL((url) => url.searchParams.get('at') === 'setup' && url.searchParams.get('step') === step)
const atWork = () => page.waitForURL((url) => url.searchParams.get('at') === 'work')

machine({ claudeSignedOut: true, tools: [LINEAR, `${SLACK}! Needs authentication`], toolsMs: 2000 })

await scene('A link to a page opens that page, not the setup', async () => {
  await go('/?at=activity')
  await page.waitForTimeout(1500)
  if (!page.url().includes('at=activity')) throw new Error(page.url())
})
await scene('A new copy opens the setup, and says what is missing', async () => {
  await go('/')
  await at('computer')
  await see('Welcome, Dana')
  await see('The app checked this Mac. One thing needs you.')
  await see('Claude Code is not signed in on this Mac.')
  await see('Continue opens once Claude Code is signed in')
  await button('Continue anyway').waitFor()
  await row('GitHub').getByText('Ready').waitFor()
})
await scene('Check again finds it signed in, and Continue opens', async () => {
  machine({ tools: [LINEAR, `${SLACK}! Needs authentication`], toolsMs: 2000 })
  await button('Check again').click()
  await see('Everything it needs is here.')
  await button('Continue').waitFor()
})
await scene('A folder that is not the repo needs you, the right one is ready', async () => {
  await row('Repo folder').getByRole('button', { name: 'Change' }).click()
  await page.getByLabel(/^Folder on/).fill('~/wt')
  await button('Use this folder').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await see('~/wt is not a clone of anchor-g/mono')
  await row('Repo folder').getByText('Needs you').waitFor()
  await see('Continue opens once the repo folder is found')
  await row('Repo folder').getByRole('button', { name: 'Change' }).click()
  await page.getByLabel(/^Folder on/).fill('~/mono')
  await button('Use this folder').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await see('~/mono ·')
  await row('Repo folder').getByText('Ready').waitFor()
})
await scene('When the bug skills cannot be added, the page says why and waits', async () => {
  await see('When you go on, the app adds them to ~/.claude/skills on this Mac.')
  if (skillsOn('local') !== 0) throw new Error('Opening the page added the skills')
  mkdirSync(path.dirname(skillOf('local', 'fix')), { recursive: true })
  chmodSync(path.dirname(skillOf('local', 'fix')), 0o555)
  await button('Continue').click()
  await see('The bug skills could not be added on This Mac:')
  await see('You can go on without them')
  await at('computer')
})
await scene('Try again adds them, beside a skill that was there', async () => {
  chmodSync(path.dirname(skillOf('local', 'fix')), 0o755)
  mkdirSync(skillOf('local', 'fix'))
  writeFileSync(path.join(skillOf('local', 'fix'), 'SKILL.md'), 'my own')
  await button('Try again').click()
  await row('Bug skills').getByText('Ready').waitFor()
  if (skillsOn('local') !== 3 || readFileSync(path.join(skillOf('local', 'fix'), 'SKILL.md'), 'utf8') !== 'my own') throw new Error('The skills are not as they should be')
})
await scene('Linear and Slack: the page is there while Claude Code still looks', async () => {
  await button('Continue').click()
  await at('connect')
  await row('Linear for Claude').getByText('Checking').waitFor()
  await button('Skip for now').waitFor()
  await row('Linear for Claude').getByText('Ready').waitFor()
  await row('Slack').getByRole('button', { name: 'Set up' }).click()
  await see('choose Slack and sign in')
})
await scene('The Linear key is taken', async () => {
  await page.locator('#su-linear').fill('lin_api_made_up')
  await button('Connect').click()
  await see('Connected as Dana Developer.')
  if (!(await api('/setup')).linear) throw new Error('The key was not saved')
  if ((await page.content()).includes('lin_api_made_up')) throw new Error('The key is still on the page')
})
await scene('Channels can be chosen here', async () => {
  await button('Choose channels').click()
  await page.getByRole('region', { name: 'Channels for alerts' }).getByRole('button').first().waitFor()
  await button('Hide channels').click()
})
await scene('Another machine changes what goes on while the Mac sleeps', async () => {
  await button('Continue').click()
  await at('machines')
  await row('App on the Mac, Claude on the Mac').getByText('This copy').waitFor()
  await button('Add a machine').click()
  await page.getByRole('dialog').locator('input').first().fill('dev-vm')
  await page.getByRole('dialog').getByLabel('Address for ssh').fill('dev-vm')
  await page.getByRole('dialog').locator('.sf-btn.primary').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await row('dev-vm').getByText('Ready', { exact: true }).waitFor()
  await row('App on the Mac, Claude on a VM').getByText('This copy').waitFor()
  for (let tries = 0; skillsOn('dev-vm') < 3; tries += 1) {
    if (tries > 100) throw new Error('The bug skills did not reach the new machine')
    await page.waitForTimeout(100)
  }
  await gone('skills for fixing bugs are not on it')
})
await scene('Your place survives a reload, and the bare address goes on there', async () => {
  await page.reload()
  await see('Add more machines')
  await go('/')
  await at('machines')
})
await scene('Ask me first is chosen', async () => {
  await button('Continue').click()
  await at('autopilot')
  if (!(await page.getByRole('radio', { name: /Ask me first/ }).isChecked())) throw new Error('Ask me first is not chosen')
  await page.getByRole('radio', { name: /^Off/ }).click()
  await button('Continue').click()
  await see('You chose something else but did not save it.')
  await button('Cancel').click()
  await button('Continue').click()
  await at('practice')
})
await scene('The practice review: ask, mark viewed, send, and nothing leaves the page', async () => {
  const before = outward()
  const asked = []
  // index.html copies the drafts of this browser to the server on every load, on every page.
  page.on('request', (request) => request.method() !== 'GET' && !request.url().endsWith('/api/local-state') && asked.push(request.url()))
  await button('Ask now').click()
  await see('When Save fails, nothing tells the caller')
  await button('Request this change').click()
  await see('Change requested')
  await button('Viewed, next step').click()
  await see('7 viewed lines, folded away.')
  await page.reload()
  await see('7 viewed lines, folded away.')
  await button('Send review (1)').click()
  await see('Done. Save returns its error now, with a test.')
  if (asked.length > 0 || outward() !== before) throw new Error(`Something was sent: ${asked.join(', ')}`)
})
await scene('Work, with what is left to set up', async () => {
  await button('Open Work').click()
  await atWork()
  await see('Finish setting up')
  await see('You skipped it. Needed for alerts.')
  await see('Learn the app')
  await go('/')
  await atWork()
  await see('Finish setting up')
  if (page.url().includes('setup')) throw new Error('The setup opened again')
})
await scene('Hide this list', async () => {
  await button('Hide this list').click()
  await gone('Finish setting up')
  await page.reload()
  await page.locator('.sf-inbox').first().waitFor()
  await page.waitForTimeout(500)
  if (await page.getByText('Finish setting up').count()) throw new Error('The list came back')
})
await scene('Settings opens the setup again, at the first step', async () => {
  await go('/?at=settings&section=setup')
  await page.getByRole('link', { name: 'Open the setup again' }).click()
  await at('computer')
  await button('Leave the setup').click()
  await atWork()
})
await scene('Settings says when a machine lacks the bug skills', async () => {
  rmSync(skillOf('dev-vm', 'test'), { recursive: true })
  await go('/?at=settings&section=connections')
  await button('Check now').click()
  await see('skills for fixing bugs are not on it')
  if (skillsOn('dev-vm') !== 2) throw new Error('Looking added the skill')
})
await scene('A click adds them', async () => {
  await button('Add them').click()
  await gone('skills for fixing bugs are not on it')
  if (skillsOn('dev-vm') !== 3) throw new Error('The skill was not added')
})
await finish()
