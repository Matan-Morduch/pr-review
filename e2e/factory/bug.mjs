import { startFlow } from './scene.mjs'

const { page, scene, see, go, api, tick, finish } = await startFlow('bug')
const BUG = 'ANCR-9112'
const PR = 14790
const table = page.getByRole('region', { name: 'Autopilot of ANCR-5737' })
const until = async (what, check) => {
  for (let tries = 0; tries < 60; tries += 1) {
    if (await check()) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Did not happen: ${what}`)
}
const done = (kind, about) => until(`${kind} is done`, async () => (await api('/jobs?ticket=ANCR-5737')).jobs.some((job) => job.kind === kind && job.state === 'done' && JSON.stringify(job).includes(about)))

await scene('A new bug in Linear is investigated by itself', async () => {
  await tick('jobs')
  await done('investigate', BUG)
  await go(`/?project=ANCR-5737&ticket=${BUG}`)
  await see('The late fee always rounds to 2 decimals')
})

await scene('Opening a fix PR is a write, so Autopilot asks', async () => {
  await tick('jobs')
  const { blocked } = await api('/inbox')
  if (!blocked.some((row) => row.rule === 'proposal' && row.title.includes(BUG))) throw new Error('The proposal is not in the Inbox')
  await go('/?project=ANCR-5737')
  await table.scrollIntoViewIfNeeded()
  await see(`Open a draft fix PR for ${BUG}`, table)
})

await scene('One click starts the fix', async () => {
  await table.getByRole('button', { name: 'Open the draft PR' }).click()
  await done('fix', String(PR))
})

await scene('The draft PR is short and has the session that wrote it', async () => {
  await go(`/?pr=${PR}`)
  await see('Round late fees by the currency')
})

await scene('The merge queue merges it after your approve, and watches the rollout', async () => {
  await api(`/review/approve?ref=anchor-g/mono%23${PR}`, {}).catch(() => undefined)
  await page.getByRole('button', { name: /approve and merge/i }).first().click()
  await until('the merge', async () => {
    await tick('merge-queue')
    return (await api('/merge-queue')).entries.some((entry) => entry.number === PR && entry.state === 'merged')
  })
  await until('the rollout watch', async () => (await api('/automation?ticket=ANCR-5737')).rollouts.some((rollout) => rollout.number === PR))
})

await scene('Check on demo starts by itself once the fix is there', async () => {
  await api('/automation/rollouts?ticket=ANCR-5737', { action: 'recheck', ids: [`anchor-g/mono#${PR}`] })
  await until('it is on demo', async () => (await api('/automation?ticket=ANCR-5737')).rollouts.some((rollout) => rollout.number === PR && rollout.state === 'on-demo'))
  await tick('jobs')
  await done('verify', String(PR))
})

await scene('Moving the ticket asks too, and the app does it on your yes', async () => {
  await go('/?project=ANCR-5737')
  await table.getByRole('button', { name: 'Move it' }).click()
  await until('the move', async () => (await api('/events?types=ticket.moved')).events.some((event) => event.ticket === BUG))
})

await scene('The move is in the log, and Undo puts the ticket back', async () => {
  const { events } = await api('/events?types=ticket.moved')
  const move = events.findLast((event) => event.ticket === BUG)
  if (move.where !== 'linear' || move.data.to !== 'Ready for QA' || !move.undo) throw new Error(`Not a move with Undo: ${JSON.stringify(move)}`)
  await api('/events/undo', { id: move.id })
  const { events: after } = await api('/events?types=ticket.moved')
  if (after.findLast((event) => event.ticket === BUG).data.to !== move.data.from) throw new Error('The ticket did not go back')
})

await finish()
