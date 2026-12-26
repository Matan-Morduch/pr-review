import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, json } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const file = (name) => path.join(process.env.E2E_SANDBOX, 'data', name)
const edit = (name, apply) => writeFileSync(file(name), JSON.stringify(apply(JSON.parse(readFileSync(file(name), 'utf8')))))
const passed = { branch: '', runUrl: '', video: '', passed: 4, failed: 0, cases: [], bugs: [], questions: [], setup: '' }
answers([
  { match: 'Write both comments', text: 'Two of them.\n<linear-comment ticket="ANCR-8725">One.</linear-comment>\n<linear-comment ticket="ANCR-8725">Two.</linear-comment>' },
  { match: 'On the side please', text: 'Answered by a copy.' },
  { match: 'Plan the rest', text: 'Here it is.\n<set-ticket-state ticket="ANCR-9112" state="Done">It is fixed</set-ticket-state>\n<start-agent ticket="ANCR-5790">Build the rest</start-agent>\n<linear-comment ticket="ANCR-5737">On its way.</linear-comment>' },
  { match: 'Think very long', delayMs: 60_000, text: 'Done.' },
  { match: 'Say hello', text: 'Hello.' },
  { match: 'Investigate|ANCR-9112', text: json('Found it.', { area: 'backend', sure: true, summary: 'The rounding happens twice.', example: '' }) },
])
const { page, scene, see, go, goWork, finish } = await startFlow('kept-rest')
await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
const chat = page.getByLabel('Chat with Claude')
const dialog = page.getByRole('dialog')
const box = page.getByLabel('Message', { exact: true })
const send = () => chat.getByRole('button', { name: 'Send', exact: true }).click()
const more = async (name) => {
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name, exact: true }).click()
}
const copied = async (wanted) => {
  const text = await page.evaluate(() => navigator.clipboard.readText())
  if (!text.includes(wanted)) throw new Error(`copied: ${text}`)
}

await scene('⌥↵ asks on the side, and so does /btw', async () => {
  await go('/?item=work:w-aaaa00000d1e')
  await box.fill('Think very long')
  await send()
  await chat.getByRole('button', { name: 'Ask now', exact: true }).waitFor({ timeout: 20_000 })
  await box.fill('On the side please, one')
  await page.keyboard.press('Alt+Enter')
  await chat.getByText('Answered by a copy.').first().waitFor({ timeout: 20_000 })
  await box.fill('/btw On the side please, two')
  await page.keyboard.press('Meta+Enter')
  await chat.getByText('Answered by a copy.').nth(1).waitFor({ timeout: 20_000 })
})
await scene('A project without a lead can start a new conversation', async () => {
  await go('/?item=feature:ANCR-8725')
  await box.fill('Say hello')
  await send()
  await chat.getByText('Hello.').waitFor({ timeout: 20_000 })
  await chat.getByRole('button', { name: 'New conversation' }).click()
  await chat.getByText('Nothing said yet.').waitFor()
})
await scene('Do all posts every comment at once', async () => {
  await box.fill('Write both comments')
  await send()
  await chat.getByRole('button', { name: 'Do all 2' }).click({ timeout: 20_000 })
  await chat.getByText('· finished').nth(1).waitFor()
})
await scene('A ticket is moved by your click, an agent has its Watch, and a proposal can be skipped', async () => {
  await go('/?item=feature:ANCR-5737')
  await box.fill('Plan the rest')
  await send()
  await chat.getByRole('region', { name: 'Comment on ANCR-5737 in Linear' }).getByRole('button', { name: 'Skip' }).click({ timeout: 20_000 })
  await chat.getByRole('region', { name: 'Comment on ANCR-5737 in Linear' }).getByText('· skipped').waitFor()
  await chat.getByRole('button', { name: 'Move to Done' }).click()
  await chat.getByRole('region', { name: 'Move ANCR-9112 to Done' }).getByText('· finished').waitFor()
  await chat.getByRole('region', { name: 'Start another Claude for ANCR-5790' }).getByRole('link', { name: 'Watch' }).waitFor()
})
await scene('A question about a bug can be stopped, and comes back to the box', async () => {
  await go('/?item=bug:ANCR-9112')
  await box.fill('Think very long')
  await send()
  await chat.getByRole('button', { name: 'Stop' }).click({ timeout: 20_000 })
  await page.waitForFunction(() => document.querySelector('.sf-chat textarea')?.value === 'Think very long', null, { timeout: 15_000 })
})
await scene('A request whose dev test passed moves its ticket', async () => {
  edit('improvements.json', (stored) => ({ ...stored, projects: { ...stored.projects, 'ANCR-5737': stored.projects['ANCR-5737'].map((item) => ({ ...item, prUrl: 'https://github.com/anchor-g/mono/pull/14734' })) } }))
  edit('jobs.json', (stored) => {
    const at = new Date().toISOString()
    const job = (id, kind, result) => ({ ...stored.jobs[0], id, ticket: 'ANCR-5737', kind, subject: 'I-1', input: kind === 'devtest' ? { scope: 'ANCR-5790' } : {}, state: 'done', createdAt: at, startedAt: at, finishedAt: at, result, answer: '', seen: true })
    return { ...stored, jobs: [...stored.jobs, job('22222222-2222-4222-8222-222222222222', 'build', { ticket: 'ANCR-5737', prUrl: 'https://github.com/anchor-g/mono/pull/14734' }), job('33333333-3333-4333-8333-333333333333', 'devtest', passed)] }
  })
  await go('/?item=task:imp:ANCR-5737:I-1')
  await see(/ANCR-5737 is In Progress/)
  await page.locator('.sf-strip').getByRole('button', { name: 'Done' }).click()
  await see(/ANCR-5737.*Done/)
})
await scene('What is copied is what you need', async () => {
  await go('/?item=feature:ANCR-5737')
  await more('Copy for Linear')
  await page.getByText('Copied for Linear').waitFor()
  await copied('[ANCR-5737](')
})
await scene('A row is snoozed until your own time', async () => {
  await goWork()
  await page.getByRole('button', { name: /^More for Ready to review · #13839/ }).click()
  await page.getByRole('button', { name: 'Snooze until…' }).click()
  const at = new Date(Date.now() + 26 * 60 * 60_000)
  const pad = (value) => String(value).padStart(2, '0')
  await dialog.getByLabel(/Your own time/).fill(`${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`)
  await dialog.locator('.sf-sheet-actions').getByRole('button', { name: 'Snooze' }).click()
  await see(/^Snoozed: /)
})
await scene('F is the key for full screen, ⇧⌘G the previous match', async () => {
  await go('/?pr=14737')
  await see('Viewed, next step')
  await page.waitForTimeout(1500)
  await page.keyboard.press('KeyF')
  await page.getByRole('button', { name: 'Leave full screen' }).click()
  await page.keyboard.press('Meta+KeyF')
  await page.keyboard.type('return')
  const count = page.getByText(/^\d+ of \d+$/)
  await count.waitFor()
  const first = await count.innerText()
  await page.keyboard.press('Meta+KeyG')
  await page.waitForTimeout(300)
  if ((await count.innerText()) === first) throw new Error('⌘G did not move')
  await page.keyboard.press('Meta+Shift+KeyG')
  await page.waitForTimeout(300)
  if ((await count.innerText()) !== first) throw new Error('⇧⌘G did not go back')
})
await finish()
