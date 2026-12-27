import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

export const root = process.env.PR_REVIEW_SANDBOX
if (!root) {
  console.error('This command is a sandbox fake and only works with PR_REVIEW_SANDBOX set')
  process.exit(1)
}
export const host = process.env.PR_REVIEW_SANDBOX_HOST ?? 'server'
export const readJson = (name, fallback) => {
  const file = path.join(root, name)
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback
}
// What is missing on this machine for the setup (sandbox/new.mjs).
export const setupFake = () => readJson('setup-fake.json', {})[host] ?? {}
export const log = (entry) => appendFileSync(path.join(root, 'outward.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), host, ...entry })}\n`)
export const stdin = () => {
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}
