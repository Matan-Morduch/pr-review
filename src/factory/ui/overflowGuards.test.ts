import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// On 18 Dec 2026 long answer options ran out of the question card on one line, words of the Next card broke one per line next to its buttons, and the lead's chat ran past the window.
const SRC = path.resolve(import.meta.dirname, '../..')
const css = (file: string) => readFileSync(path.join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const ruleOf = (sheet: string, selector: string): string => {
  const found = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, selectors]) => selectors.split(/,(?![^(]*\))/).some((one) => one.trim() === selector))
  return found?.[2] ?? ''
}

describe('long text stays inside its card', () => {
  it('an answer option wraps inside the question card, left-aligned', () => {
    const rule = ruleOf(css('factory/item/openQuestions.css'), '.sf-question .sf-answer-option')
    expect(rule).toContain('white-space: normal')
    expect(rule).toContain('text-align: left')
    expect(rule).toContain('max-width: 100%')
  })

  it('the text of the Next card keeps room for whole words and the buttons wrap under it', () => {
    const kit = css('factory/ui/kit.css')
    expect(ruleOf(kit, ':is(.sf-next, .sf-strip) > :not(.sf-mark, .sf-right)')).toMatch(/min-width: min\(12rem, 100%\)/)
    expect(ruleOf(kit, ':is(.sf-next, .sf-strip) .sf-row-detail')).toContain('overflow-wrap: break-word')
    expect(ruleOf(kit, '.sf-next')).toContain('flex-wrap: wrap')
    expect(ruleOf(kit, '.sf-next > .sf-right')).toContain('flex-wrap: wrap')
  })

  it('the chat is never wider than the room beside the page, and its inline code wraps', () => {
    const item = css('factory/item/item.css')
    expect(ruleOf(item, '.sf-item')).toMatch(/grid-template-columns: minmax\(0, 1fr\) min\(var\(--chat, 360px\), 100% - \d+px\)/)
    expect(ruleOf(item, '.sf-chat .markdown-body code')).toContain('overflow-wrap: anywhere')
  })
})
