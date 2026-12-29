// A claude.ai link that the team machine may not open: the app reads it on the next machine by itself, and starts there the next time.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, changeData, json, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const ID = 'w-aaaa00009301'
const REFUSED = 'I could not read it. It is in another organization than the one this session is signed in to.'
const LINK = 'https://claude.ai/artifact/MadeUpPage1'
const sandbox = process.env.E2E_SANDBOX
const file = path.join(sandbox, 'data', 'work', `${ID}.json`)
const work = () => JSON.parse(readFileSync(file, 'utf8'))
const reads = () => outward().filter((entry) => entry.to === 'claude' && entry.prompt.includes('Read these claude.ai links')).length

changeData('machines.json', (data) => data.machines.forEach((machine) => machine.id === 'anchor-mac' && (machine.account = 'team')))
writeFileSync(file, JSON.stringify({ ...work(), links: [...work().links, { url: LINK, kind: 'canvas', addedAt: new Date().toISOString(), sentAt: null }] }))
const boards = path.join(sandbox, 'home', 'homebox', '.pr-review', 'work', ID, 'design')
mkdirSync(boards, { recursive: true })
writeFileSync(path.join(boards, 'Rules.html'), '<h1>Rules</h1>')
answers([
  { match: 'Read these claude.ai links', host: 'homebox', text: json('I read it.', { boards: [{ name: 'Rules', title: 'The list of rules', summary: 'A table.', file: 'Rules.html' }] }) },
  { match: 'Read these claude.ai links', text: REFUSED },
])

const { page, scene, see, go, finish } = await startFlow('kept-design-other-machine')
const dialog = page.getByRole('dialog')
const openDocs = async () => {
  await go('/?item=feature:ANCR-9301')
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Docs…' }).click()
}
const until = async (what, ready) => {
  for (let left = 100; left > 0; left--) {
    if (ready()) return
    await page.waitForTimeout(200)
  }
  throw new Error(`Never happened: ${what}`)
}

await scene('The team machine is refused, and another machine reads the design by itself', async () => {
  await openDocs()
  await dialog.getByRole('button', { name: 'Read it now' }).click()
  await until('the design is read', () => work().designReadAt)
  await see('Claude read it', dialog)
  if (work().designOn !== 'homebox') throw new Error(`Read on ${work().designOn}`)
  if (!existsSync(path.join(sandbox, 'data', 'work', ID, 'design', 'Rules.html')) && !existsSync(path.join(sandbox, 'home', 'dev-vm', '.pr-review', 'work', ID, 'design', 'Rules.html'))) throw new Error('The board was not copied')
})
await scene('A new link starts on the machine that could read the last one', async () => {
  const before = reads()
  await until('the ticket was read', () => work().step?.status !== 'running')
  writeFileSync(file, JSON.stringify({ ...work(), links: [...work().links, { url: `${LINK}2`, kind: 'canvas', addedAt: new Date().toISOString(), sentAt: null }] }))
  await openDocs()
  await dialog.getByRole('button', { name: 'Read it now' }).click()
  await until('both links are read', () => work().designReadAt > work().links.at(-1).addedAt)
  if (reads() !== before + 1) throw new Error(`${reads() - before} reads instead of 1`)
})
await finish()
