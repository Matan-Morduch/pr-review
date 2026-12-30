// A task the owner lets start in the chat: the page stops asking for the old plan, and shows the plan Claude follows now.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, json, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const ID = 'w-aaaa00007701'
const AT = new Date(Date.now() - 3_600_000).toISOString()
const file = path.join(process.env.E2E_SANDBOX, 'data', 'work', `${ID}.json`)
const base = JSON.parse(readFileSync(path.join(process.env.E2E_SANDBOX, 'data', 'work', 'w-aaaa00009301.json'), 'utf8'))
const work = () => JSON.parse(readFileSync(file, 'utf8'))
const plan = [{ id: 's1', title: 'Finish three rules', detail: '', asksFirst: false }, { id: 's2', title: 'Open the PRs', detail: '', asksFirst: true }]
const fresh = {
  ...base, id: ID, kind: 'task', ticket: null, title: 'Turn the written rules into checks', links: [], notes: 'Turn the written rules into checks', createdAt: AT, updatedAt: AT, stage: 'plan', design: [], designReadAt: null, understand: null, specDir: null, questions: [], answers: [], audits: [], slices: [], launch: null, sessions: [], buildMarks: {}, queued: [], guided: false, alone: true,
  messages: [{ role: 'claude', text: 'Here is the plan.', at: AT, step: 'task-plan' }],
  step: { name: 'task-plan', status: 'done', startedAt: AT, finishedAt: AT, error: null },
  task: { plan, found: {}, questions: ['Which rules do you mean?'], approvedAt: null, reached: {}, report: null },
}
writeFileSync(file, JSON.stringify(fresh))
answers([{ match: 'make one PR for every rule', text: json('I start now.', { started: true, plan: [{ title: 'Read the whole list', done: true }, { title: 'One draft PR per rule' }], questions: [] }) }])

const { page, scene, see, go, finish } = await startFlow('kept-task-from-chat')
const main = page.getByRole('main')
const gone = async (text) => {
  if (await main.getByText(text).count()) throw new Error(`Still shown: ${text}`)
}

await scene('Before a yes the page asks for the plan', async () => {
  await go(`/?item=work:${ID}`)
  await see('Approve and start')
  await see('Which rules do you mean?')
})
await scene('A go in the chat starts it, with the plan Claude follows now', async () => {
  const box = page.getByPlaceholder('Message Claude…')
  await box.fill('make one PR for every rule')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await see('One draft PR per rule', main)
  await gone('Approve and start')
  await gone('Finish three rules')
  await gone('Which rules do you mean?')
  if (!work().task.approvedAt || !('s1' in work().task.reached)) throw new Error(JSON.stringify(work().task))
  const sent = outward().findLast((entry) => entry.to === 'claude' && entry.prompt.includes('make one PR for every rule'))
  if (!sent?.prompt.includes('claude-artifacts')) throw new Error('Claude was not told it can make pages')
})
await scene('A task whose sessions already run folds the old plan away', async () => {
  writeFileSync(file, JSON.stringify({ ...fresh, sessions: [{ name: 'rules-h1', machine: 'homebox', branch: 'me/rules-h1', at: AT }] }))
  await go(`/?item=work:${ID}`)
  await see('The first plan, from before you let Claude start in the chat')
  await gone('Approve and start')
  await gone('Which rules do you mean?')
  await see('1 Claude session started from the chat')
})
await finish()
