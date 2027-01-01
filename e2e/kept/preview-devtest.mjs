// A mono frontend PR is dev tested on its preview between your approval and the merge: checks, the list, Fix, the retest by itself, Merge.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, changeWorld, json, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const MARKER = '<!-- fe-preview-comment -->'
const comment = (number) => ({ id: number * 10, author: 'github-actions[bot]', body: `**Frontend preview**\nhttps://pr-${number}.preview.anchor-hq.io (⌘/Ctrl-click to open in a new tab)\n\n${MARKER}`, at: new Date().toISOString() })
const frontend = (name) => [{ path: `packages/frontend/src/contacts/${name}.tsx`, status: 'modified', patch: '@@ -1,1 +1,2 @@\n const a = 1\n+const pending = useFlag("CRM_PENDING_CONTACTS")' }]
const HEAD = 'f1'.padEnd(40, 'a')

changeWorld((world) => {
  world.prs = world.prs.filter((pr) => ![15416, 15417, 15390, 15819, 15846, 15431, 15432].includes(pr.number))
  world.prs.push(
    { repo: 'anchor-g/mono', number: 15416, title: 'F1 show and protect pending contacts [ANCR-5737]', state: 'OPEN', draft: true, base: 'master', head: 'ancr-5737-f1-pending-contacts', sha: HEAD, files: frontend('ContactsList'), checks: 'SUCCESS', comments: [comment(15416)], previewRuns: [{ sha: HEAD, status: 'completed', conclusion: 'success' }] },
    { repo: 'anchor-g/mono', number: 15417, title: 'F2 resend an invitation [ANCR-5737]', state: 'OPEN', draft: false, author: 'dana-dev', base: 'master', head: 'ancr-5737-f2-resend', sha: 'f2'.padEnd(40, 'b'), files: frontend('Resend'), checks: 'SUCCESS', comments: [comment(15417)] },
    { repo: 'anchor-g/mono', number: 15390, title: 'B1 contacts API: pending state [ANCR-5737]', state: 'OPEN', draft: true, base: 'master', head: 'ancr-5737-b1', sha: 'b1'.padEnd(40, 'c'), files: [{ path: 'go/servers/contacts/pending.go', status: 'added', patch: '@@ -0,0 +1,1 @@\n+package contacts' }], checks: 'SUCCESS' },
    { repo: 'anchor-g/mono', number: 15819, title: 'S7 portal invite API [ANCR-5737]', state: 'OPEN', draft: true, base: 'master', head: 'ancr-5737-s7', sha: 'c7'.padEnd(40, 'e'), files: [{ path: 'go/servers/contacts/invite.go', status: 'added', patch: '@@ -0,0 +1,1 @@\n+package contacts' }], checks: 'SUCCESS' },
    { repo: 'anchor-g/mono', number: 15846, title: 'F2b portal invite UI [ANCR-5737]', state: 'OPEN', draft: true, base: 'ancr-5737-s7', head: 'ancr-5737-f2b', sha: 'fb'.padEnd(40, 'f'), files: [...frontend('Invite'), { path: 'go/specs/contacts/work-split.md', status: 'modified', patch: '@@ -1,1 +1,2 @@\n # Split\n+F2b' }], checks: 'SUCCESS' },
  )
  const ticket = world.tickets.find((candidate) => candidate.id === 'ANCR-5737')
  ticket.prs = [...new Set([...(ticket.prs ?? []), 'anchor-g/mono#15416', 'anchor-g/mono#15417', 'anchor-g/mono#15390', 'anchor-g/mono#15819', 'anchor-g/mono#15846'])]
})

