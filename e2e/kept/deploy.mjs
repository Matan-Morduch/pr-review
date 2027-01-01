// The Deploy page with the fake lifecycle (sandbox/bin/yarn.mjs): the waiting list with yours first, the confirm sheet,
// a deploy that streams its output, the chips on the PR page, a freeze and an offline deploy machine.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { startFlow } from '../factory/scene.mjs'

const { page, scene, see, go, api, finish } = await startFlow('kept-deploy')
const root = process.env.E2E_SANDBOX
const is = (found, wanted, what) => {
  if (found !== wanted) throw new Error(`${what}: expected ${wanted}, found ${found}`)
}
const idle = async () => {
  for (let tries = 0; tries < 120; tries += 1) {
    if (!(await api('/deploy')).running) return
    await page.waitForTimeout(500)
  }
  throw new Error('the dry run or deploy did not end')
}
const fakeDeploy = (patch) => {
  const file = path.join(root, 'deploy-fake.json')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...patch }))
}
const pushFreeze = (on) => {
  const clone = path.join(root, 'freeze-clone')
  rmSync(clone, { recursive: true, force: true })
  const env = { ...process.env, GIT_AUTHOR_NAME: 'S', GIT_AUTHOR_EMAIL: 's@example.com', GIT_COMMITTER_NAME: 'S', GIT_COMMITTER_EMAIL: 's@example.com' }
  execFileSync('git', ['clone', '-q', '-b', 'production', path.join(root, 'origin', 'anchor-deployment.git'), clone], { env })
  writeFileSync(path.join(clone, 'deploy-settings.json'), `${JSON.stringify({ deployFreeze: on }, null, 4)}\n`)
  execFileSync('git', ['-C', clone, 'commit', '-qam', on ? 'freeze deploys: sandbox' : 'lift deploy freeze'], { env })
  execFileSync('git', ['-C', clone, 'push', '-q', 'origin', 'production'], { env })
  rmSync(clone, { recursive: true, force: true })
}

await scene('Before it is set up the page is the setup, and Check says what is missing', async () => {
  await go('/?at=deploy')
  await see('1. Choose a machine')
  is(await page.getByRole('button', { name: 'Refresh' }).count(), 0, 'no Refresh before the setup')
  await see('It is not on dev-vm yet.')
  await page.getByLabel('anchor-deployment folder').fill('/nowhere/anchor-deployment')
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await see('In the sandbox the anchor-deployment folder must be inside the sandbox folder')
})

await scene('Clone it puts anchor-deployment next to mono, and Check lists what is missing there', async () => {
  const { cloneTo } = await api('/deploy/setup/look?machine=dev-vm')
  await go('/?at=deploy')
  await page.getByLabel('Machine').selectOption('dev-vm')
  await page.getByRole('button', { name: 'Clone it' }).click()
  await see(cloneTo, page.getByRole('radiogroup', { name: 'Folders found' }))
  is(await page.getByLabel('anchor-deployment folder').inputValue(), cloneTo, 'the folder after the clone')
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await see(`The packages of ${cloneTo} are missing.`)
  await page.getByRole('button', { name: 'Install them' }).waitFor()
  is(await page.getByRole('button', { name: 'Refresh' }).count(), 0, 'still the setup while a check fails')
})

