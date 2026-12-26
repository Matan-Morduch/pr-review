import { startFlow } from './scene.mjs'

const { page, scene, see, go, goWork, api, tick, finish } = await startFlow('bug')
const BUG = 'ANCR-9112'
const PR = 14790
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
  await go(`/?item=bug:${BUG}`)
  await see('The late fee always rounds to 2 decimals')
})

await scene('Opening a fix PR is a write, so Autopilot asks', async () => {
  await tick('jobs')
  const { blocked } = await api('/inbox')
  const asks = blocked.find((row) => row.rule === 'proposal' && row.place?.sub?.id === BUG)
  if (!asks) throw new Error('The proposal is not in the Inbox')
  // The bug is said by its name, its id stays small on the row.
  if (!asks.title.includes(`Open a draft PR that fixes "${asks.place.sub.name}"`)) throw new Error(`The proposal does not name the bug: ${asks.title}`)
  await goWork()
  await see(`Open a draft PR that fixes "${asks.place.sub.name}"`)
})

await scene('One click starts the fix', async () => {
  await page.getByRole('button', { name: 'Open the draft PR' }).click()
  await done('fix', String(PR))
})

await scene('The draft PR is short and has the session that wrote it', async () => {
  await go(`/?item=bug:${BUG}`)
  await see(new RegExp(`#${PR}`), page.locator('[aria-label="Pull requests"]'))
  await go(`/?pr=${PR}`)
  await see('Round late fees by the currency')
})

await scene('The merge queue merges it after your approve, and watches the rollout', async () => {
  // Autopilot prepares the review by itself: the app reads GitHub as soon as the fix has a pull request.
  await until('the review is prepared', async () => {
    await tick('jobs')
    return page.getByRole('button', { name: 'Viewed, next step' }).first().isVisible()
  })
  await page.getByRole('button', { name: 'Viewed, next step' }).first().click()
  await page.getByRole('button', { name: /^approve and merge/i }).first().click({ timeout: 20_000 })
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
  await goWork()
  await page.getByRole('button', { name: 'Move it' }).click()
  await until('the move', async () => (await api('/events?types=ticket.moved')).events.some((event) => event.ticket === BUG))
})

await scene('The move is in the log, and Undo puts the ticket back', async () => {
  const { events } = await api('/events?types=ticket.moved')
  const move = events.findLast((event) => event.ticket === BUG)
  if (move.where !== 'linear' || move.data.to !== 'Ready for QA' || !move.undo) throw new Error(`Not a move with Undo: ${JSON.stringify(move)}`)
  await go('/?at=activity&view=history')
  await page.locator('.sf-row').filter({ hasText: `Moved ${BUG} to Ready for QA` }).first().getByRole('button', { name: 'Undo' }).click()
  await until('the undo', async () => (await api('/events?types=ticket.moved')).events.findLast((event) => event.ticket === BUG).id !== move.id)
  const { events: after } = await api('/events?types=ticket.moved')
  if (after.findLast((event) => event.ticket === BUG).data.to !== move.data.from) throw new Error('The ticket did not go back')
})

await finish()
