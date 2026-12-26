// 42 more projects with about 200 Inbox rows: every row names its project and sub-ticket, the Project filter works by keyboard, and every count agrees.
import assert from 'node:assert/strict'
import { startFlow } from '../factory/scene.mjs'
import { addPr, changeData, changeWorld } from '../answers.mjs'

const AREAS = ['Late fees', 'Vendor export', 'Tax forms', 'Client portal', 'Proposal templates', 'Payout schedule', 'Bank feeds']
const JOBS = ['rules per client', 'bulk changes', 'activity log', 'email copy', 'permissions', 'retries when the provider is slow, with a note for the vendor']
const projects = Array.from({ length: 42 }, (_, at) => ({ id: `ANCR-${20000 + at * 10}`, title: `${AREAS[at % 7]}: ${JOBS[Math.floor(at / 7)]}`, subs: Array.from({ length: 5 }, (_sub, n) => ({ id: `ANCR-${20001 + at * 10 + n}`, title: `${['Read model', 'Endpoint', 'Page', 'Emails', 'Clean up'][n]} of ${AREAS[at % 7].toLowerCase()}` })) }))
const ownerOf = new Map()
changeWorld((world) => {
  for (const { id, title, subs } of projects) world.tickets.push({ id, title, state: 'In Progress', assignee: world.viewerName }, ...subs.map((sub) => ({ ...sub, state: 'Todo', parent: id })))
  // No project lists these two, so only Linear knows that one has a parent.
  world.tickets.push({ id: 'ANCR-30000', title: 'Void and unvoid bugs', state: 'In Progress' }, { id: 'ANCR-30001', title: 'Unvoid restores the counts', state: 'Todo', parent: 'ANCR-30000' }, { id: 'ANCR-30002', title: 'Remove the adapters', state: 'Todo' })
})
projects.forEach((project, at) =>
  project.subs.forEach((sub, n) => {
    const number = 20000 + at * 10 + n
    ownerOf.set(number, { project, sub })
    addPr(number, `Change ${n + 1} for it [${sub.id}]`, { head: `p-${number}`, base: n === 1 && at % 3 === 0 ? `p-${number - 1}` : 'master', draft: false })
  }),
)
// GitHub is asked for the 100 newest open PRs; the fake one answers in the order of its list.
addPr(30001, 'Counts after an unvoid [ANCR-30001]', { head: 'unvoid', draft: false })
addPr(30002, 'Adapters are gone', { head: 'alex/ancr-30002-adapters', draft: false })
changeWorld((world) => world.prs.unshift(...world.prs.splice(-2)))
changeData('projects.json', (data) => data.projects.push(...projects.map(({ id }) => ({ ticket: id, addedAt: new Date().toISOString() }))))

const { page, scene, see, goWork, api, finish } = await startFlow('names')
await api('/inbox/refresh', {})
// The name of the project stands above its rows, or is the title of the only one.
const placeOfRow = (key) =>
  page.locator(`[data-row="${key}"]`).evaluate((row) => {
    let head = row
    while (!head.matches('.sf-board-head')) head = head.previousElementSibling
    return [head.querySelector('.sf-row-title').textContent, row.querySelector('.sf-path')?.textContent].filter(Boolean).join(' › ')
  })
const header = () => page.locator('.sf-title .sf-muted').first().innerText()
const pick = page.getByRole('button', { name: 'Show one project' })
const one = (text) => text.replace(/\s+/g, ' ').trim()

