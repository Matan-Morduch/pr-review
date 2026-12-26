import fs from 'node:fs'
import path from 'node:path'
const edit = (file, change) => { const value = JSON.parse(fs.readFileSync(file, 'utf8')); fs.writeFileSync(file, JSON.stringify(change(value) ?? value)) }
const pr = (world, number) => world.prs.find((one) => one.number === number)
const btn = (p, name) => p.getByRole('button', { name })
/** One stopped merge that asks a question, and one pull request whose checks still run after you approve it. */
export const mergeWorld = (dir) => {
  edit(path.join(dir, 'world.json'), (world) => { Object.assign(pr(world, 13839), { checks: 'PENDING', mergeState: 'BLOCKED' }) })
  edit(path.join(dir, 'data/merge-queue.json'), (queue) => {
    const summary = 'No card: show an error, or take the default card like master?'
    Object.assign(queue.entries[0], { note: summary, lastFix: undefined, decision: { kind: 'question', summary, baseRef: 'master', recommended: 'B', why: 'It keeps what master shipped and what the ticket asks.',
      conflicts: [{ file: 'services/pay.go', base: 'takes the default card of the vendor when the method is missing', pr: 'returns ErrMissingMethod instead' }],
      options: [{ id: 'A', label: 'Keep the error of this PR', detail: 'The default card of master goes away here.' }, { id: 'B', label: 'Take the default card, and show the error only when there is none', detail: 'Both changes stay, with one new test.' }] } })
  })
  edit(path.join(dir, 'answers.json'), (answers) => [
    { match: '^This is the merge queue of the PR review app\\. PR #14166', delayMs: 1200, text: `Merged master in and pushed.\n${JSON.stringify({ result: 'pushed', logicChanged: false, summary: 'Took the default card, and kept the error when there is none.' })}` },
    { match: '^Restack these stacked PR branches', delayMs: 9000, text: `Done.\n${JSON.stringify({ results: [14167, 14168, 14169, 14170].map((number) => ({ pr: number, status: 'restacked', note: '' })) })}` },
    ...answers,
  ])
}
export default { prepare: mergeWorld, start: '/?pr=13839', steps: [
  { do: async ({ click, page, to, wait, zoom }) => { zoom(1.5, { x: 850, y: 40, width: 430, height: 360 }); await click(btn(page, 'More about this PR').first()); await wait(500); await wait(500); await click(btn(page, /^Approve and merge/).last()); await wait(300); zoom(1.5, { x: 0, y: 60, width: 850, height: 300 }); await to(page.getByText('checks are running').first()); await wait(1800) } },
  { do: async ({ base, page, to, wait, zoom }) => { zoom(); await page.goto(base + '/?at=activity'); const row = page.locator('.sf-row', { hasText: '#14736' }).first(); await row.waitFor(); await wait(400); zoom(1.33, { x: 272, y: 330, width: 960, height: 220 }); await wait(300); await to(row.getByText(/Update/).first()); await wait(2600); await to(btn(row, 'Stop merging')) } },
  { do: async ({ page, to, wait, zoom }) => { zoom(1.5, { x: 0, y: 40, width: 700, height: 200 }); await to(page.getByText('Activity', { exact: true }).first()); await wait(500); await to(btn(page, 'Now').or(page.getByRole('tab', { name: 'Now' })).or(page.getByRole('radio', { name: 'Now' })).first()) } },
  { do: async ({ click, page, place, to, wait, zoom }) => { zoom(); await click(page.getByRole('link', { name: /^Work/ }).first()); const more = page.locator('.sf-board-head', { hasText: 'Payment method fallback' }).getByRole('button', { name: /^Show/ }).first(); await more.waitFor(); await wait(300); await click(more); const row = page.locator('[data-row]', { hasText: /Merge stopped/  }).first(); await row.waitFor(); await place(row, 300); zoom(1.3, { x: 272, y: 220, width: 984, height: 220 }); await to(row.locator('> :first-child')); await wait(2200) } },
  { do: async ({ area, click, dir, page, wait, zoom, to }) => { await click(page.locator('[data-row]', { hasText: /Merge stopped/  }).first().getByText('Resolve', { exact: true })); const card = page.locator('.pr-merge-answer'); await card.waitFor(); await wait(400); zoom(1.5, { ...(await area(card)), x: 0, width: 850 }); const pick = card.getByRole('button', { name: /^B · / }); await to(card.getByText('returns ErrMissingMethod instead').first()); await wait(1900); await to(pick); await wait(1300); edit(path.join(dir, 'world.json'), (world) => { Object.assign(pr(world, 14166), { mergeable: 'MERGEABLE', mergeState: 'CLEAN', checks: 'SUCCESS' }); Object.assign(pr(world, 14167), { movedOffRef: 'pay-1' }) }); await click(pick); await wait(300); zoom(); await page.getByText(/into master/).first().waitFor({ timeout: 20000 }); zoom(1.35, { x: 0, y: 40, width: 940, height: 300 }); await to(page.getByText(/into master/).first()); await wait(1600) } },
  { do: async ({ area, click, page, to, wait, zoom }) => { await click(btn(page, 'Open the project').or(page.getByRole('link', { name: 'Open the project' })).first()); const next = page.locator('.sf-next'); const up = next.getByRole('button', { name: 'Update…' }); await up.waitFor({ timeout: 20000 }); await wait(300); zoom(1.5, { x: 280, y: 60, width: 620, height: 200 }); await to(next.getByText(/^Next/).first()); await wait(1500); await click(up); const d = page.getByRole('dialog').first(); await d.waitFor(); zoom(1.4, await area(d)); await wait(900); await click(d.getByRole('button', { name: /^Update \d PRs?$/ })); await wait(1500) } },
  { do: async ({ click, page, to, wait, zoom }) => { await click(page.getByRole('dialog').first().getByText('Activity', { exact: true })); zoom(); const head = page.getByText(/one at a time, only what you approved/).first(); await head.waitFor(); await wait(300); zoom(1.33, { x: 272, y: 330, width: 960, height: 220 }); await to(head); await wait(2300); } },
] }