const CASES = [
  { id: 'TC-001', title: 'Flag CRM_PENDING_CONTACTS is on for the test business', passed: true, note: 'Turned on for QA Vendor 4411' },
  { id: 'TC-002', title: 'Contacts list shows a Pending badge on invited contacts', passed: true, note: '' },
  { id: 'TC-003', title: 'A pending contact cannot be deleted', passed: false, note: 'the row menu still deletes it' },
]
const BUG = { case: 'TC-003', title: 'Row menu deletes a pending contact', summary: 'The bulk Delete is blocked, but the row menu still deletes a pending contact.', area: 'frontend', sure: true, steps: [{ text: 'Open ⋯ on an invited contact and click Delete', media: 'tc-003.png' }], actual: 'The pending contact is deleted', why: '', expected: 'Delete is hidden or disabled with a tooltip, like the bulk action', dev: '', media: [{ file: 'tc-003.png', caption: 'The row menu' }] }
const caseLines = (cases) => cases.map((entry) => `[case:${entry.id}] ${entry.title}`).join('\n')
answers([
  { match: 'Fix one bug that the dev test found on the preview of pull request #15416', text: json('Fixed and pushed.', { pushed: true, commit: '8be01d4'.padEnd(40, 'd'), summary: 'The row menu hides Delete for a pending contact.', tested: 'yarn jest ContactsList', worktree: '/home/x/pr-review-work/preview-fix/pr-15416' }), push: { number: 15416, name: 'fix-tc-003', files: frontend('RowMenu') }, delayMs: 500 },
  { match: 'This is a retest after a fix.*pull request #15416|pull request #15416.*This is a retest after a fix', tools: [{ text: caseLines([CASES[2], CASES[1]]) }], stepMs: 200, delayMs: 3000, text: json('All green.', { branch: 'devtest/preview-15416', runUrl: 'https://github.com/anchor-g/playwright-e2e/actions/runs/2', video: '', passed: 2, failed: 0, reachable: true, cases: [{ ...CASES[2], passed: true, note: '' }, CASES[1]], bugs: [], questions: [], setup: '' }) },
  { match: 'Dev test pull request #15416', tools: [{ text: `Reading the diff.\n${caseLines(CASES)}` }, { text: '[case-pass:TC-001]' }], stepMs: 300, delayMs: 5000, text: json('One bug.', { branch: 'devtest/preview-15416', runUrl: 'https://github.com/anchor-g/playwright-e2e/actions/runs/1', video: '', passed: 2, failed: 1, reachable: true, cases: CASES, bugs: [BUG], questions: [], setup: 'QA Vendor 4411' }) },
  { match: '^This is the preview dev test of the PR review app\\. PR #15416 ', text: json('Merged master in.', { result: 'pushed', logicChanged: false, summary: 'Kept both menus.' }), push: { number: 15416, name: 'merge-master', set: { mergeable: 'MERGEABLE' }, files: frontend('RowMenu') }, delayMs: 2500 },
  { match: '^This is the preview dev test of the PR review app\\. PR #15431 ', text: json('Merged master in.', { result: 'pushed', logicChanged: false, summary: 'Kept both role filters.' }), push: { number: 15431, name: 'merge-master', set: { mergeable: 'MERGEABLE' }, files: frontend('RolesFilter') }, delayMs: 2500 },
  { match: '^This is the preview dev test of the PR review app\\. PR #15432 ', text: json('Stopped.', { result: 'stopped', logicChanged: false, summary: 'Both sides rewrote the roles query.' }), delayMs: 300 },
  { match: 'Dev test pull request #15431', text: json('All green.', { branch: 'devtest/preview-15431', runUrl: '', video: '', passed: 1, failed: 0, reachable: true, cases: [{ id: 'TC-001', title: 'Roles filter keeps Owner', passed: true, note: '' }], bugs: [], questions: [], setup: '' }) },
  { match: 'Dev test pull request #15430', text: json('All green.', { branch: 'devtest/preview-15430', runUrl: '', video: '', passed: 1, failed: 0, reachable: true, cases: [{ id: 'TC-001', title: 'Roles column shows Owner', passed: true, note: '' }], bugs: [], questions: [], setup: '' }) },
  { match: 'could not be tested because of a setup problem.*pull request #15433|pull request #15433.*could not be tested because of a setup problem', tools: [{ text: '[case:TC-001] Flags CRM_TEAM_CONTACTS_SYNC_UI and CRM_TEAM_CONTACTS_SYNC are on for the test vendor' }], stepMs: 200, delayMs: 1500, text: json('All green.', { branch: '', runUrl: '', video: '', passed: 1, failed: 0, reachable: true, cases: [{ id: 'TC-001', title: 'Flags CRM_TEAM_CONTACTS_SYNC_UI and CRM_TEAM_CONTACTS_SYNC are on for the test vendor', passed: true, note: 'Opened for QA Vendor 4411' }], bugs: [], questions: [], setup: '' }) },
  { match: 'Dev test pull request #15433', tools: [{ text: '[case:TC-001] Flags CRM_TEAM_CONTACTS_SYNC_UI and CRM_TEAM_CONTACTS_SYNC are on for the test vendor\n[case:TC-002] Sync shows the team contacts\n[case-setup:TC-001] no Backoffice token on this machine' }], stepMs: 200, delayMs: 1500, text: json('One setup problem.', { branch: '', runUrl: '', video: '', passed: 1, failed: 1, reachable: true, cases: [{ id: 'TC-001', title: 'Flags CRM_TEAM_CONTACTS_SYNC_UI and CRM_TEAM_CONTACTS_SYNC are on for the test vendor', passed: false, kind: 'setup', note: 'The UI flag has no record on demo and opening it needs a Backoffice token this machine lacks.' }, { id: 'TC-002', title: 'Sync shows the team contacts', passed: true, note: '' }], bugs: [], questions: [], setup: '' }) },
  { match: 'Dev test pull request #15434', tools: [{ text: '[case:TC-001] Flag CRM_ROLES_TOOLTIP is on for the test vendor\n[case:TC-002] Owner row shows the roles tooltip' }], stepMs: 200, delayMs: 1500, text: json('All green.', { branch: '', runUrl: '', video: '', passed: 2, failed: 0, reachable: true, cases: [{ id: 'TC-001', title: 'Flag CRM_ROLES_TOOLTIP is on for the test vendor', passed: true, note: '', media: [{ file: 'tc-001-flag.png', caption: 'Dashboard with the flag on' }] }, { id: 'TC-002', title: 'Owner row shows the roles tooltip', passed: true, note: '', media: [{ file: 'tc-002-tooltip.png', caption: 'Tooltip open on the Owner row' }] }], bugs: [], questions: [], setup: '' }) },
  { match: 'Record two short videos of pull request #15434', stepMs: 200, delayMs: 3000, text: json('Two videos.', { videos: [{ kind: 'new', file: 'flag-on.mp4', title: 'The roles tooltip on every role', seconds: 95, problem: '' }, { kind: 'off', file: 'flag-off.mp4', title: 'The roles column as it is today', seconds: 48, problem: 'The Owner row has an empty space where the icon was' }], note: '' }) },
  { match: 'Dev test pull request #15417', text: json('One bug.', { branch: 'devtest/preview-15417', runUrl: '', video: '', passed: 0, failed: 1, reachable: true, cases: [{ id: 'TC-001', title: 'Resend shows a toast', passed: false, note: 'no toast' }], bugs: [{ case: 'TC-001', title: 'No toast after resend', summary: 'Resending shows nothing.', area: 'frontend', sure: true, steps: [], actual: 'Nothing happens', why: '', expected: 'An Invitation sent toast', dev: '', media: [] }], questions: [], setup: '' }) },
])

