// Flow "A PR opened outside the app becomes an item": Track it, the sheet, and the item that carries it on.
import { answers, changeWorld, json, outward } from '../answers.mjs'
import { startFlow } from './scene.mjs'

const { page, scene, see, go, api, tick, finish } = await startFlow('outside')
const PR = 15381
const TICKET = 'ANCR-9687'
const dialog = page.getByRole('dialog')
let item = ''
const MERGE = 'c0ffee'.padEnd(40, '0')
const until = async (what, check) => {
  for (let tries = 0; tries < 80; tries += 1) {
    if (await check()) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Did not happen: ${what}`)
}
const rolloutOf = async () => (await api(`/automation?ticket=${TICKET}`)).rollouts.find((rollout) => rollout.number === PR)
const nextOf = async () => (await api(`/item?id=work:${item}`)).item.next

await scene('A PR nothing tracks offers Track it, with its ticket found', async () => {
  await go(`/?pr=${PR}`)
  await page.getByRole('button', { name: `Track it (${TICKET})` }).waitFor({ timeout: 20_000 })
})

await scene('The sheet reads the ticket, picks Escalation and suggests the related project', async () => {
  await page.getByRole('button', { name: `Track it (${TICKET})` }).click()
  await see('Approve and pay', dialog)
  await see('CS Escalation', dialog)
  const pressed = await dialog.getByRole('group', { name: 'Kind' }).locator('[aria-pressed="true"]').innerText()
  if (pressed.trim() !== 'Escalation') throw new Error(`The kind is ${pressed}, not Escalation`)
  const under = await dialog.locator('select').inputValue()
  if (under !== 'ANCR-5737') throw new Error(`It suggests ${under || 'no project'}, not the related ANCR-5737`)
  await see('Starts at Review', dialog)
  await see(/Claude goes on with the conversation of this PR on dev-vm/, dialog)
  await see(`An escalation never moves ${TICKET} by itself`, dialog)
})

await scene('Create it: the item has the PR and the same Claude, and nothing went out', async () => {
  const before = outward().length
  await dialog.getByRole('button', { name: 'Create it' }).click()
  await page.waitForURL(/item=work/, { timeout: 20_000 })
  item = decodeURIComponent(new URL(page.url()).searchParams.get('item') ?? '').replace(/^work:/, '')
  const work = await api(`/work/item?id=${item}`)
  if (work.kind !== 'alert' || work.ticket !== TICKET || !work.fix?.pr?.endsWith(`/pull/${PR}`) || work.project !== 'ANCR-5737') throw new Error(`The item is not the escalation fix: ${JSON.stringify({ kind: work.kind, ticket: work.ticket, fix: work.fix, project: work.project })}`)
  const session = (await api(`/review?ref=anchor-g/mono%23${PR}`)).review?.target?.sessionId
  if (!session || work.sessionId !== session) throw new Error('The item did not get the PR session')
  const sent = outward().slice(before).filter((entry) => entry.to === 'linear' || entry.to === 'slack' || entry.prompt)
  if (sent.length > 0) throw new Error(`Something went out: ${JSON.stringify(sent).slice(0, 300)}`)
  await see(/review #15381|Review/)
})

await scene('The PR page now opens the item, and a second Track is refused', async () => {
  await go(`/?pr=${PR}`)
  await page.getByRole('link', { name: 'Open the item' }).waitFor({ timeout: 20_000 })
  const again = await fetch(`${process.env.E2E_URL}/api/track-pr?ref=anchor-g/mono%23${PR}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'bug' }) })
  if (again.ok) throw new Error('A tracked PR was tracked twice')
})

await scene('Merged on GitHub, the fix sits in Verify and waits for #15381 to reach demo, without Close', async () => {
  answers([{ match: `has commit ${MERGE} reached the demo environment`, text: json('Not yet.', { deployed: false, detail: 'demo still runs image c7b1cda, without the commit' }) }])
  changeWorld((world) => Object.assign(world.prs.find((pr) => pr.number === PR), { state: 'MERGED', draft: false, mergedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), mergeSha: MERGE }))
  await api('/hub?fresh=1')
  await until('the merge is watched', async () => {
    await tick('automation')
    return Boolean(await rolloutOf())
  })
  await api(`/automation/rollouts?ticket=${TICKET}`, { action: 'recheck', ids: [`anchor-g/mono#${PR}`] })
  await until('the rollout check said it is not on demo', async () => {
    const rollout = await rolloutOf()
    return rollout?.state === 'waiting' && rollout.checks > 0
  })
  const next = await nextOf()
  if (next.text !== `Next by itself: wait for #${PR} to reach demo`) throw new Error(`Next is ${next.text}`)
  if (next.action?.do === 'close' || next.more.some((action) => action.do === 'close')) throw new Error('Close is offered before the dev test')
  await go(`/?item=work:${item}`)
  await see(`wait for #${PR} to reach demo`)
  await see('demo still runs image c7b1cda')
})

await scene('On demo the dev test starts by itself, and only its pass brings Close', async () => {
  answers([{ match: `has commit ${MERGE} reached the demo environment`, text: json('On demo.', { deployed: true, detail: 'every billing pod runs an image with the commit' }) }])
  await api(`/automation/rollouts?ticket=${TICKET}`, { action: 'recheck', ids: [`anchor-g/mono#${PR}`] })
  await until('it is on demo', async () => (await rolloutOf())?.state === 'on-demo')
  await until('the dev test passed', async () => {
    await tick('jobs')
    return (await api(`/jobs?ticket=${TICKET}`)).jobs.some((job) => job.kind === 'verify' && job.input.pr === String(PR) && job.state === 'done' && job.result?.fixed === true)
  })
  const next = await nextOf()
  if (next.text !== 'Next: you, close it' || !/dev test of #15381 on demo passed/.test(next.sub)) throw new Error(`Next is ${next.text} · ${next.sub}`)
  const linear = outward().filter((entry) => entry.to === 'linear' && /move|state/i.test(JSON.stringify(entry)) && JSON.stringify(entry).includes(TICKET))
  if (linear.length > 0) throw new Error(`The escalation was moved: ${JSON.stringify(linear).slice(0, 300)}`)
  await go(`/?item=work:${item}`)
  await see('The dev test of #15381 on demo passed')
})

await scene('A question after the dev test keeps the item at Close, with Claude answering beside it', async () => {
  answers([{ match: 'what happens for the user now', text: 'The user now sees why the card was declined.', delayMs: 4000 }])
  await page.getByLabel('Message').fill('what happens for the user now?')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await until('Claude is answering', async () => (await api(`/work/item?id=${item}`)).running === true)
  const asking = await api(`/item?id=work:${item}`)
  if (asking.item.stage !== 'close' || asking.item.next.text !== 'Next: you, close it') throw new Error(`While Claude answers the item is ${asking.item.stage} · ${asking.item.next.text}`)
  if (!asking.item.next.sub.includes('Claude is answering your question')) throw new Error(`Next does not say Claude answers: ${asking.item.next.sub}`)
  await see('Claude is answering your question')
  await until('the answer is in', async () => (await api(`/work/item?id=${item}`)).running !== true)
  const after = await api(`/item?id=work:${item}`)
  if (after.item.stage !== 'close' || after.item.next.text !== 'Next: you, close it' || after.item.next.sub.includes('answering')) throw new Error(`After the answer the item is ${after.item.stage} · ${after.item.next.text} · ${after.item.next.sub}`)
})

await finish()
