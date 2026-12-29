import { describe, expect, it } from 'vitest'
import { designAsked, designRule, leadDesignRead, READ_DESIGN } from './leadDesign'
import { emptyWork, type WorkItem } from './work'

const AT = '2026-12-16T13:00:00.000Z'
const DIR = '~/.pr-review/work/w-1/design'
const CANVAS = 'https://claude.ai/artifact/abc'
const withCanvas = (extra: Partial<WorkItem> = {}): WorkItem => ({
  ...emptyWork('w-1', 'ticket', 'homebox', AT),
  links: [{ url: CANVAS, kind: 'canvas', addedAt: AT, sentAt: AT }],
  ...extra,
})

describe('what the lead is told about the design canvas', () => {
  it('nothing when the work has no canvas link', () => {
    expect(designRule(emptyWork('w-1', 'ticket', 'homebox', AT), 'anchor-mac', DIR)).toBe('')
  })

  it('an unread canvas: the app reads it on the team machine when the lead writes the line, never screenshots or a session', () => {
    const rule = designRule(withCanvas(), 'anchor-mac', DIR)
    expect(rule).toContain(CANVAS)
    expect(rule).toContain('anchor-mac')
    expect(rule).toContain(DIR)
    expect(rule).toContain(READ_DESIGN)
    expect(rule).toContain('Read the design')
    expect(rule).toMatch(/screenshots/)
    expect(rule).toMatch(/herdr sessions/)
    expect(rule).toMatch(/other machines/)
  })

  it('a read design: where its boards are saved and which they are', () => {
    const rule = designRule(withCanvas({ designReadAt: '2026-12-16T14:00:00.000Z', design: [{ name: 'Change role', title: 't', summary: 's', file: 'Change-Role.html' }] }), 'anchor-mac', DIR)
    expect(rule).toContain(DIR)
    expect(rule).toContain('Change role (Change-Role.html)')
    expect(rule).toContain('copies them to the same folder on the machine of every session it opens')
    expect(rule).not.toContain(READ_DESIGN)
  })

  it('the last read failed: says why', () => {
    const failed = withCanvas({ messages: [{ role: 'claude', text: 'It belongs to another organization.', at: AT, step: 'design', failed: true }] })
    expect(designRule(failed, 'anchor-mac', DIR)).toContain('It belongs to another organization.')
  })

  it('a failure before the latest read is not mentioned', () => {
    const later = withCanvas({
      designReadAt: '2026-12-16T15:00:00.000Z',
      design: [{ name: 'Board', title: 't', summary: 's', file: null }],
      messages: [{ role: 'claude', text: 'old failure', at: AT, step: 'design', failed: true }],
    })
    expect(designRule(later, 'anchor-mac', DIR)).not.toContain('old failure')
  })

  it('no team machine: Matan has to add one', () => {
    expect(designRule(withCanvas(), null, DIR)).toMatch(/Settings → Connections/)
  })
})

describe('the lead asking the app to read the design', () => {
  it('is the line on its own in the answer', () => {
    expect(designAsked(['I need the boards.', `${READ_DESIGN}\n`])).toBe(true)
    expect(designAsked([`Some text\n  ${READ_DESIGN}  \nmore`])).toBe(true)
  })
  it('is not a mention inside a sentence', () => {
    expect(designAsked([`I could write ${READ_DESIGN} later`])).toBe(false)
  })
  it('reads the design, then starts the lead again, marked so it cannot ask in a loop', () => {
    expect(leadDesignRead(DIR)).toEqual({ step: 'design', then: { step: 'ask', afterDesign: true, text: expect.stringContaining(DIR) } })
  })
})

describe('the design read on the team machine', () => {
  it('reads a Claude Design canvas through its files, since the page of a typed artifact is not served', async () => {
    const { designPrompt } = await import('./prompts')
    const prompt = designPrompt([CANVAS], DIR)
    expect(prompt).toContain('list_files')
    expect(prompt).toContain('read_file')
    expect(prompt).toContain('project/*.dc.html')
  })
})