const { page, scene, see, go, api, tick, finish } = await startFlow('kept-preview-devtest')
const card = page.getByRole('region', { name: 'Preview test' })
const list = card.getByRole('list', { name: 'What it tests' })
const progress = card.getByRole('status', { name: 'Progress of the fix' })
const line = (title) => list.locator('details', { hasText: title })
const is = (found, wanted, what) => {
  if (found !== wanted) throw new Error(`${what}: expected ${wanted}, found ${found}`)
}
const until = async (what, check, ms = 30_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(250)) if (await check()) return
  throw new Error(`Did not happen: ${what}`)
}
const view = (number) => api(`/preview-test?ref=${encodeURIComponent(`anchor-g/mono#${number}`)}`)
const merge = card.getByRole('button', { name: 'Merge', exact: true })
const bar = page.getByRole('region', { name: 'State of this PR' })
const rest = page.getByRole('region', { name: 'Everything else about this PR' })
const openList = async () => {
  if (!(await rest.isVisible())) await bar.getByRole('button', { name: /^\d+ more/ }).click()
}
page.on('dialog', (dialog) => {
  throw new Error(`A browser dialog opened: ${dialog.message()}`)
})
// While it merges the card has no second Merge and nothing that changes the test.
const frozen = async (what) => {
  await card.getByText('Merging…', { exact: true }).waitFor({ timeout: 15_000 })
  for (const name of ['Merge', 'Merge anyway', 'Merge without testing', 'Test again', 'Check again', 'Also test…', 'Fix it in this PR', 'Remove this line', 'Retest this line', 'Not a bug']) is(await card.getByRole('button', { name, exact: true }).count(), 0, `${name} ${what}`)
}
const stopMerging = async () => {
  await bar.getByRole('button', { name: 'Stop merging' }).first().click()
  await until('out of the queue', async () => !(await api('/merge-queue')).entries.some((entry) => entry.number === 15416 && entry.state === 'queued'), 15_000)
  await card.getByText('Merging…', { exact: true }).waitFor({ state: 'detached' })
}
await api('/hub?fresh=1')

await scene('A frontend PR with a preview offers Test on preview, which approves nothing, instead of approve and merge', async () => {
  await go('/?pr=15416')
  await openList()
  await rest.getByRole('button', { name: 'Test on preview' }).waitFor()
  await see('pr-15416.preview.anchor-hq.io', rest)
  const more = page.getByRole('button', { name: 'More about this PR' })
  const menu = page.locator('.sf-menu-list')
  await more.click()
  is(await menu.getByRole('button', { name: /^Approve and merge/ }).count(), 0, 'approve-and-merge items')
  await menu.getByRole('button', { name: 'Test on preview' }).waitFor()
  await more.click()
  await menu.waitFor({ state: 'hidden' })
})

await scene('An open backend PR of the ticket stops it, and the card says which', async () => {
  await openList()
  await rest.getByRole('button', { name: 'Test on preview' }).click()
  await card.getByText('Did not start').waitFor({ timeout: 20_000 })
  await see('#15390 B1 contacts API', card)
  const said = await card.getByRole('list', { name: 'Checks before it starts' }).innerText()
  for (const later of ['#15417', '#15819', '#15846']) if (said.includes(later)) throw new Error(`The backend check names ${later}: a frontend PR or a backend PR after this one`)
  await card.getByRole('button', { name: 'Test anyway' }).waitFor()
  is((await view(15416)).test.runs.length, 0, 'runs started')
  is(outward().filter((entry) => entry.to === 'claude').length, 0, 'Claude runs')
})

await scene('Test anyway skips only the backend check: a preview that does not answer still stops it', async () => {
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15416), { previewDown: true }))
  await card.getByRole('button', { name: 'Test anyway' }).click()
  await see('Backend check skipped by you', card)
  await card.getByText('Preview not reachable').waitFor({ timeout: 20_000 })
  is((await view(15416)).test.phase, 'blocked', 'phase with the preview down')
  is((await view(15416)).test.runs.length, 0, 'runs started')
  is(await card.getByRole('button', { name: 'Test anyway' }).count(), 0, 'Test anyway once the backend check was skipped')
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15416), { previewDown: false }))
})

const TOKEN = path.join(process.env.E2E_SANDBOX, 'home', 'dev-vm', '.pr-review', 'demo-backoffice-token')

await scene('No demo Backoffice token on the machine stops it, and it can be entered there', async () => {
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15390), { state: 'MERGED', mergedAt: new Date().toISOString() }))
  await api('/hub?fresh=1')
  rmSync(TOKEN)
  await card.getByRole('button', { name: 'Check again' }).click()
  await see('No demo Backoffice token on dev-vm', card)
  await see('Backoffice token', card.getByRole('list', { name: 'Checks before it starts' }))
  await card.getByText('Did not start').waitFor()
  is((await view(15416)).test.phase, 'blocked', 'phase without a token')
  is((await view(15416)).test.runs.length, 0, 'runs started')
  is(outward().filter((entry) => entry.to === 'claude').length, 0, 'Claude runs')
  await card.getByRole('button', { name: 'Check again' }).waitFor()
  await card.getByRole('button', { name: 'Enter it…' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Demo Backoffice key').fill('not one')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await see('This is not a Backoffice key.', sheet)
  await sheet.getByLabel('Demo Backoffice key').fill('made-up-token-that-is-long-enough')
})

await scene('The entered token is in its file on that machine, and nowhere else', async () => {
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  is(readFileSync(TOKEN, 'utf8'), 'made-up-token-that-is-long-enough\n', 'the file')
  is(statSync(TOKEN).mode & 0o777, 0o600, 'who can read it')
  if ((await page.content()).includes('made-up-token-that')) throw new Error('The token is still on the page')
})

await scene('With the backend merged and the preview reachable it starts at once and shows the list grey', async () => {
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15390), { state: 'MERGED', mergedAt: new Date().toISOString() }))
  await api('/hub?fresh=1')
  await card.getByRole('button', { name: 'Check again' }).click()
  await line('A pending contact cannot be deleted').waitFor({ timeout: 30_000 })
  is(await line('Contacts list shows a Pending badge').getAttribute('class'), 'pt-line grey', 'a line not tested yet')
  await until('the flag line turned green while it runs', async () => (await line('Flag CRM_PENDING_CONTACTS').getAttribute('class')) === 'pt-line green')
  is(await merge.isDisabled(), true, 'Merge while it runs')
})

