// What the fake Claude answers in a flow. Written into the sandbox of this run only.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const answers = (list) => {
  const file = path.join(process.env.E2E_SANDBOX ?? '', 'answers.json')
  if (!process.env.E2E_SANDBOX) throw new Error('Run the flows with: node e2e/factory/run.mjs')
  const before = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify([...list, ...before]))
}
export const json = (text, value) => `${text}\n${JSON.stringify(value)}`