await scene('200 rows, and every one of a PR names its project and its sub-ticket', async () => {
  await goWork()
  const inbox = await api('/inbox')
  const rows = [...inbox.blocked, ...inbox.fresh]
  assert.ok(rows.length >= 190, `${rows.length} rows`)
  let checked = 0
  for (const row of rows) {
    const owner = row.pr && ownerOf.get(row.pr.number)
    if (!owner) continue
    const shown = one(await placeOfRow(row.key))
    assert.equal(shown, `${owner.project.title} ${owner.project.id} › ${owner.sub.title} ${owner.sub.id}`)
    checked += 1
  }
  assert.ok(checked >= 160, `only ${checked} rows checked`)
})
await scene('a row takes two lines at most, however long its names are', async () => {
  const tall = await page.locator('[data-row^="review:"]').evaluateAll((rows) => rows.filter((row) => row.getBoundingClientRect().height > 64).map((row) => row.innerText))
  assert.deepEqual(tall, [])
})
await scene('a PR of no project goes under the parent Linear names, or is a project of its own', async () => {
  assert.equal(one(await placeOfRow('review:pr:anchor-g/mono#30001')), 'Void and unvoid bugs ANCR-30000 › Unvoid restores the counts ANCR-30001')
  assert.equal(one(await placeOfRow('review:pr:anchor-g/mono#30002')), 'Remove the adapters ANCR-30002')
})
await scene('the filter lists each project once, most blocked first, and no sub-ticket', async () => {
  await pick.click()
  const lines = (await page.getByRole('option').allInnerTexts()).map(one)
  const inbox = await api('/inbox')
  assert.equal(lines[0], `All projects ${inbox.blocked.length} blocked · ${inbox.fresh.length} new`)
  assert.match(lines.at(-1), /^No project /)
  const blocked = lines.slice(1, -1).map((line) => Number(/ (\d+) blocked/.exec(line)?.[1] ?? 0))
  assert.deepEqual(blocked, [...blocked].sort((left, right) => right - left))
  const sum = (word) => lines.slice(1).reduce((total, line) => total + Number(new RegExp(` (\\d+) ${word}`).exec(line)?.[1] ?? 0), 0)
  assert.deepEqual([sum('blocked'), sum('new')], [inbox.blocked.length, inbox.fresh.length])
  for (const { sub } of ownerOf.values()) assert.ok(!lines.some((line) => line.includes(sub.id)), `${sub.id} is offered as a project`)
})
await scene('find one by a word of its name, with the keyboard alone', async () => {
  await page.keyboard.type('bulk late')
  assert.match(one(await page.getByRole('option').first().innerText()), /^Late fees: bulk changes ANCR-20070/)
  await page.keyboard.press('Enter')
  await page.waitForURL(/in=ANCR-20070/)
  const inbox = await api('/inbox')
  const mine = (rows) => rows.filter((row) => row.project === 'ANCR-20070').length
  assert.equal(await header(), `${mine(inbox.blocked)} of ${inbox.blocked.length} blocked on you · ${mine(inbox.fresh)} of ${inbox.fresh.length} new`)
  const heads = await page.locator('.sf-inbox .sf-board-head .sf-row-title').allInnerTexts()
  assert.equal(heads.length, 1)
  assert.match(one(heads[0]), /^Late fees: bulk changes ANCR-20070/)
})
await scene('the choice survives a reload, and the sidebar and the tab still count everything', async () => {
  await page.reload()
  await see(/ of \d+ blocked on you/)
  const total = (await api('/inbox')).count
  assert.equal(await page.locator('.sf-place-work .sf-count').innerText(), String(total))
  assert.equal(/^\((\d+)\)/.exec(await page.title())?.[1], String(total))
  assert.match(await header(), new RegExp(` of ${total} blocked on you`))
})
await scene('one click shows all projects again', async () => {
  await page.getByRole('button', { name: 'Show all projects' }).click()
  await page.getByText(/^\d+ blocked on you · \d+ new$/).waitFor()
  assert.ok(!page.url().includes('in='))
})
await scene('find one by its id on a phone', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await pick.click()
  await page.keyboard.type('20410')
  await page.getByRole('option').first().click()
  await page.getByRole('button', { name: 'Show all projects' }).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.setViewportSize({ width: 1440, height: 900 })
})
await finish()
