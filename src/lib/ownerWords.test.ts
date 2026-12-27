import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// Every copy of the app belongs to somebody else: use ownerName(), ownerFullName() and branchPrefix() of src/lib/owner.ts.
const ALLOWED: Record<string, string[]> = {
  // Where the app itself lives on GitHub, for every copy.
  'server/videos.ts': ['repos/Matan-Morduch/pr-review/releases'],
  'src/deploy/deployState.ts': ["path: '/Users/matanmorduch/Desktop/Projects/Anchor/anchor-deployment'"],
  'src/work/prompts.ts': ["['Matan', 'the owner', ownerName()]"],
}

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src', 'server', 'skills', 'demo-tools'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => /\.(tsx?|mjs|md)$/.test(file) && !/\.test\.ts$|ForTests\.ts$|^server\/sandbox\//.test(file))
const read = (file: string) => (ALLOWED[file] ?? []).reduce((text, allowed) => text.replace(allowed, ''), readFileSync(file, 'utf8'))

it('no text of the app names one fixed owner', () => {
  const found = files.flatMap((file) =>
    read(file)
      .split('\n')
      .flatMap((line, index) => (/matan/i.test(line) ? [`${file}:${index + 1} ${line.trim().slice(0, 120)}`] : [])),
  )
  expect(files.length).toBeGreaterThan(300)
  expect(found).toEqual([])
})

// Texts with the name are functions, as the name can arrive late. Put into a text without the brackets, the code itself would be sent to Claude.
it('a text that is a function is always called', () => {
  const sources = files.filter((file) => /\.tsx?$/.test(file)).map((file) => ({ file, text: read(file) }))
  const names = new Set(sources.flatMap(({ text }) => [...text.matchAll(/^(?:export )?const ([A-Z][A-Z0-9_]+) = \(\)(?:: [^=]+)? =>/gm)].map((match) => match[1])))
  expect(names.has('SAFETY')).toBe(true)
  const found = sources.flatMap(({ file, text }) => {
    const body = text.replace(/^import [\s\S]*? from .*$/gm, '')
    return [...names]
      .filter((name) => new RegExp(`\\$\\{${name}\\}|^\\s*${name},$`, 'm').test(body))
      .map((name) => `${file} ${name}`)
  })
  expect(found).toEqual([])
})
