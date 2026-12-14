import { expect, it } from 'vitest'
import { createSessionWish } from './sessionWish'

const setup = () => {
  const wish = createSessionWish()
  const sent: string[] = []
  wish.keep('a/b#1', () => sent.push('review'))
  return { wish, sent, has: (ref: string) => wish.take(ref)?.() }
}

it('goes on once when you choose a session for it', () => {
  const { wish, sent, has } = setup()
  wish.choose()
  has('a/b#1')
  has('a/b#1')
  expect(sent).toEqual(['review'])
})

it('a session that another tab or phone chose sends nothing from here, also not later', () => {
  const { wish, sent, has } = setup()
  has('a/b#1')
  wish.choose()
  has('a/b#1')
  expect(sent).toEqual([])
})

it('another action that needs a session takes the place of the wish', () => {
  const { wish, sent, has } = setup()
  wish.forget()
  wish.choose()
  has('a/b#1')
  expect(sent).toEqual([])
})

it('nothing goes on on another PR', () => {
  const { wish, sent, has } = setup()
  wish.choose()
  has('a/b#2')
  expect(sent).toEqual([])
})
