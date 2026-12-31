import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { parsedJson, parsedJsonNow } from '../../server/keptJson'
import { readJson, writeJson } from '../../server/store'

const fileWith = (text: string) => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'kept-')), 'one.json')
  writeFileSync(file, text)
  return file
}

it('a file that did not change is parsed once, also for readers at the same moment', async () => {
  const file = fileWith('{"a":[1]}')
  const [first, second] = await Promise.all([parsedJson(file), parsedJson(file)])
  expect(second).toBe(first)
  expect(await readJson(file)).toBe(first)
  expect(parsedJsonNow(file)).toBe(first)
})

it('a save and a change from outside are seen at once', async () => {
  const file = fileWith('{"a":1}')
  expect(await readJson(file)).toEqual({ a: 1 })
  for (const a of [2, 3, 4, 5]) {
    await writeJson(file, { a })
    expect(await readJson(file)).toEqual({ a })
  }
  writeFileSync(file, '{"a":66}')
  expect(await readJson(file)).toEqual({ a: 66 })
})

it('a save counts even when size and time of the file stay the same', async () => {
  const file = fileWith('{"a":1}')
  const at = statSync(file).mtime
  utimesSync(file, at, at)
  await readJson(file)
  await writeJson(file, { a: 2 })
  utimesSync(file, at, at)
  expect(await readJson(file)).toEqual({ a: 2 })
})

it('a broken or missing file is never answered from before', async () => {
  const file = fileWith('{"a":1}')
  await readJson(file)
  writeFileSync(file, '{"a":')
  await expect(readJson(file)).rejects.toThrow('could not be read')
  rmSync(file)
  expect(await readJson(file)).toBeNull()
})

it('a kept value cannot be changed by one of its readers', async () => {
  const value = (await parsedJson(fileWith('{"a":{"b":[1]}}'))) as { a: { b: number[] } }
  expect(() => value.a.b.push(2)).toThrow()
})
