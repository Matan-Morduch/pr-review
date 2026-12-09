import { describe, expect, it } from 'vitest'
import { isMarkdownPath, newTextOf } from './markdownView'

describe('reading a markdown file in the diff', () => {
  it('knows markdown files by their extension', () => {
    expect(['docs/a.md', 'b.MDX', 'c.markdown'].map(isMarkdownPath)).toEqual([true, true, true])
    expect(isMarkdownPath('go/main.go')).toBe(false)
  })

  it('reads the new side of the diff: added and unchanged lines, not removed ones', () => {
    expect(newTextOf([{ kind: 'ctx', text: '# T' }, { kind: 'del', text: 'old' }, { kind: 'add', text: 'new' }, { kind: 'hunk', text: '@@' }])).toBe('# T\nnew')
  })
})
