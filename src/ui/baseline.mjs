// Writes baseline.json again after raw values were removed: node src/ui/baseline.mjs (it refuses to let a file grow).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { offScale } from './offScale.ts'

const src = path.resolve(import.meta.dirname, '..')
const target = path.join(import.meta.dirname, 'baseline.json')
const before = existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) : null
const now = {}
for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' }).map((one) => one.replaceAll(path.sep, '/')).filter((one) => /\.(css|tsx)$/.test(one) && one !== 'ui/tokens.css').sort()) {
  const values = offScale(readFileSync(path.join(src, file), 'utf8'), file.endsWith('.css'))
  if (before && values.length > (before[file]?.length ?? 0)) throw new Error(`${file} has ${values.length} raw values, the baseline allows ${before[file]?.length ?? 0}`)
  if (values.length > 0) now[file] = values
}
writeFileSync(target, `${JSON.stringify(now, null, 2)}\n`)
console.log(Object.entries(now).map(([file, values]) => `${values.length} ${file}`).join('\n'))
