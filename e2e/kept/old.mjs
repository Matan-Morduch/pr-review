import { BASE } from '../browser.mjs'
import { answers } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

answers([{ match: 'Are you there', text: 'Yes, on the old page too.' }])
const { page, scene, see, go, finish } = await startFlow('kept-old')
const isOld = () => {
  if (!new URL(page.url()).searchParams.has('old')) throw new Error(`it left the old page: ${page.url().replace(BASE, '')}`)
}
const PAGES = {
  '': 'Add project', '&project=ANCR-8052': 'Bugs and automation', '&project=ANCR-5737': 'Old project page', '&project=ANCR-5737&classic=1': 'Lead', '&work=w-aaaa00000d1e': 'Your context', '&work=w-aaaa000a1e27': 'Not a bug: close', '&work=w-aaaa00007a5c': 'Plan it',
  '&start=1': 'A task for Claude', '&start=1&tab=alerts': 'Agreement PDF render failed', '&new=task': 'Plan first', '&today=1': 'Merge stopped', '&prs=1': 'Small cleanup of the date helper', '&merge=1': 'Stop merging', '&agents=1': 'ANCR-5737', '&agent=f819cd87-4327-40fc-abd0-3206f76e1ff2': 'Console', '&improve=1': 'Run feedback review',
}
for (const [address, text] of Object.entries(PAGES))
  await scene(`?old=1${address} still shows the old page`, async () => {
    await go(`/?old=1${address}`)
    await see(text)
    await page.waitForTimeout(800)
    isOld()
  })
await scene('A change inside an old page keeps it old', async () => {
  await go('/?old=1&new=task')
  await page.getByRole('tab', { name: 'Idea' }).click()
  await page.reload()
  await see('New work')
  isOld()
})
await scene('An old page still works: a question to Claude', async () => {
  await go('/?old=1&work=w-aaaa00000d1e')
  await page.getByLabel('Message Claude about this idea').fill('Are you there?')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await see('Yes, on the old page too.')
})
await scene('An old page still works: settings dialog, bell and drawer', async () => {
  await go('/?old=1')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: /Key map/ }).click()
  await see('Next step')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Notifications' }).click()
  await see(/^Blocked on you/)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Show the projects drawer' }).click()
  await see('Improve the tool')
})
await scene('A link on an old page leads to the new place', async () => {
  await page.getByRole('link', { name: 'Merge queue' }).first().click()
  await page.getByRole('heading', { name: 'Activity' }).waitFor()
})
await scene('The new page leads back to the old one', async () => {
  await go('/?item=feature:ANCR-8052')
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('link', { name: 'Open the old page' }).click()
  await see('Bugs and automation')
  isOld()
})
await finish()
