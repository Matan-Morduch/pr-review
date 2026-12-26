import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import type { ClaudeView } from '../../factory/prPlace'
import { ClaudeViews } from './ClaudeViews'

const words = (view: ClaudeView) =>
  renderToStaticMarkup(createElement(ClaudeViews, { view, rounds: 2, onView: () => undefined }))
    .replace(/<[^>]*>/g, '|')
    .split('|')
    .filter(Boolean)

test('the conversation has one link, History', () => {
  expect(words('chat')).toEqual(['History'])
})

test('History has both other views and the way back, whichever an old link opened', () => {
  expect(words('cycles')).toEqual(['‹ Conversation', 'Rounds (2)', 'How it was prepared'])
  expect(words('ordering')).toEqual(words('cycles'))
})
