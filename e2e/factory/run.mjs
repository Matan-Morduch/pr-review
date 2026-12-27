// Runs every flow script (or the named ones), each on a freshly seeded sandbox server of its own.
// Usage: node e2e/factory/run.mjs [flow...]   Build first with: npx vite build
// With E2E_URL set, the flows run one after another against that server instead, without seeding.
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

// The scripts in e2e/kept check what is not in the flow player but must stay usable: node e2e/factory/run.mjs --kept [name...]
const kept = process.argv.includes('--kept')
const here = path.join(path.dirname(new URL(import.meta.url).pathname), kept ? '../kept' : '')
const root = path.resolve(here, '..', '..')
const all = readdirSync(here).filter((name) => name.endsWith('.mjs') && !['run.mjs', 'scene.mjs'].includes(name)).map((name) => name.replace('.mjs', ''))
const wanted = process.argv.slice(2).filter((word) => word !== '--kept')
const unknown = wanted.filter((name) => !all.includes(name))
if (unknown.length > 0) throw new Error(`No flow named ${unknown.join(', ')}. There are: ${all.join(', ')}`)
const port = Number(process.env.E2E_PORT ?? 5390)
if (port === 5199) throw new Error('5199 is the live app')

const up = async (url) => {
  for (let tries = 0; tries < 60; tries += 1) {
    const ready = await fetch(`${url}/api/sandbox`).then((response) => response.json(), () => null)
    if (ready?.sandbox === true) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`${url} did not start`)
}
// The setup is there only on a copy that the installer just made.
const NEW_COPY = { PR_REVIEW_INSTALLED: '1', PR_REVIEW_SSH_HOST: 'local', PR_REVIEW_MACHINE_NAME: 'This Mac' }
const failed = []
for (const name of wanted.length > 0 ? wanted : all) {
  let server = null
  let folder = null
  const env = { ...process.env }
  if (!process.env.E2E_URL) {
    // On a Mac the temp folder is a link, and a session's folder would not match the real path of its worktree.
    folder = mkdtempSync(path.join(realpathSync(tmpdir()), `flow-${name}-`))
    rmSync(folder, { recursive: true })
    const isNew = name === 'setup'
    spawnSync(process.execPath, [isNew ? 'sandbox/new.mjs' : 'sandbox/seed.mjs', folder], { cwd: root, stdio: 'ignore' })
    server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview'], { cwd: root, stdio: 'ignore', env: { ...process.env, ...(isNew ? NEW_COPY : {}), PR_REVIEW_SANDBOX: folder, PR_REVIEW_DATA_DIR: path.join(folder, 'data'), PR_REVIEW_PORT: String(port) } })
    env.E2E_URL = `http://127.0.0.1:${port}`
    env.E2E_SANDBOX = folder
    await up(env.E2E_URL)
  }
  console.log(`\n== ${name}`)
  const code = spawnSync(process.execPath, [path.join(here, `${name}.mjs`)], { cwd: root, stdio: 'inherit', env }).status
  if (code !== 0) failed.push(name)
  if (server) {
    const stopped = new Promise((resolve) => server.once('exit', resolve))
    server.kill()
    await stopped
    // A run that the stopped server left behind can still write there for a moment.
    rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  }
}
console.log(failed.length > 0 ? `\nFailed: ${failed.join(', ')}` : '\nAll flows passed.')
process.exit(failed.length > 0 ? 1 : 0)
