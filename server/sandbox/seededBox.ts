import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const encoded = (folder: string) => folder.replace(/[^A-Za-z0-9]/g, '-')
const newBox = (prefix: string) => path.join(mkdtempSync(path.join(tmpdir(), prefix)), 'box')

let template: string | null = null
export const seedOnce = (): string => {
  if (template) return template
  const box = newBox('seeded-')
  execFileSync(process.execPath, ['sandbox/seed.mjs', box], { stdio: 'ignore' })
  template = box
  return box
}

const swapAll = (text: string, swaps: [string, string][]) => swaps.reduce((result, [from, to]) => result.replaceAll(from, to), text)

const rewrite = (folder: string, swaps: [string, string][]) => {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const name = swapAll(entry.name, swaps)
    if (name !== entry.name) renameSync(path.join(folder, entry.name), path.join(folder, name))
    const at = path.join(folder, name)
    if (entry.isDirectory()) rewrite(at, swaps)
    if (!entry.isFile()) continue
    const bytes = readFileSync(at)
    if (bytes.includes(0)) continue
    const text = bytes.toString('utf8')
    const changed = swapAll(text, swaps)
    if (changed !== text) writeFileSync(at, changed)
  }
}

// A copy of one seeded sandbox under a new folder: seeding runs git dozens of times, a copy runs none.
export const seededBox = (prefix: string): string => {
  const from = seedOnce()
  const to = newBox(prefix)
  cpSync(from, to, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true })
  const [realFrom, realTo] = [realpathSync(from), realpathSync(to)]
  rewrite(to, [
    [realFrom, realTo],
    [from, to],
    [encoded(realFrom), encoded(realTo)],
    [encoded(from), encoded(to)],
  ])
  return to
}