await scene('The lines turn green and red; a red line opens to what went wrong, the pictures and the buttons', async () => {
  await until('the run finished', async () => (await line('A pending contact cannot be deleted').getAttribute('class')) === 'pt-line red', 40_000)
  const run = (await view(15416)).test.runs[0]
  mkdirSync(path.join(process.env.E2E_SANDBOX, 'data', 'media', run), { recursive: true })
  writeFileSync(path.join(process.env.E2E_SANDBOX, 'data', 'media', run, 'tc-003.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
  await line('A pending contact cannot be deleted').locator('summary').click()
  const open = line('A pending contact cannot be deleted')
  await see('The pending contact is deleted', open)
  await see('Delete is hidden or disabled with a tooltip', open)
  await see('Pictures (1)', open)
  for (const name of ['Fix it in this PR', 'Not a bug', 'Ask…']) await open.getByRole('button', { name }).waitFor()
  await see('2 of 3 pass · 1 bug', card)
  is(await merge.isDisabled(), true, 'Merge with a bug open')
})

await scene('Merge anyway asks in the page first; while it merges the card says Merging… and offers nothing that changes the test; Stop merging gives it all back', async () => {
  const anyway = card.getByRole('button', { name: 'Merge anyway', exact: true })
  await anyway.click()
  const ask = card.getByRole('group', { name: 'Merge anyway?' })
  await see('1 line is not green. Merge anyway? It goes to the merge queue like any PR.', ask)
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await ask.waitFor({ state: 'detached' })
  is((await api('/merge-queue')).entries.filter((entry) => entry.number === 15416).length, 0, 'queued by Cancel')
  await anyway.click()
  await ask.getByRole('button', { name: 'Merge anyway' }).click()
  await until('queued', async () => (await api('/merge-queue')).entries.some((entry) => entry.number === 15416 && entry.state === 'queued'), 15_000)
  await frozen('while it merges')
  await see('Merging with 1 line not green', card)
  is(outward().filter((entry) => entry.to === 'github' && entry.action === 'merge').length, 0, 'merges by itself')
  await stopMerging()
  // The queue marked the draft ready; the rest of the flow merges it from a draft again.
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15416), { draft: true }))
  await merge.waitFor()
  for (const name of ['Merge anyway', 'Also test…', 'Fix it in this PR']) await card.getByRole('button', { name, exact: true }).waitFor()
})

await scene('Also test… and Remove change the list for the next run', async () => {
  await card.getByRole('button', { name: 'Also test…' }).click()
  await card.getByLabel('Also test').fill('Layout at mobile width')
  await card.getByRole('button', { name: 'Add', exact: true }).click()
  await line('Layout at mobile width').waitFor()
  await line('Layout at mobile width').locator('summary').click()
  await see('added · tested in the next run', line('Layout at mobile width'))
  await line('Layout at mobile width').getByRole('button', { name: 'Remove this line' }).click()
  await line('Layout at mobile width').waitFor({ state: 'detached' })
  await line('Contacts list shows a Pending badge').locator('summary').click()
  await line('Contacts list shows a Pending badge').getByRole('button', { name: 'Remove this line' }).click()
  await card.getByText('Removed:').waitFor()
  is(await line('Contacts list shows a Pending badge').count(), 0, 'the removed line')
  await card.getByRole('button', { name: 'Restore' }).click()
  await line('Contacts list shows a Pending badge').waitFor()
})

await scene('Fix it in this PR: one commit on its branch, the line turns yellow until the preview runs it', async () => {
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15416), { previewRuns: [{ sha: HEAD, status: 'completed', conclusion: 'success' }] }))
  await line('A pending contact cannot be deleted').getByRole('button', { name: 'Fix it in this PR' }).click()
  await until('the fix pushed', async () => (await line('A pending contact cannot be deleted').innerText()).includes('fixed · waiting for the new preview'), 30_000)
  is(await line('A pending contact cannot be deleted').getAttribute('class'), 'pt-line yellow', 'the fixed line')
  const fix = outward().filter((entry) => entry.to === 'claude' && /Fix one bug that the dev test found/.test(entry.prompt))
  is(fix.length, 1, 'fix runs')
  for (const words of ['[ANCR-5737] summary', 'Never pass --no-verify', 'push-pr-branch.cjs', 'ancr-5737-f1-pending-contacts']) if (!fix[0].prompt.includes(words)) throw new Error(`The fix prompt lacks ${words}`)
  await progress.getByText('Fixed. Waiting for the new preview').waitFor()
  // GitHub builds no preview for a PR with merge conflicts, so waiting would never end.
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15416), { mergeable: 'CONFLICTING' }))
  await tick('preview-tests')
  await progress.getByText('Fixed, but not tested again: merge conflicts').waitFor({ timeout: 15_000 })
  await progress.getByRole('button', { name: 'Fix conflicts with Claude' }).waitFor()
  await see('fixed · not tested again: merge conflicts', line('A pending contact cannot be deleted'))
  const size = page.viewportSize()
  await page.setViewportSize({ width: size.width, height: 460 })
  await card.locator('footer').scrollIntoViewIfNeeded()
  await page.mouse.move(700, 300)
  await page.mouse.wheel(0, 2000)
  await page.waitForTimeout(300)
  const top = await progress.evaluate((node) => ({ top: node.getBoundingClientRect().top, seen: node.contains(document.elementFromPoint(node.getBoundingClientRect().left + 60, node.getBoundingClientRect().top + 30)) }))
  if (top.top < 0 || !top.seen) throw new Error(`The progress of the fix scrolled away: ${JSON.stringify(top)}`)
  await page.screenshot({ path: path.join(process.env.TMPDIR ?? '/tmp', 'pr-review-shots', 'fix-progress-scrolled.png') })
  await page.setViewportSize(size)
  await page.getByRole('radio', { name: 'Preview test · stopped' }).or(page.getByRole('tab', { name: 'Preview test · stopped' })).or(page.getByRole('button', { name: 'Preview test · stopped' })).first().waitFor()
  is((await view(15416)).test.runs.length, 1, 'runs while the preview still shows the old commit')
  is(await merge.isDisabled(), true, 'Merge with a fix waiting')
})

await scene('On the other tabs the bar says that the fix is stopped, and takes you there', async () => {
  await go('/?pr=15416&tab=changes')
  await openList()
  await page.getByText('Fixed, but not tested again: merge conflicts').first().waitFor()
  await page.getByRole('button', { name: 'See where it is' }).first().click()
  await progress.waitFor()
})

await scene('Fix conflicts with Claude works there too, and then it goes on by itself', async () => {
  execFileSync('git', ['-C', path.join(process.env.E2E_SANDBOX, 'origin', 'anchor-g', 'mono'), 'branch', '-f', 'ancr-5737-f1-pending-contacts', 'master'])
  await progress.getByRole('button', { name: 'Fix conflicts with Claude' }).click()
  await progress.getByText('Fixed. Claude is resolving merge conflicts').waitFor({ timeout: 10_000 })
  await progress.getByRole('link', { name: 'Watch' }).waitFor()
  await until('the conflict fix pushed', async () => (await view(15416)).test.conflictFix?.state === 'pushed', 30_000)
  await tick('preview-tests')
  await progress.getByText('Fixed. Waiting for the new preview').waitFor({ timeout: 15_000 })
  await until('no conflict any more', async () => (await view(15416)).test.retest?.stuck === false, 15_000)
  is((await view(15416)).test.runs.length, 1, 'runs before the new preview')
})

