// Usage on the app machine: node - save|compare < scripts/data-check.mjs
// save: records which data files exist and that each JSON file parses.
// compare: fails when a file recorded by the last save is gone or no longer parses, or when fewer PR review files exist.
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const DATA = process.env.DATA_CHECK_DIR ?? path.join(homedir(), 'pr-review', 'data')
const SNAPSHOT = process.env.DATA_CHECK_SNAPSHOT ?? path.join(homedir(), 'backups', 'pr-review', 'data-check.json')
const mode = process.argv[2]

const look = () => {
  const files = {}
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const name = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (entry.name !== 'typeindex' && entry.name !== 'runs' && entry.name !== 'media') walk(path.join(dir, entry.name), name)
        continue
      }
      if (entry.name.endsWith('.tmp')) continue
      const full = path.join(dir, entry.name)
      let parses = null
      if (entry.name.endsWith('.json')) {
        try {
          JSON.parse(readFileSync(full, 'utf8'))
          parses = true
        } catch {
          parses = false
        }
      }
      files[name] = { size: statSync(full).size, parses }
    }
  }
  walk(DATA, '')
  const count = (dir) => {
    try {
      return readdirSync(path.join(DATA, dir)).length
    } catch {
      return 0
    }
  }
  return { at: new Date().toISOString(), files, reviews: Object.keys(files).filter((name) => name.endsWith('.review.json')).length, runs: count('runs'), typeindex: count('typeindex') }
}

const now = look()
const broken = Object.entries(now.files).filter(([, file]) => file.parses === false).map(([name]) => name)
if (mode === 'save') {
  mkdirSync(path.dirname(SNAPSHOT), { recursive: true })
  writeFileSync(SNAPSHOT, JSON.stringify(now))
  console.log(`data check saved: ${Object.keys(now.files).length} files, ${now.reviews} PR reviews, ${now.runs} runs${broken.length ? `, ALREADY BROKEN: ${broken.join(', ')}` : ''}`)
  process.exit(0)
}
const before = JSON.parse(readFileSync(SNAPSHOT, 'utf8'))
const gone = Object.keys(before.files).filter((name) => !now.files[name])
const newlyBroken = broken.filter((name) => before.files[name]?.parses !== false)
const problems = [
  ...gone.map((name) => `missing: ${name}`),
  ...newlyBroken.map((name) => `does not parse: ${name}`),
  ...(now.reviews < before.reviews ? [`PR review files went from ${before.reviews} to ${now.reviews}`] : []),
]
if (problems.length > 0) {
  console.log(`DATA CHECK FAILED (backup taken before the deploy is in ~/backups/pr-review):\n${problems.join('\n')}`)
  process.exit(1)
}
console.log(`data check OK: ${Object.keys(now.files).length} files (was ${Object.keys(before.files).length}), ${now.reviews} PR reviews, every JSON file parses`)
