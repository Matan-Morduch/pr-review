import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, json } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const folder = process.env.E2E_SANDBOX
const change = (id, over) => {
  const file = path.join(folder, 'data', 'work', `${id}.json`)
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...over }))
}
const plan = ['Count the violations', 'Fix the safe rules'].map((title, at) => ({ id: `s${at + 1}`, title, detail: '', asksFirst: false }))
const report = { status: 'waiting', summary: 'Two ways are open.', waitingFor: 'How to handle the generated files?', tested: '', logs: '', prUrl: null, ticket: null, options: [{ key: '1', label: 'Skip them', detail: 'They are generated again anyway' }, { key: '2', label: 'Fix the generator', detail: '' }], recommended: '2' }
answers([
  { match: 'Matan chose: Fix the generator', text: json('Done.', { ...report, status: 'done', summary: 'The generator is fixed.', options: [], logs: 'no errors' }) },
  { match: 'Leave the tests alone', text: json('[step:s1] counted', report) },
  { match: 'asksFirst', text: json('Planned.', { plan, found: { rules: '9' }, questions: ['Is the tests folder in scope?'] }) },
  { match: 'clarify', text: json('Nothing new.', { questions: [] }) },
])
const { page, scene, see, go, finish } = await startFlow('kept-read')
const dialog = page.getByRole('dialog')
const openDoc = async (label) => {
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Docs…' }).click()
  await dialog.locator('li').filter({ has: page.getByText(label, { exact: true }) }).getByRole('button', { name: 'Read' }).click()
}

await scene('The ticket is read in the app, with its comments', async () => {
  await go('/?item=feature:ANCR-5737')
  await openDoc('Ticket')
  await dialog.getByText('Open in Linear').waitFor()
  await dialog.getByText(/^Comments/).waitFor()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await see('Docs', dialog)
  await dialog.getByRole('button', { name: 'Done' }).click()
  await dialog.waitFor({ state: 'hidden' })
})
await scene('What Claude understood, the design boards and the spec stay readable', async () => {
  const worktree = path.join(folder, 'home', 'dev-vm', 'wt', 'resend-all')
  mkdirSync(path.join(worktree, 'specs/resend-all'), { recursive: true })
  writeFileSync(path.join(worktree, 'specs/resend-all/spec.md'), '# Resend all\n\nOne click resends every overdue invoice.')
  change('w-aaaa00009301', {
    worktree,
    understand: { summary: 'One button resends every overdue invoice.', parts: [{ title: 'The button', text: 'Stands above the list.', board: 'a' }], edgeCases: [{ when: 'nothing is overdue', then: 'the button is off', source: 'ticket' }], unclear: ['Who may press it'] },
    design: [{ name: 'a', title: 'The list', summary: 'with the button', file: null }],
    check: { status: 'differs', differences: [{ where: 'The button', spec: 'Resend all', design: 'Send again', suggestion: 'Ask the designer.' }], at: new Date().toISOString() },
    questions: [{ id: 'q1', question: 'Who may resend?', why: '', options: [{ key: '1', label: 'Admins', detail: '' }], recommended: '1', risky: false, evidence: '', board: 'a' }],
  })
  await go('/?item=feature:ANCR-9301')
  await openDoc('What Claude understood')
  await dialog.getByText('the button is off').waitFor()
  await dialog.getByRole('button', { name: 'Design · 1', exact: true }).click()
  await dialog.getByText('with the button').waitFor()
  await dialog.getByRole('button', { name: 'spec.md' }).click()
  await dialog.getByText('One click resends every overdue invoice.').waitFor()
  await dialog.getByRole('button', { name: 'Spec and design · 1 difference' }).click()
  await dialog.getByText(/the design shows Send again/).waitFor()
})
await scene('A question can be copied, with its board beside it', async () => {
  await dialog.getByRole('button', { name: 'Done' }).click()
  await see('Docs', dialog)
  await dialog.getByRole('button', { name: 'Done' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('region', { name: 'Who may resend?' }).getByRole('button', { name: 'Copy for Linear' }).waitFor()
  await see('The list', page.getByRole('region', { name: 'Who may resend?' }))
})
await scene('Run… also asks for a planning step again', async () => {
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Run…' }).click()
  await dialog.getByText('Write the plan again').waitFor()
  await dialog.locator('li', { hasText: 'Find the questions again' }).getByRole('button', { name: 'Run' }).click()
  await dialog.waitFor({ state: 'hidden' })
})
await scene('An alert shows what happened and how Claude knows', async () => {
  await go('/?item=work:w-aaaa000a1e27')
  await page.getByText('How Claude knows').click()
  await see('The refresh job logged "skipped"')
  await see('The refresh job skips vendors with two connections.')
})
await scene('The reply goes to the thread after a second yes, and the item stays open', async () => {
  await page.getByText('Reply in the thread').click()
  await page.getByLabel('Reply in the thread').fill('Found it, the fix is on its way.')
  await page.getByRole('button', { name: 'Send in the thread…' }).click()
  await dialog.getByText('Found it, the fix is on its way.').waitFor()
  await dialog.getByRole('button', { name: 'Yes, send it' }).click()
  await page.getByText(/Replied in the thread/).first().waitFor({ timeout: 30_000 })
})
await scene('An idea gets another name', async () => {
  await go('/?item=work:w-aaaa00000d1e')
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Rename…' }).click()
  await dialog.getByLabel('Name').fill('Friday digest')
  await dialog.getByRole('button', { name: 'Rename' }).click()
  await page.getByRole('heading', { name: 'Friday digest' }).waitFor()
})
await scene('What you write under a plan goes along when you approve it, and Claude can offer a choice', async () => {
  await go('/?item=work:w-aaaa00007a5c')
  await page.locator('.sf-next').getByRole('button', { name: 'Plan it' }).click()
  await see('Claude found: rules 9')
  await page.getByLabel('Changes to the plan').fill('Leave the tests alone')
  await page.locator('.sf-next').getByRole('button', { name: 'Approve and start' }).click()
  const choice = page.getByRole('region', { name: 'Claude waits for your choice' })
  await choice.locator('li', { hasText: 'Fix the generator' }).getByRole('button', { name: 'Choose' }).click({ timeout: 30_000 })
  await see('The generator is fixed.')
})
await finish()
