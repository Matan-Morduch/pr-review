// A session of a low project waits for room: the row says why and until when, a restart-proof line keeps it, and your click starts it here or on another machine.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, changeData, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const session = (name, machine = 'dev-vm') => `[session] ${JSON.stringify({ machine, name, branch: `${name}-more`, base: 'master', prompt: `Build ${name}` })}`
answers([
  { match: 'Open three more', text: ['Three more sessions.', session('ancr-5737-fixall-8'), session('ancr-5737-fixall-9'), session('ancr-5737-s13')].join('\n') },
  { match: 'And the last one', text: `One more.\n${session('ancr-5737-fixall-10')}` },
])
const root = process.env.E2E_SANDBOX ?? ''
const busy = (host, share, freeGb = 24) => {
  mkdirSync(path.join(root, 'load'), { recursive: true })
  writeFileSync(path.join(root, 'load', `${host}.json`), JSON.stringify({ cpus: 8, busy: share, load1: share * 8, freeGb, totalGb: 32 }))
}
const WORK = 'w-aaaa00005737'
const saved = (id = WORK) => JSON.parse(readFileSync(path.join(root, 'data', 'work', `${id}.json`), 'utf8'))
const started = () => outward().filter((entry) => entry.to === 'herdr' && entry.args?.[1] === 'start').map((entry) => entry.args[2])
const { page, scene, see, go, api, tick, finish } = await startFlow('waits-for-room')
const row = (name) => page.locator('.sf-stack-row', { hasText: name })
const chat = page.getByLabel('Chat with Claude')
const say = async (text) => {
  await page.getByLabel('Message').fill(text)
  await chat.getByRole('button', { name: 'Send', exact: true }).click()
}
const until = async (what, check) => {
  for (let tries = 0; tries < 160; tries += 1) {
    if (await check()) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Did not happen: ${what}`)
}

await scene('Every machine is full, so the sessions of a low project wait, and nothing fails', async () => {
  for (const host of ['dev-vm', 'anchor-mac', 'homebox']) busy(host, 0.97)
  await api('/settings/projects?ticket=ANCR-5737', { priority: 'low' }, 'PUT')
  await go('/?item=feature:ANCR-5737')
  await say('Open three more')
  await until('three sessions wait', async () => (saved().waiting ?? []).filter((one) => one.why).length === 3)
  await page.reload()
  await see('Waits for room', row('ancr-5737-fixall-9'))
  await see(/dev-vm is full\. Starts by itself when there is room, in (2 h|1 h 59 min) at the latest\./, row('ancr-5737-fixall-9'))
  await see('Waits for room', row('Part 13'))
  await see(/ancr-5737-fixall-9 waits for room: dev-vm is full/, chat)
  await row('ancr-5737-fixall-9').scrollIntoViewIfNeeded()
  if (started().length > 0) throw new Error('A session started on a full machine')
})
await scene('It does not wait on you', async () => {
  const { item } = await api('/item?id=feature:ANCR-5737')
  if (/fixall|Part 13/.test(JSON.stringify(item.todo ?? []) + item.next.text)) throw new Error('A waiting session is asked of you')
  if (await row('ancr-5737-fixall-9').getByRole('button', { name: /^Start on/ }).count()) throw new Error('A full machine is offered')
})
await scene('A high project waits too: the row names it, and time goes by', async () => {
  const other = (await api('/work?all=1')).items.find((item) => item.ticket === 'ANCR-8052') ?? null
  await api('/settings/projects?ticket=ANCR-8052', { priority: 'high' }, 'PUT')
  const high = { ...saved(), id: 'w-bbbb00008052', ticket: 'ANCR-8052', title: 'Bulk create: pricing from history', slices: [], launch: null, sessions: [], messages: [], archived: false, waiting: [{ request: { machine: 'dev-vm', name: 'ancr-8052-s1', branch: 'bulk-more', base: 'master', prompt: 'x' }, since: new Date().toISOString(), why: null }] }
  if (other) changeData(`work/${other.id}.json`, (item) => void (item.waiting = high.waiting))
  else writeFileSync(path.join(root, 'data', 'work', `${high.id}.json`), JSON.stringify(high))
  changeData(`work/${WORK}.json`, (item) => item.waiting.forEach((one) => (one.since = new Date(Date.now() - 20 * 60_000).toISOString())))
  await tick('next-slices')
  await see(/dev-vm is full, and .+ goes first\. Starts by itself when there is room, in 1 h (40|39) min at the latest\./, row('ancr-5737-fixall-9'))
  const cut = await row('ancr-5737-fixall-9').locator('.sf-row-detail').evaluate((line) => line.scrollWidth > line.clientWidth || line.scrollHeight > line.clientHeight + 1)
  if (cut) throw new Error('The reason and the time are cut off')
  await row('ancr-5737-fixall-9').scrollIntoViewIfNeeded()
})
await scene('anchor-mac has room again: the high one takes it, and the low ones stay and only offer it', async () => {
  busy('anchor-mac', 0.1)
  await tick('next-slices')
  await until('the high one started', () => started().includes('ancr-8052-s1'))
  if (started().some((name) => name.startsWith('ancr-5737'))) throw new Error('A low session moved by itself')
  await api('/machines/load?fresh=1')
  await page.reload()
  await row('ancr-5737-fixall-9').getByRole('button', { name: 'Start on anchor-mac' }).waitFor()
  await row('ancr-5737-fixall-9').getByRole('button', { name: 'Start here now' }).waitFor()
  await row('ancr-5737-fixall-9').scrollIntoViewIfNeeded()
})
await scene('On a phone both buttons fit', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await row('ancr-5737-fixall-9').scrollIntoViewIfNeeded()
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  if (wide > 0) throw new Error(`The page is ${wide}px too wide`)
  for (const name of ['Start on anchor-mac', 'Start here now']) {
    const box = await row('ancr-5737-fixall-9').getByRole('button', { name }).boundingBox()
    if (!box || box.x < 0 || box.x + box.width > 390) throw new Error(`${name} is cut off`)
  }
})
await page.setViewportSize({ width: 1440, height: 900 })
await scene('Start on anchor-mac opens it there, once', async () => {
  await row('ancr-5737-fixall-9').getByRole('button', { name: 'Start on anchor-mac' }).click()
  await until('it is open', () => (saved().sessions ?? []).some((one) => one.name === 'ancr-5737-fixall-9' && one.machine === 'anchor-mac' && !one.error))
  await tick('next-slices')
  if (started().filter((name) => name === 'ancr-5737-fixall-9').length !== 1) throw new Error('It did not start exactly once')
  await row('ancr-5737-fixall-9').waitFor({ state: 'hidden' })
})
await scene('Start here now opens it on the full machine', async () => {
  await row('Part 13').getByRole('button', { name: 'Start here now' }).click()
  await see(/Starting|Building/, row('Part 13'))
  await until('it is open', () => (saved().sessions ?? []).some((one) => one.name === 'ancr-5737-s13' && one.machine === 'dev-vm' && !one.error))
})
await scene('Little memory is said as the reason, with no promise of a time', async () => {
  busy('dev-vm', 0.1, 1)
  changeData(`work/${WORK}.json`, (item) => item.waiting.forEach((one) => (one.since = new Date(Date.now() - 3 * 3_600_000).toISOString())))
  await tick('next-slices')
  await see('dev-vm has too little memory free. Starts by itself when there is enough again.', row('ancr-5737-fixall-8'))
  if (await row('ancr-5737-fixall-8').getByRole('button', { name: 'Start here now' }).count()) throw new Error('It offers a start that is refused')
})
await scene('After 2 hours it starts by itself, although the machine is full', async () => {
  busy('dev-vm', 0.97)
  await tick('next-slices')
  await until('it is open', () => (saved().sessions ?? []).some((one) => one.name === 'ancr-5737-fixall-8' && !one.error))
  await see(/Claude started ancr-5737-fixall-8 in a terminal on dev-vm/, chat)
})
await finish()