await scene('A missing Slack token is entered on the page and lands in its file on that machine', async () => {
  // The sandbox has no login shell, so its check never misses the token: the answer says it does.
  await page.route('**/api/deploy/setup/check', (route) => route.fulfill({ json: { saved: false, checks: [{ id: 'slack', name: 'Slack token is set', ok: false, fix: 'dev-vm has none yet.', secret: 'deploy-slack' }] } }))
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await page.getByRole('button', { name: 'Enter it…' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Slack token').fill('xoxb-1234567890-made-up')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await sheet.waitFor({ state: 'hidden' })
  is(readFileSync(path.join(root, 'home', 'dev-vm', '.pr-review', 'slack-reporter-token'), 'utf8'), 'xoxb-1234567890-made-up\n', 'the file')
  await page.unroute('**/api/deploy/setup/check')
})

await scene('A folder that passes the check sets Deploy up', async () => {
  await api('/machines', { name: 'MacBook', host: 'macbook', useLast: true })
  await go('/?at=deploy')
  await page.getByLabel('Machine').selectOption('MacBook')
  await page.getByRole('radio').first().check()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await see('Not checked yet')
})

await scene('Refresh lists the waiting commits, yours first, and the menu counts them', async () => {
  await page.getByRole('button', { name: 'Refresh' }).click()
  await see('4 commits wait for production', page)
  const rows = page.getByRole('list', { name: 'Commits that wait for production' }).locator('li')
  is(await rows.count(), 4, 'rows')
  is(await rows.nth(0).locator('.sf-deploy-yours').count(), 1, 'first row is yours')
  is(await rows.nth(1).locator('.sf-deploy-yours').count(), 1, 'second row is yours')
  is(await rows.nth(2).locator('.sf-deploy-yours').count(), 0, 'third row is not yours')
  await see('· 4', page.locator('.sf-place-deploy'))
})

await scene('The PR page of a waiting commit says it is not in production yet', async () => {
  await go('/?pr=14734')
  await see('Not in production yet')
})

await scene('When gh is not logged in on the deploy machine, the dry run says Deploy would fail and Deploy is off', async () => {
  fakeDeploy({ ghAuthFails: true })
  await api('/deploy/refresh', { force: false })
  await idle()
  await go('/?at=deploy')
  await see('Deploy would fail: GitHub login does not work on this machine, and GH_TOKEN is not set in ~/.zshrc.')
  is(await page.getByRole('button', { name: 'Deploy…' }).isDisabled(), true, 'Deploy while gh fails')
  const refused = await api('/deploy/run', { confirm: 'deploy', message: '', force: false, commits: (await api('/deploy')).list.commits.map((commit) => commit.sha) }).then(
    () => null,
    (error) => error.message,
  )
  if (!refused?.includes('Deploy would fail')) throw new Error(`expected the server to refuse, got ${refused}`)
  fakeDeploy({ ghAuthFails: false })
  await api('/deploy/refresh', { force: false })
  await idle()
  await go('/?at=deploy')
  await see('4 commits wait for production', page)
  is(await page.getByText('Deploy would fail').count(), 0, 'the warning after gh is fixed')
  is(await page.getByRole('button', { name: 'Deploy…' }).isDisabled(), false, 'Deploy after gh is fixed')
})

await scene('When lifecycle refuses before it does anything, the card says nothing was deployed', async () => {
  fakeDeploy({ refuseGh: true })
  await page.getByRole('button', { name: 'Deploy…' }).click()
  const sheet = page.getByRole('dialog', { name: 'Deploy to production' })
  await sheet.getByLabel('Type deploy to confirm').fill('deploy')
  await sheet.getByRole('button', { name: 'Deploy 4 commits' }).click()
  // The sheet closes once the deploy has started; before that nothing runs yet and idle() would answer at once.
  await sheet.waitFor({ state: 'hidden' })
  await idle()
  fakeDeploy({ refuseGh: false })
  await go('/?at=deploy')
  const card = page.getByRole('region', { name: 'Last deploy' })
  await see('Nothing was deployed.', card)
  await see('GitHub CLI (`gh`) is installed but not authenticated', card)
  await see('4 commits wait for production', page)
})

await scene('The confirm sheet shows the exact list and deploys only after typing deploy', async () => {
  await go('/?at=deploy')
  await page.getByRole('button', { name: 'Deploy…' }).click()
  const sheet = page.getByRole('dialog', { name: 'Deploy to production' })
  await see('This deploys to production and posts to #production-updates.', sheet)
  is(await sheet.getByRole('list', { name: 'Commits that will deploy' }).locator('li').count(), 4, 'commits in the sheet')
  const confirm = sheet.getByRole('button', { name: 'Deploy 4 commits' })
  is(await confirm.isDisabled(), true, 'confirm before typing')
  await sheet.getByLabel('Type deploy to confirm').fill('deplo')
  is(await confirm.isDisabled(), true, 'confirm with a wrong word')
  await sheet.getByLabel('Type deploy to confirm').fill('deploy')
  await confirm.click()
  await see('— Deploying —', page.locator('.sf-deploy-live'))
  await idle()
  await go('/?at=deploy')
  await see('In production since')
  await see('Nothing to deploy')
})

await scene('After the deploy the PR page says since when it is in production', async () => {
  await go('/?pr=14734')
  await see('In production since')
})

await scene('A freeze turns the banner on and Deploy off', async () => {
  pushFreeze(true)
  await api('/deploy/refresh', { force: false })
  await idle()
  await go('/?at=deploy')
  await see('Deploy freeze is on.')
  is(await page.getByRole('button', { name: 'Deploy…' }).isDisabled(), true, 'Deploy during a freeze')
  pushFreeze(false)
})

await scene('An offline deploy machine refuses a refresh', async () => {
  mkdirSync(path.join(root, 'down'), { recursive: true })
  writeFileSync(path.join(root, 'down', 'macbook'), '')
  const refused = await api('/deploy/refresh', { force: false }).then(
    () => null,
    (error) => error.message,
  )
  rmSync(path.join(root, 'down', 'macbook'))
  if (!refused?.includes('MacBook is offline')) throw new Error(`expected a refusal, got ${refused}`)
})

await finish()
