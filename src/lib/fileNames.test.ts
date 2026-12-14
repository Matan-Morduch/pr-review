import { readdirSync } from 'node:fs'
import { expect, it } from 'vitest'

// The app is deployed from a Mac, where Notices.tsx and notices.ts are the same name for an import without an ending.
it('no two source files differ only in upper and lower case', () => {
  const seen = new Map<string, string>()
  const clashes: string[] = []
  for (const folder of ['src', 'server', 'e2e', 'sandbox']) {
    for (const entry of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
      const name = `${folder}/${entry}`
      if (!/\.(tsx?|mjs)$/.test(name)) continue
      const key = name.replace(/\.(tsx?|mjs)$/, '').toLowerCase()
      const other = seen.get(key)
      if (other) clashes.push(`${other} and ${name}`)
      seen.set(key, name)
    }
  }
  expect(clashes).toEqual([])
})
