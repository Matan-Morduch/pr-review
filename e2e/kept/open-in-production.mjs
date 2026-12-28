// Open in production: the key in Settings, a flag opened for everybody by one click, and one Slack message with its own pictures.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, changeWorld, json, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const PROJECT = 'ANCR-5737'
const FLAG = 'AD_HOC_INVOICE_RETURN'
const box = process.env.E2E_SANDBOX
const jobs = () => JSON.parse(readFileSync(path.join(box, 'data', 'jobs.json'), 'utf8')).jobs.filter((job) => job.kind === 'release-draft')
const is = (found, wanted, what) => {
  if (JSON.stringify(found) !== JSON.stringify(wanted)) throw new Error(`${what}: expected ${JSON.stringify(wanted)}, found ${JSON.stringify(found)}`)
}
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const KEY = `${b64({ alg: 'none' })}.${b64({ email: 'owner@example.com', exp: Math.floor(Date.now() / 1000) + 86_400 })}.made-up`
const production = path.join(box, 'production.json')
const setProduction = (world) => writeFileSync(production, JSON.stringify(world))
const flag = () => JSON.parse(readFileSync(production, 'utf8')).flags[0]
const changes = () => outward().filter((entry) => entry.to === 'production' && entry.method === 'POST')
const posts = () => outward().filter((entry) => entry.to === 'claude' && /approved this exact message/.test(entry.prompt))

const CLOSED = { id: 'ff-1', key: FLAG, name: 'Return an ad hoc invoice', status: 'closed', scope: 'MGMT', owner: 'owner@example.com', businessOverrides: [{ businessId: 'b1', value: true }] }
const TEXT = '**An ad hoc invoice can be returned to the client, now live in production**\nUntil now it stayed with a payment method that could not be charged. Now it goes back to the client.\n- **Client:** gets an email and picks another payment method\n- **Provider:** sees a Returned pill\nFF: `AD_HOC_INVOICE_RETURN`'
const PICTURES = [
  { file: '1-pill.png', title: 'The Returned pill on the invoice' },
  { file: '2-email.png', title: 'The email the client gets' },
  { file: '3-method.png', title: 'The client picks another method' },
]
const prepared = (over = {}) => json('Ready.', { text: TEXT, pictures: PICTURES, note: '', ...over })
answers([
  { match: 'asks for this change', text: prepared({ text: TEXT.replace('goes back', 'returns') }), delayMs: 3000 },
  { match: 'Prepare the message that tells the company', text: prepared(), delayMs: 5000 },
  { match: 'approved this exact message', text: json('Sent.', { sent: 'https://sandbox.slack.com/archives/C1/p1700000000000100' }), delayMs: 1500 },
])
setProduction({ flags: [CLOSED] })
changeWorld((world) => {
  for (const pr of world.prs) if (pr.state === 'OPEN' && (pr.number === 14790 || (pr.number >= 14736 && pr.number <= 14741))) Object.assign(pr, { state: 'MERGED', mergedAt: new Date(Date.now() - 3_600_000).toISOString(), updatedAt: new Date().toISOString() })
})

const { page, scene, see, go, api, finish } = await startFlow('kept-open-in-production')
const dialog = page.getByRole('dialog')
const flags = dialog.getByRole('list', { name: 'Feature flags' })
const happens = dialog.getByRole('list', { name: 'What happens' })
const pictures = dialog.getByRole('list', { name: 'Pictures in the message' })
const openSheet = async () => {
  await go(`/?item=feature:${PROJECT}`)
  await page.locator('.sf-next').getByRole('button', { name: 'Open in production…', exact: true }).click()
  await dialog.waitFor()
}
const until = async (what, check) => {
  for (let tries = 0; tries < 120; tries += 1) {
    if (check()) return
    await page.waitForTimeout(150)
  }
  throw new Error(`waited too long for ${what}`)
}
// The made-up machine the run is on: the one whose Claude was asked.
const hostOf = (id) => outward().find((entry) => entry.to === 'claude' && entry.prompt.includes(`pr-review-media/${id}`)).cwd.split('/home/')[1].split('/')[0]
// The pictures a real run would leave on its machine.
const makePictures = async (id) => {
  const folder = path.join(box, 'home', hostOf(id), 'pr-review-media', id)
  mkdirSync(folder, { recursive: true })
  const drawing = await page.context().newPage()
  for (const [at, { file, title }] of PICTURES.entries()) {
    await drawing.setViewportSize({ width: 640, height: 220 + at * 60 })
    await drawing.setContent(`<body style="font:20px sans-serif;margin:32px"><h2>${title}</h2><button style="font-size:20px;border:3px solid red">New</button></body>`)
    writeFileSync(path.join(folder, file), await drawing.screenshot())
  }
  await drawing.close()
}

await scene('Without a key the sheet says so, links to Settings, and nothing can be opened', async () => {
  await openSheet()
  await see('No production key is saved', dialog)
  if (!(await dialog.getByRole('button', { name: 'Open in production', exact: true }).isDisabled())) throw new Error('the button is on')
  await dialog.getByRole('link', { name: 'Open Settings' }).click()
  await see('Production key')
})