await scene('Once the preview runs the fix commit, the fixed line and the green ones run again by themselves', async () => {
  const sha = (await api('/hub?fresh=1')).projects.flatMap((project) => project.prs).find((pr) => pr.number === 15416).headSha
  if (sha === HEAD) throw new Error('the fix did not move the head commit')
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15416), { previewRuns: [{ sha: HEAD, status: 'completed', conclusion: 'success' }, { sha, status: 'completed', conclusion: 'success', at: new Date().toISOString() }] }))
  await tick('preview-tests')
  await until('the retest started', async () => (await view(15416)).test.runs.length === 2, 15_000)
  const retests = () => outward().filter((entry) => entry.to === 'claude' && /This is a retest after a fix/.test(entry.prompt))
  await until('the retest reached Claude', async () => retests().length > 0, 15_000)
  const retest = retests()
  is(retest.length, 1, 'retests started by the app')
  if (!/TC-003: A pending contact cannot be deleted/.test(retest[0].prompt) || !/TC-002/.test(retest[0].prompt)) throw new Error('the retest is not the fixed line plus the green ones')
  await progress.getByText('Testing the fix again').waitFor({ timeout: 10_000 })
  await until('the line is green after the retest', async () => (await line('A pending contact cannot be deleted').getAttribute('class')) === 'pt-line green', 40_000)
  await see('3 of 3 pass', card)
  await progress.getByText('Fixed, tested again, and it works').waitFor()
})

await scene('Merge is enabled when every line is green, and it is the merge queue on your click', async () => {
  await until('Merge enabled', async () => !(await merge.isDisabled()))
  is(await card.getByRole('button', { name: 'Merge anyway', exact: true }).count(), 0, 'Merge anyway next to an enabled Merge')
  await merge.click()
  await until('queued', async () => (await api('/merge-queue')).entries.some((entry) => entry.number === 15416), 15_000)
  is(outward().filter((entry) => entry.to === 'github' && entry.action === 'merge').length, 0, 'merges by itself')
  await frozen('after Merge')
  is(await card.locator('.pt-merge-note').count(), 0, 'a note on a merge after a full pass')
  await stopMerging()
  await merge.waitFor()
  await card.getByRole('button', { name: 'Test again' }).waitFor()
})

await scene('Merge without testing: always there on your PR, the plain merge queue, and the card says it merged untested', async () => {
  changeWorld((world) => {
    world.prs.push({ repo: 'anchor-g/mono', number: 15436, title: 'F10 contacts empty state [ANCR-5737]', state: 'OPEN', draft: true, base: 'master', head: 'ancr-5737-f10-empty', sha: 'fa'.padEnd(40, '1'), files: frontend('EmptyState'), checks: 'SUCCESS', mergeable: 'MERGEABLE', comments: [comment(15436)], previewRuns: [{ sha: 'fa'.padEnd(40, '1'), status: 'completed', conclusion: 'success' }] })
    world.tickets.find((candidate) => candidate.id === 'ANCR-5737').prs.push('anchor-g/mono#15436')
  })
  await api('/hub?fresh=1')
  await go('/?pr=15436')
  await openList()
  await rest.getByRole('button', { name: 'Test on preview' }).waitFor()
  const more = page.getByRole('button', { name: 'More about this PR' })
  await more.click()
  await page.locator('.sf-menu-list').getByRole('button', { name: /Approve & merge without preview test/ }).waitFor()
  await more.click()
  await openList()
  await rest.getByRole('button', { name: 'Merge without testing' }).click()
  await until('queued', async () => (await api('/merge-queue')).entries.some((entry) => entry.number === 15436), 15_000)
  await see('Merging without the preview test', rest)
  for (const name of ['Test on preview', 'Merge without testing']) is(await rest.getByRole('button', { name, exact: true }).count(), 0, `${name} while it merges`)
  is(outward().filter((entry) => entry.to === 'claude' && /Dev test pull request #15436/.test(entry.prompt)).length, 0, 'preview test runs')
  await until('merged', async () => {
    await tick('merge-queue')
    return (await api('/merge-queue')).entries.some((entry) => entry.number === 15436 && entry.state === 'merged')
  }, 30_000)
  await see('Merged without the preview test', rest)
  is(await rest.getByRole('button').count(), 0, 'buttons in the list once merged')
})

await scene('A PR with backend code of its own gets no preview card and the normal approve and merge', async () => {
  changeWorld((world) => {
    world.prs.push({
      repo: 'anchor-g/mono', number: 15437, title: 'Relationships: pending state end to end [ANCR-5737]', state: 'OPEN', draft: false, base: 'master', head: 'ancr-5737-mixed', sha: 'fb'.padEnd(40, '2'), checks: 'SUCCESS', comments: [comment(15437)], previewRuns: [{ sha: 'fb'.padEnd(40, '2'), status: 'completed', conclusion: 'success' }],
      files: [...frontend('Relationships'), { path: 'go/servers/relationships/api/pending.go', status: 'modified', patch: '@@ -1,1 +1,2 @@\n package api\n+const pending = 1' }, { path: 'go/lint-ratchet.json', status: 'modified', patch: '@@ -1,1 +1,1 @@\n-{}\n+{}' }],
    })
    world.tickets.find((candidate) => candidate.id === 'ANCR-5737').prs.push('anchor-g/mono#15437')
  })
  await api('/hub?fresh=1')
  is((await view(15437)).offered, false, 'the preview test offered on a PR with backend code')
  await go('/?pr=15437')
  const more = page.getByRole('button', { name: 'More about this PR' })
  await more.click()
  const menu = page.locator('.sf-menu-list')
  await menu.getByRole('button', { name: /^Approve and merge/ }).waitFor()
  is(await menu.getByRole('button', { name: /test on preview/i }).count(), 0, 'Test on preview in the menu')
  await more.click()
  await page.waitForTimeout(1000)
  is(await card.count(), 0, 'the preview card')
})

await scene("A teammate's PR shows its bug with Request a change instead of Fix", async () => {
  await go('/?pr=15417')
  await openList()
  await rest.getByRole('button', { name: 'Test on preview' }).click()
  await line('Resend shows a toast').waitFor({ timeout: 30_000 })
  await until('the bug', async () => (await line('Resend shows a toast').getAttribute('class')) === 'pt-line red', 30_000)
  await line('Resend shows a toast').locator('summary').click()
  is(await line('Resend shows a toast').getByRole('button', { name: 'Fix it in this PR' }).count(), 0, 'Fix buttons')
  await line('Resend shows a toast').getByRole('button', { name: 'Request a change' }).click()
  await line('Resend shows a toast').getByRole('button', { name: 'Change requested' }).waitFor()
  await line('Resend shows a toast').getByRole('button', { name: 'Not a bug' }).click()
  await until('marked', async () => (await line('Resend shows a toast').getAttribute('class')) === 'pt-line not-a-bug')
  is(await merge.count(), 0, "Merge on a teammate's PR")
})

await scene('A preview that does not answer stops it', async () => {
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15417), { previewDown: true }))
  await card.getByRole('button', { name: 'Test again' }).click()
  await card.getByText('Preview not reachable').waitFor({ timeout: 20_000 })
})

