// The walkthrough "From the tests": the plugin is missing on the machine, one click installs it and makes the page, and each kind keeps its own page.
import { answers, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const PAGE = '<!DOCTYPE html><html lang="en"><head><style>:root{color-scheme:light dark}:root[data-theme=dark]{color-scheme:dark}</style></head><body><h1>Refunds of ad-hoc invoices are refused</h1><p><a href="https://github.com/anchor-g/mono/pull/14737/files">H001</a> <a href="https://example.com/x">elsewhere</a></p></body></html>'
answers([
  { match: 'pr-test-evidence.*Output folder: `([^`]+)`', writes: { path: '$1/index.html', text: PAGE }, text: 'Refunds of ad-hoc invoices are refused.', delayMs: 3000 },
  { match: 'explain-diff skill.*to exactly `([^`]+)`', writes: { path: '$1', text: '<!doctype html><html><head><style>main{max-width:900px;margin:0 auto}</style></head><body><main><h1>How the return flow works</h1></main></body></html>' }, text: 'Written.', delayMs: 1000 },
])
const { page, scene, see, go, finish } = await startFlow('kept-walkthrough-tests')
const button = (name) => page.locator('.explain').getByRole('button', { name, exact: true })
const frame = page.frameLocator('.explain-frame')
const installs = () => outward().filter((entry) => entry.to === 'claude-plugin' && entry.args[0] === 'install').length

await scene('From the tests says that its plugin is missing, on which machine, and what the button does', async () => {
  await go('/?pr=14737&tab=walkthrough')
  await see('How does this change work?')
  await button('From the tests').click()
  await see('From the tests is not installed on dev-vm')
  await button('Install and make it').waitFor()
  if (installs() !== 0) throw new Error('installed without a click')
})

await scene('Install and make it installs the plugin, makes the page and shows it', async () => {
  await button('Install and make it').click()
  await see('Claude is reading the tests and writing the page')
  await frame.getByRole('heading', { name: 'Refunds of ad-hoc invoices are refused' }).waitFor({ timeout: 30_000 })
  await button('Generate again').waitFor()
  const runs = outward().filter((entry) => entry.to === 'claude' && entry.prompt?.includes('pr-test-evidence'))
  if (runs.length !== 1) throw new Error(`${runs.length} runs`)
})

await scene('A link of the page opens on GitHub in a new tab, and only when it is in this repository', async () => {
  await page.context().route('https://**/*', (route) => route.fulfill({ body: 'made up' }))
  const [opened] = await Promise.all([page.context().waitForEvent('page'), frame.getByRole('link', { name: 'H001' }).click()])
  if (opened.url() !== 'https://github.com/anchor-g/mono/pull/14737/files') throw new Error(`Opened ${opened.url()}`)
  await opened.close()
  await frame.getByRole('link', { name: 'elsewhere' }).click()
  await page.waitForTimeout(500)
  if (page.context().pages().length !== 1) throw new Error('A page of another site opened')
})

await scene('From the code makes its own page', async () => {
  await button('From the code').click()
  await button('Generate').click()
  await frame.getByRole('heading', { name: 'How the return flow works' }).waitFor({ timeout: 30_000 })
})

await scene('Full screen fills the window with the page, also after a reload, and leaving puts its column back', async () => {
  const widths = async () => ({ column: await frame.locator('main').evaluate((main) => main.getBoundingClientRect().width), page: await frame.locator('html').evaluate((html) => html.clientWidth) })
  const until = async (what, ok) => {
    for (let tries = 0; tries < 50; tries += 1) {
      if (ok(await widths())) return
      await page.waitForTimeout(100)
    }
    throw new Error(`${what}: ${JSON.stringify(await widths())}`)
  }
  const fills = ({ column, page: whole }) => column > 900 && whole - column < 40
  await until('The column is not 900px to begin with', ({ column }) => column === 900)
  await page.getByRole('button', { name: 'Full screen', exact: true }).click()
  await until('Full screen does not fill the window', fills)
  await page.reload()
  await until('A reload in full screen lost the width', fills)
  await page.getByRole('button', { name: 'Leave full screen' }).click()
  await until('Leaving did not put the column back', ({ column }) => column === 900)
})

await scene('Each kind keeps its page while you switch', async () => {
  await button('From the tests').click()
  await frame.getByRole('heading', { name: 'Refunds of ad-hoc invoices are refused' }).waitFor()
})

await scene('A reload keeps the choice', async () => {
  await page.reload()
  await frame.getByRole('heading', { name: 'Refunds of ad-hoc invoices are refused' }).waitFor()
  if ((await button('From the tests').getAttribute('aria-pressed')) !== 'true') throw new Error('The choice is lost')
})
await finish()
