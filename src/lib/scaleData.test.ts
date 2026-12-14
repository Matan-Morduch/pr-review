import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import type { World, WorldPr } from '../../server/sandbox/world.ts'
import type { Job } from '../hub/jobs'

const base = mkdtempSync(path.join(tmpdir(), 'scale-'))
const make = (name: string) => {
  const root = path.join(base, name)
  execFileSync('node', ['sandbox/scale.mjs', root], { stdio: 'pipe' })
  const read = <T>(file: string) => JSON.parse(readFileSync(path.join(root, file), 'utf8')) as T
  return { root, read, world: read<World>('world.json') }
}
let one: ReturnType<typeof make>
let two: ReturnType<typeof make>
beforeAll(() => {
  one = make('one')
  two = make('two')
}, 120_000)
afterAll(() => rmSync(base, { recursive: true, force: true }))

const projectsOf = ({ read, world }: typeof one) =>
  read<{ projects: { ticket: string }[] }>('data/projects.json').projects.map(({ ticket }) => {
    const subs = world.tickets.filter((entry) => entry.parent === ticket)
    const ids = new Set([ticket, ...subs.map((entry) => entry.id)])
    return { ticket: world.tickets.find((entry) => entry.id === ticket), subs, prs: world.prs.filter((pr) => !pr.author && [...ids].some((id) => pr.title.endsWith(`[${id}]`))) }
  })
const depthOf = (pr: WorldPr, prs: WorldPr[]): number => {
  const parent = prs.find((other) => other.head === (pr.movedOffRef ?? pr.base))
  return parent ? depthOf(parent, prs) + 1 : 1
}

test('the same seed makes the same world', () => {
  const shape = ({ world }: typeof one) => ({ tickets: world.tickets.map(({ id, title, state, parent }) => [id, title, state, parent]), prs: world.prs.map(({ number, title, state, base, files }) => [number, title, state, base, files]) })
  expect(shape(two)).toEqual(shape(one))
})

test('40 projects go on, each with 5 to 15 sub-tickets and a stack of 1 to 48 pull requests and its bug fixes', () => {
  const going = projectsOf(one).filter(({ ticket }) => ticket?.state !== 'Done')
  expect(going).toHaveLength(40)
  for (const { subs } of going) {
    expect(subs.length).toBeGreaterThanOrEqual(5)
    expect(subs.length).toBeLessThanOrEqual(15)
  }
  const stacks = going.map(({ prs }) => prs.filter((pr) => !pr.title.startsWith('fix:')))
  expect(Math.max(...stacks.map((prs) => prs.length))).toBe(48)
  expect(Math.min(...stacks.map((prs) => prs.length))).toBe(1)
  expect(stacks.filter((prs) => prs.some((pr) => depthOf(pr, prs) >= 4)).length).toBeGreaterThan(10)
})

test('no two pull requests of a project do the same, and no code is filler', () => {
  for (const { prs } of projectsOf(one)) expect(new Set(prs.map((pr) => pr.title)).size).toBe(prs.length)
  expect(one.world.prs.flatMap((pr) => pr.files ?? []).filter((file) => /filler/i.test(file.patch) || file.patch.length < 40)).toEqual([])
})

test('a pull request that failed its check on demo is merged, and its bug is not done', () => {
  const failed = one.read<{ jobs: Job[] }>('data/jobs.json').jobs.filter((job) => job.kind === 'verify' && job.result?.fixed === false)
  expect(failed.length).toBeGreaterThan(0)
  for (const job of failed) {
    expect(one.world.prs.find((pr) => pr.number === Number(job.input.pr))?.state).toBe('MERGED')
    expect(one.world.tickets.find((ticket) => ticket.id === job.input.bugs)?.state).not.toBe('Done')
  }
})