await scene('Test anyway on your own PR starts it with the backend not merged, and the run keeps it as skipped', async () => {
  changeWorld((world) => {
    world.prs.push(
      { repo: 'anchor-g/mono', number: 15400, title: 'B2 contacts roles API [ANCR-5737]', state: 'OPEN', draft: true, base: 'master', head: 'ancr-5737-b2', sha: 'b2'.padEnd(40, 'c'), files: [{ path: 'go/servers/contacts/roles.go', status: 'added', patch: '@@ -0,0 +1,1 @@\n+package contacts' }], checks: 'SUCCESS' },
      { repo: 'anchor-g/mono', number: 15420, title: 'F4 contact roles UI [ANCR-5737]', state: 'OPEN', draft: true, base: 'master', head: 'ancr-5737-f4-roles', sha: 'f4'.padEnd(40, 'a'), files: frontend('Roles'), checks: 'SUCCESS', comments: [comment(15420)] },
    )
    world.tickets.find((candidate) => candidate.id === 'ANCR-5737').prs.push('anchor-g/mono#15400', 'anchor-g/mono#15420')
  })
  await api('/hub?fresh=1')
  await go('/?pr=15420')
  await openList()
  await rest.getByRole('button', { name: 'Test on preview' }).click()
  await card.getByText('Did not start').waitFor({ timeout: 20_000 })
  await see('#15400 B2 contacts roles API', card)
  await card.getByRole('button', { name: 'Test anyway' }).click()
  await until('it started', async () => (await view(15420)).test.phase === 'testing', 20_000)
  await see('Backend check skipped by you', card)
  is((await view(15420)).test.checks.find((check) => check.name === 'backend').skipped, true, 'the backend check kept on the run as skipped')
})

await scene('A PR with merge conflicts gets no preview build: the card says so at once, and starts by itself once rebased', async () => {
  const OLD = 'c78cd03'.padEnd(40, '1')
  const CONFLICTED = '24f87f2'.padEnd(40, '2')
  const REBASED = 'a9b8c7d'.padEnd(40, '3')
  const earlier = new Date(Date.now() - 3 * 86_400_000).toISOString()
  changeWorld((world) => {
    Object.assign(world.prs.find((pr) => pr.number === 15400), { state: 'MERGED', mergedAt: new Date().toISOString() })
    world.prs.push({ repo: 'anchor-g/mono', number: 15430, title: 'F5 roles column [ANCR-5737]', state: 'OPEN', draft: true, base: 'master', head: 'ancr-5737-f5-roles-column', sha: CONFLICTED, files: frontend('RolesColumn'), checks: null, mergeable: 'CONFLICTING', comments: [comment(15430)], previewRuns: [{ sha: OLD, status: 'completed', conclusion: 'success', at: earlier }] })
    world.tickets.find((candidate) => candidate.id === 'ANCR-5737').prs.push('anchor-g/mono#15430')
  })
  await api('/hub?fresh=1')
  await go('/?pr=15430')
  await openList()
  await rest.getByRole('button', { name: 'Test on preview' }).click()
  await card.getByText('Blocked: merge conflicts').waitFor({ timeout: 20_000 })
  await see("#15430 has merge conflicts with master, so GitHub won't build a preview of 24f87f2. The live preview is c78cd03. Fix the conflicts and push", card)
  is(await card.getByText('Waiting for the preview').count(), 0, 'Waiting for the preview while it has conflicts')
  await card.getByRole('button', { name: 'Check again' }).waitFor()
  is((await view(15430)).test.phase, 'waiting', 'phase: still watched for a rebased commit')
  is((await view(15430)).working, false, 'working while it has conflicts')
  await tick('preview-tests')
  await page.waitForTimeout(1000)
  is((await view(15430)).test.runs.length, 0, 'runs while it has conflicts')
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15430), { sha: REBASED, mergeable: 'MERGEABLE', previewRuns: [{ sha: OLD, status: 'completed', conclusion: 'success', at: earlier }, { sha: REBASED, status: 'in_progress', conclusion: null, at: new Date().toISOString() }] }))
  await tick('preview-tests')
  await see('Waiting for the preview to build a9b8c7d. The live preview is c78cd03.', card)
  await card.getByText('Blocked: merge conflicts').waitFor({ state: 'detached' })
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15430), { previewRuns: [{ sha: REBASED, status: 'completed', conclusion: 'success', at: new Date().toISOString() }] }))
  await tick('preview-tests')
  await until('it started by itself on the rebased commit', async () => (await view(15430)).test.phase === 'testing', 20_000)
  is((await view(15430)).test.testedSha, REBASED, 'tested commit')
  await line('Roles column shows Owner').waitFor({ timeout: 30_000 })
})

// Its branch is on the made-up GitHub, so the PR's session gets a checkout of it.
const conflicting = (number, title, head, sha, liveSha) => {
  execFileSync('git', ['-C', path.join(process.env.E2E_SANDBOX, 'origin', 'anchor-g', 'mono'), 'branch', head, 'master'])
  changeWorld((world) => {
    world.prs.push({ repo: 'anchor-g/mono', number, title, state: 'OPEN', draft: true, base: 'master', head, sha, files: frontend('RolesFilter'), checks: null, mergeable: 'CONFLICTING', comments: [comment(number)], previewRuns: [{ sha: liveSha, status: 'completed', conclusion: 'success', at: new Date(Date.now() - 86_400_000).toISOString() }] })
    world.tickets.find((candidate) => candidate.id === 'ANCR-5737').prs.push(`anchor-g/mono#${number}`)
  })
}

