// What the fake Claude answers in a flow. Written into the sandbox of this run only.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const answers = (list) => {
  const file = path.join(process.env.E2E_SANDBOX ?? '', 'answers.json')
  if (!process.env.E2E_SANDBOX) throw new Error('Run the flows with: node e2e/factory/run.mjs')
  const before = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify([...list, ...before]))
}
export const json = (text, value) => `${text}\n${JSON.stringify(value)}`

const sandboxFile = (name) => path.join(process.env.E2E_SANDBOX ?? '', name)

// Changes what the fake GitHub and Linear hold, as if a session or a person did it.
export const changeWorld = (apply) => {
  const world = JSON.parse(readFileSync(sandboxFile('world.json'), 'utf8'))
  apply(world)
  writeFileSync(sandboxFile('world.json'), JSON.stringify(world, null, 1))
}
export const addPr = (number, title, over) =>
  changeWorld((world) => world.prs.push({ repo: 'anchor-g/mono', number, title, state: 'OPEN', draft: true, base: 'master', sha: String(number).padStart(40, 'a'), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), files: [{ path: `services/part${number}.go`, status: 'added', patch: '@@ -0,0 +1,1 @@\n+package part' }], checks: 'SUCCESS', ...over }))

// Every machine says it has almost no memory left, or has room again.
export const machinesFull = (full, hosts = ['dev-vm', 'anchor-mac', 'homebox']) => {
  mkdirSync(sandboxFile('full'), { recursive: true })
  for (const host of hosts) full ? writeFileSync(sandboxFile(`full/${host}`), '') : rmSync(sandboxFile(`full/${host}`), { force: true })
}
// What went out of the app so far: to Slack, Linear, GitHub, herdr and Claude.
export const outward = () => (existsSync(sandboxFile('outward.jsonl')) ? readFileSync(sandboxFile('outward.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [])

// Changes one of the app's own files before the flow starts, such as jobs.json.
export const changeData = (name, apply) => {
  const file = sandboxFile(path.join('data', name))
  const data = JSON.parse(readFileSync(file, 'utf8'))
  apply(data)
  writeFileSync(file, JSON.stringify(data))
}
