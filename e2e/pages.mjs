// Opens every page, takes a screenshot of each and fails on a page error or an empty page.
// Usage: E2E_URL=http://127.0.0.1:5298 node e2e/pages.mjs [name...]
import { BASE, open, SHOTS } from './browser.mjs'

const PAGES = {
  inbox: '/?at=inbox', work: '/?at=work', activity: '/?at=activity', settings: '/?at=settings', item: '/?item=feature:ANCR-5737',
  hub: '/', project: '/?project=ANCR-5737', 'project-48': '/?project=ANCR-8052', pr: '/?pr=14737', 'pr-plain': '/?pr=14738', 'pr-stopped': '/?pr=14166', today: '/?today=1', prs: '/?prs=1', agents: '/?agents=1', queue: '/?merge=1',
  'work-item': '/?work=w-aaaa00005737', 'work-idea': '/?work=w-aaaa00000d1e', 'work-alert': '/?work=w-aaaa000a1e27', 'work-task': '/?work=w-aaaa00007a5c', start: '/?start=1', new: '/?new=ticket', improve: '/?improve=1',
}
const wanted = process.argv.slice(2)
const { page, errors, shot, close } = await open()
let failed = 0
for (const [name, address] of Object.entries(PAGES)) {
  if (wanted.length > 0 && !wanted.includes(name)) continue
  errors.length = 0
  await page.goto(BASE + address)
  await page.waitForTimeout(1500)
  const text = (await page.locator('body').innerText()).trim()
  await shot(`page-${name}`)
  const bad = errors.filter((error) => !/Failed to load resource|net::ERR/.test(error))
  if (text.length < 80 || bad.length > 0) failed += 1
  console.log(`${text.length < 80 || bad.length > 0 ? 'FAIL' : 'ok  '} ${name} ${bad.join(' | ').slice(0, 300)}`)
}
await close()
console.log(`Screenshots in ${SHOTS}`)
process.exit(failed > 0 ? 1 : 0)
