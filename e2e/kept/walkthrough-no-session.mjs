import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

answers([{ match: 'explain-diff skill', text: 'The walkthrough page is written.', delayMs: 6000 }])
const { page, scene, see, go, finish } = await startFlow('kept-walkthrough-no-session')
const chip = page.getByText(/^Claude ·/).first()

const generate = async (number) => {
  await go(`/?pr=${number}&tab=walkthrough`)
  await chip.filter({ hasText: 'not started' }).waitFor({ timeout: 20_000 })
  await page.locator('.explain-head').getByRole('button', { name: 'Generate', exact: true }).click()
  await see('Claude is writing the walkthrough page')
}

await scene('Generate on a PR with no session starts its session, and the header shows it', async () => {
  await generate(14168)
  await chip.filter({ hasNotText: /not started|walkthrough/ }).waitFor({ timeout: 20_000 })
})

await scene('When the PR folder already has sessions to choose from, the walkthrough runs on its own and the header says so', async () => {
  const sandbox = process.env.E2E_SANDBOX
  const folder = path.join(sandbox, 'home', 'dev-vm', 'wt', '14167')
  const sessions = path.join(sandbox, 'home', 'dev-vm', '.claude', 'projects', folder.replace(/[^A-Za-z0-9]/g, '-'))
  mkdirSync(sessions, { recursive: true })
  for (const id of ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'])
    writeFileSync(path.join(sessions, `${id}.jsonl`), `${JSON.stringify({ sessionId: id, cwd: folder, timestamp: new Date().toISOString(), type: 'user', message: { role: 'user', content: 'Build S2.' } })}\n`)
  await generate(14167)
  await chip.filter({ hasText: /^Claude · writing the walkthrough on / }).waitFor({ timeout: 20_000 })
  await chip.filter({ hasText: 'not started' }).waitFor({ timeout: 30_000 })
})
await finish()