await scene('Fix conflicts with Claude: the merge queue’s conflict fix merges master in and pushes, then the test starts by itself once the preview is built', async () => {
  const CONFLICTED = '5c0ffee'.padEnd(40, '4')
  conflicting(15431, 'F6 roles filter [ANCR-5737]', 'ancr-5737-f6-roles-filter', CONFLICTED, 'c78cd03'.padEnd(40, '1'))
  await api('/hub?fresh=1')
  await go('/?pr=15431')
  await openList()
  await rest.getByRole('button', { name: 'Test on preview' }).click()
  await card.getByText('Blocked: merge conflicts').waitFor({ timeout: 20_000 })
  await card.getByRole('button', { name: 'Fix conflicts with Claude' }).click()
  await card.getByText('Claude is resolving the conflicts…').waitFor({ timeout: 10_000 })
  is(await card.getByRole('link', { name: 'Watch' }).getAttribute('href'), `?at=activity&run=${encodeURIComponent('anchor-g/mono#15431')}`, 'the link to the run')
  is(await card.getByRole('button', { name: 'Fix conflicts with Claude' }).count(), 0, 'the button while Claude works')
  await card.getByRole('button', { name: 'Check again' }).waitFor()
  const fixes = () => outward().filter((entry) => entry.to === 'claude' && /^This is the preview dev test of the PR review app\. PR #15431 /.test(entry.prompt))
  // The card says so before Claude has started on the machine.
  await until('the conflict fix reached Claude', () => fixes().length > 0, 10_000)
  const asked = fixes()
  is(asked.length, 1, 'conflict fixes started')
  for (const words of ['`git merge --no-commit origin/master`', 'push the branch (no force push)', 'never `--no-verify`', '"result": "pushed" | "stopped" | "blocked" | "hook-blocked"']) if (!asked[0].prompt.includes(words)) throw new Error(`The conflict fix prompt lacks ${words}`)
  await until('the fix answered', async () => (await view(15431)).conflictFix?.show !== 'running', 20_000)
  is((await view(15431)).test.conflictFix.state, 'pushed', 'the conflict fix')
  const pushed = (await api('/hub?fresh=1')).projects.flatMap((project) => project.prs).find((pr) => pr.number === 15431).headSha
  if (pushed === CONFLICTED) throw new Error('the conflict fix did not move the head commit')
  await tick('preview-tests')
  await card.getByText('Blocked: merge conflicts').waitFor({ state: 'detached', timeout: 10_000 })
  await see(`Waiting for the preview build of ${pushed.slice(0, 7)} to start`, card)
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === 15431), { previewRuns: [{ sha: pushed, status: 'completed', conclusion: 'success', at: new Date().toISOString() }] }))
  await tick('preview-tests')
  await until('it started by itself on the merged commit', async () => (await view(15431)).test.phase === 'testing', 20_000)
  is((await view(15431)).test.testedSha, pushed, 'tested commit')
  await line('Roles filter keeps Owner').waitFor({ timeout: 30_000 })
  is(outward().filter((entry) => entry.to === 'github' && entry.action === 'merge' && entry.pr !== 'anchor-g/mono#15436').length, 0, 'merges by itself, other than your Merge without testing')
})

await scene('A conflict Claude cannot resolve safely says why on the line, and keeps Check again', async () => {
  conflicting(15432, 'F7 roles export [ANCR-5737]', 'ancr-5737-f7-roles-export', '7e57ed0'.padEnd(40, '5'), 'c78cd03'.padEnd(40, '1'))
  await api('/hub?fresh=1')
  await go('/?pr=15432')
  await openList()
  await rest.getByRole('button', { name: 'Test on preview' }).click()
  await card.getByText('Blocked: merge conflicts').waitFor({ timeout: 20_000 })
  await card.getByRole('button', { name: 'Fix conflicts with Claude' }).click()
  await card.getByText('Claude stopped: resolving it needs a decision from you. Both sides rewrote the roles query.').waitFor({ timeout: 20_000 })
  await card.getByText('Blocked: merge conflicts').waitFor()
  await card.getByRole('button', { name: 'Check again' }).waitFor()
  await card.getByRole('button', { name: 'Try again with Claude' }).waitFor()
  is((await view(15432)).test.runs.length, 0, 'runs after a stopped conflict fix')
})

