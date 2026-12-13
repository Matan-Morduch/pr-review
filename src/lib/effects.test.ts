import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

// In current Chrome the scroll methods return a promise. React takes what an effect returns as its clean-up function, so such an effect blanks the page.
it('no effect returns the result of a scroll call', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.tsx'))
  const wrong = files.filter((name) => /use(Layout)?Effect\(\(\) => (?!void\b)[^{\n]*\.scroll(IntoView|To|By)?\(/.test(readFileSync(path.join('src', name), 'utf8')))
  expect(wrong).toEqual([])
})