await scene('Settings saves the key, says whose it is and never shows it', async () => {
  await page.getByRole('button', { name: 'Add the production key' }).click()
  await dialog.getByLabel('Backoffice key').fill(`BoAuthToken=${KEY}`)
  await see('This key can change production as you', dialog)
})
await scene('The saved key', async () => {
  await dialog.getByRole('button', { name: 'Save key' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await see('owner@example.com')
  if ((await page.content()).includes(KEY) || JSON.stringify(await api('/production-key')).includes(KEY)) throw new Error('the page holds the key')
  if (readdirSync(path.join(box, 'data')).some((name) => /\.json$/.test(name) && readFileSync(path.join(box, 'data', name), 'utf8').includes(KEY))) throw new Error('the key is in the data folder')
})

await scene('Only open the flag is the first choice, and nothing changes before the click', async () => {
  await openSheet()
  const box = flags.getByRole('checkbox', { name: FLAG })
  if (!(await box.count())) {
    await dialog.getByLabel('Name of another flag').fill(FLAG)
    await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  }
  await box.waitFor()
  if (!(await box.isChecked())) await box.check()
  is(await happens.getByRole('listitem').count(), 1, 'things that happen')
  await see(`Open ${FLAG} for everybody in production`, happens)
  is(changes().length, 0, 'changes in production before the click')
  await dialog.getByRole('radio', { name: /Open it and tell/ }).check()
  await dialog.getByRole('checkbox', { name: FLAG }).uncheck()
  await see('No flag is picked, so no flag opens', dialog)
  await dialog.getByRole('checkbox', { name: FLAG }).check()
  await dialog.getByRole('radio', { name: 'Only open the flag' }).check()
})

await scene('Open it and tell the channel: Claude prepares, and sends nothing', async () => {
  await dialog.getByRole('radio', { name: /Open it and tell/ }).check()
  await dialog.getByRole('button', { name: 'Prepare', exact: true }).click()
  await see('Claude prepares the text and the pictures', dialog)
  await until('the job', () => jobs().length === 1 && jobs()[0].state === 'running')
  await until('the run', () => outward().some((entry) => entry.to === 'claude' && entry.prompt.includes(`pr-review-media/${jobs()[0].id}`)))
  await makePictures(jobs()[0].id)
  await pictures.getByRole('listitem').nth(2).waitFor({ timeout: 30_000 })
  await until('the pictures', () => existsSync(path.join(box, 'data', 'media', jobs()[0].id, '3-method.png')))
  is(await pictures.locator('img').evaluateAll((all) => Promise.all(all.map((one) => one.decode().then(() => one.naturalWidth > 0)))), [true, true, true], 'pictures that show')
  is(posts().length, 0, 'messages before the click')
})

await scene('You change the text, move a picture and leave one out', async () => {
  const message = dialog.getByLabel(/^Message/)
  await message.fill((await message.inputValue()).replace('Now it goes back', 'From today it goes back'))
  await dialog.getByRole('button', { name: 'Move picture 2 earlier' }).click()
  await dialog.getByRole('button', { name: 'Leave picture 3 out' }).click()
  await see('Send one message with 2 pictures to #product-releases', happens)
  await page.route('**/api/item/release?*', async (route) => (await new Promise((done) => setTimeout(done, 1500)), route.continue()))
  await page.reload()
  await openSheet()
  await see('Looking for the flag', dialog)
  if (!(await dialog.getByRole('button', { name: 'Send the message' }).isDisabled())) throw new Error('a message can go out before the flags are known')
  await see(`Open ${FLAG} for everybody`, happens)
  await page.unroute('**/api/item/release?*')
  await see('Send one message with 2 pictures to #product-releases', happens)
  if (!(await dialog.getByLabel(/^Message/).inputValue()).includes('From today')) throw new Error('the text is lost after a reload')
})

await scene('When production refuses, nothing is sent and the flag stays closed', async () => {
  setProduction({ flags: [CLOSED], refuse: 'OWNER_IS_INVALID' })
  await dialog.getByRole('button', { name: 'Open and send' }).click()
  await see('OWNER_IS_INVALID', happens)
  await see('waits for the one before', happens)
  is([flag().status, posts().length], ['closed', 0], 'the flag and the messages')
})

await scene('Try again opens the flag for everybody, then sends one message with both pictures', async () => {
  setProduction({ flags: [CLOSED] })
  await dialog.getByRole('button', { name: 'Try again from the failed one' }).click()
  await dialog.getByRole('link', { name: 'Open the message in Slack' }).waitFor({ timeout: 30_000 })
  is([flag().status, flag().businessOverrides, flag().updatedBy], ['open', CLOSED.businessOverrides, 'owner@example.com'], 'the flag')
  is(posts().length, 1, 'messages')
  const [{ prompt }] = posts()
  const paths = [...prompt.matchAll(/^\d\. (\S+) \((\d+) bytes\)/gm)].map((found) => found[1])
  is(paths.map((file) => path.basename(file)), ['2-email.png', '1-pill.png'], 'the pictures, in your order')
  for (const file of paths) if (!existsSync(file)) throw new Error(`${file} is not on the machine that sends`)
  if (!prompt.includes('From today it goes back')) throw new Error('your text is not the one that went out')
})

await scene('Next time it says that a message went out already, and the flag cannot be opened twice', async () => {
  await dialog.getByRole('button', { name: 'Finish' }).click()
  const before = changes().length
  await openSheet()
  await see('open already', flags)
  await dialog.getByRole('radio', { name: /Open it and tell/ }).check()
  await see('A message about this went to #product-releases', dialog)
  is(changes().length, before, 'changes in production')
})

await scene('On a phone the sheet fits', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  if (wide > 0) throw new Error(`${wide} px too wide`)
})

await finish()