await scene('A setup problem is not a bug: it says what is missing, offers Retest this line and no Fix, and keeps Merge off', async () => {
  changeWorld((world) => {
    world.prs.push({ repo: 'anchor-g/mono', number: 15433, title: 'F8 team contacts sync [ANCR-5737]', state: 'OPEN', draft: true, base: 'master', head: 'ancr-5737-f8-sync', sha: 'f8'.padEnd(40, '6'), files: frontend('TeamSync'), checks: 'SUCCESS', comments: [comment(15433)], previewRuns: [{ sha: 'f8'.padEnd(40, '6'), status: 'completed', conclusion: 'success' }] })
    world.tickets.find((candidate) => candidate.id === 'ANCR-5737').prs.push('anchor-g/mono#15433')
  })
  await api('/hub?fresh=1')
  await go('/?pr=15433')
  await openList()
  await rest.getByRole('button', { name: 'Test on preview' }).click()
  const flags = line('Flags CRM_TEAM_CONTACTS_SYNC_UI')
  await until('the setup line', async () => (await flags.getAttribute('class')) === 'pt-line setup' && !(await view(15433)).working, 40_000)
  await see('setup problem', flags.locator('summary'))
  await see('1 of 2 pass · 1 setup problem', card)
  await flags.locator('summary').click()
  await see('Setup problem: The UI flag has no record on demo and opening it needs a Backoffice token this machine lacks.', flags)
  is(await flags.getByRole('button', { name: 'Fix it in this PR' }).count(), 0, 'Fix on a setup line')
  await flags.getByRole('button', { name: 'Not a bug' }).waitFor()
  is(await merge.isDisabled(), true, 'Merge with a setup problem')
  await flags.getByRole('button', { name: 'Retest this line' }).click()
  await until('the line retested green', async () => (await flags.getAttribute('class')) === 'pt-line green', 30_000)
  const retest = outward().filter((entry) => entry.to === 'claude' && /could not be tested because of a setup problem/.test(entry.prompt) && /pull request #15433/.test(entry.prompt))
  is(retest.length, 1, 'setup retests')
  if (/TC-002/.test(retest[0].prompt.split('could not be tested because of a setup problem')[1].split('\n\n')[0])) throw new Error('the setup retest runs more than its line')
  await see('2 of 2 pass', card)
  await until('Merge enabled', async () => !(await merge.isDisabled()))
  is(outward().filter((entry) => entry.to === 'claude' && /Fix one bug that the dev test found on the preview of pull request #15433/.test(entry.prompt)).length, 0, 'fix runs for a setup problem')
})

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

await scene('A passing run shows its pictures under every green line and all of them in one gallery on top', async () => {
  changeWorld((world) => {
    world.prs.push({ repo: 'anchor-g/mono', number: 15434, title: 'F9 roles tooltip [ANCR-5737]', state: 'OPEN', draft: true, base: 'master', head: 'ancr-5737-f9-tooltip', sha: 'f9'.padEnd(40, '7'), files: frontend('RolesTooltip'), checks: 'SUCCESS', comments: [comment(15434)], previewRuns: [{ sha: 'f9'.padEnd(40, '7'), status: 'completed', conclusion: 'success' }] })
    world.tickets.find((candidate) => candidate.id === 'ANCR-5737').prs.push('anchor-g/mono#15434')
  })
  await api('/hub?fresh=1')
  await go('/?pr=15434')
  await openList()
  await rest.getByRole('button', { name: 'Test on preview' }).click()
  await until('the run finished green', async () => (await view(15434)).score === '2 of 2 pass' && !(await view(15434)).working, 40_000)
  const asked = outward().filter((entry) => entry.to === 'claude' && /Dev test pull request #15434/.test(entry.prompt))
  if (!asked[0]?.prompt.includes('Every case, passed or failed, gets at least one screenshot')) throw new Error('the prompt does not ask for a picture of every case')
  const run = (await view(15434)).test.runs[0]
  const folder = path.join(process.env.E2E_SANDBOX, 'data', 'media', run)
  mkdirSync(folder, { recursive: true })
  for (const file of ['tc-001-flag.png', 'tc-002-tooltip.png', 'tc-002-menu-open.png']) writeFileSync(path.join(folder, file), PIXEL)
  await go('/?pr=15434&tab=preview')
  const tooltip = line('Owner row shows the roles tooltip')
  await until('green', async () => (await tooltip.getAttribute('class')) === 'pt-line green')
  await tooltip.locator('summary').click()
  await see('Pictures (2)', tooltip)
  is(await tooltip.locator('.media-thumb img').count(), 2, 'pictures under the green line, the listed one and the one found by its case id')
  await until('the pictures load', async () => (await tooltip.locator('.media-thumb img').evaluateAll((images) => images.every((image) => image.naturalWidth > 0))))
  const gallery = card.getByLabel('Pictures of the changes')
  await see('Pictures of the changes (3)', gallery)
  is(await gallery.locator('.media-thumb').count(), 3, 'pictures in the gallery')
  await gallery.locator('.media-thumb').nth(1).click()
  const viewer = page.getByRole('dialog', { name: 'Pictures and videos' })
  await see('TC-002 · Owner row shows the roles tooltip: Tooltip open on the Owner row', viewer)
  await viewer.getByRole('button', { name: 'Next' }).click()
  await see('TC-002 · Owner row shows the roles tooltip · 3 of 3', viewer)
  await viewer.getByRole('button', { name: 'Close' }).click()
  await viewer.waitFor({ state: 'detached' })
})

await scene('After a test with every line green the two videos are recorded by themselves, once, and play on the tab', async () => {
  const asked = () => outward().filter((entry) => entry.to === 'claude' && /Record two short videos of pull request #15434/.test(entry.prompt))
  is(asked().length, 0, 'videos before the timer looked')
  await tick('preview-tests')
  await until('the videos started', async () => asked().length === 1, 15_000)
  if (!/preview-video\.cjs/.test(asked()[0].prompt) || !/TC-002: Owner row shows the roles tooltip \(passed\)/.test(asked()[0].prompt)) throw new Error('the prompt does not name the recorder or the cases')
  const videos = card.getByRole('region', { name: 'Videos' })
  await see('Claude is recording the feature', videos)
  if (await merge.isDisabled()) throw new Error('the videos hold Merge back')
  const job = (await view(15434)).videos.job
  const folder = path.join(process.env.E2E_SANDBOX, 'data', 'media', job)
  mkdirSync(folder, { recursive: true })
  for (const file of ['flag-on.mp4', 'flag-off.mp4']) copyFileSync('sandbox/video.mp4', path.join(folder, file))
  await until('the videos are done', async () => (await view(15434)).videos.state === 'done')
  await see('What is new', videos)
  await see('1:35', videos)
  await see('With the flag off', videos)
  await see('Looks broken: The Owner row has an empty space where the icon was', videos)
  is(await videos.locator('video').count(), 2, 'videos on the tab')
  await until('they can play', async () => videos.locator('video').evaluateAll((all) => all.every((one) => one.readyState > 0)))
  await page.screenshot({ path: `${process.env.E2E_SHOTS ?? '/tmp'}/videos.png` })
  await page.setViewportSize({ width: 390, height: 844 })
  if ((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) > 0) throw new Error('the videos make the page too wide on a phone')
  await page.setViewportSize({ width: 1440, height: 900 })
  await tick('preview-tests')
  await page.waitForTimeout(1500)
  is(asked().length, 1, 'recordings after a second look')
  await videos.getByRole('button', { name: 'Record again' }).click()
  await until('your click records again', async () => asked().length === 2, 15_000)
  await videos.getByRole('button', { name: 'Stop recording' }).click()
  await videos.getByRole('button', { name: 'Record the videos' }).waitFor()
})

await scene('The chat with Claude has the window for itself: the test is in its own tab', async () => {
  await go('/?pr=15434&tab=claude')
  const write = page.locator('.console textarea').first()
  await write.waitFor()
  const box = await write.boundingBox()
  if (!box || box.y + box.height > page.viewportSize().height) throw new Error('the box to write to Claude is below the window')
  is(await card.count(), 0, 'the test on the Claude tab')
})

await finish()
