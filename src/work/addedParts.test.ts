import { expect, it } from 'vitest'
import { addedParts } from './addedParts'
import type { Slice } from './work'

const at = '2026-12-30T10:00:00.000Z'
const session = (name: string, branch = name) => ({ name, machine: 'vm', branch, at })
const planned: Slice[] = [{ id: 'S1', title: 'First', lane: 'go', dependsOn: [], tasks: 1, summary: '' }]

it('a part started from the chat is found by the name of its session, titled by its branch', () => {
  const sessions = [session('ab-1-s1'), session('ab-1-s10', 'ab-1-s10-silent-deactivations'), session('ab-1-f4', 'me/ab-1-f4')]
  expect(addedParts(planned, sessions, 'AB-1').map((part) => [part.id, part.title])).toEqual([
    ['S10', 'Silent deactivations'],
    ['F4', 'Added in the chat'],
  ])
})

it('helpers, other tickets and parts you do not need are left out', () => {
  const sessions = [session('ab-1-log-texts'), session('ab-1-design-2'), session('ab-1-s4-finish'), session('ab-9-s2'), session('ab-1-s10')]
  expect(addedParts(planned, sessions, 'AB-1', ['S10'])).toEqual([])
})
