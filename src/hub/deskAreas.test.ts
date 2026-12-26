import { describe, expect, it } from 'vitest'
import { buildDesk, cleanAreas, type DeskCandidate, deskAreas, inAreaOrder, projectArea, workCandidates } from './desk'

const NOW = new Date('2026-12-08T12:00:00Z')
const candidate = (key: string, extra: Partial<DeskCandidate> = {}): DeskCandidate => ({
  key,
  kind: 'pr',
  project: 'ANCR-1',
  code: key,
  title: key,
  href: `?${key}`,
  state: 'you',
  note: '',
  at: '2026-12-08T10:00:00Z',
  ...extra,
})
const desk = (candidates: DeskCandidate[]) => buildDesk(candidates, { since: '2026-12-01T00:00:00Z', marks: {} }, NOW)

describe('desk areas', () => {
  const alert = (url: string) => ({
    id: 'w-1',
    kind: 'alert',
    title: 'Alert',
    archived: false,
    running: true,
    updatedAt: '',
    alert: null,
    fix: null,
    links: [{ url }],
  })
  const stateOf = () => ({ label: 'Investigating', tone: 'machine' })

  it('tells an escalation from a production alert by its Slack channel', () => {
    expect(workCandidates([{ ...alert('https://x.slack.com/archives/C1/p1'), alertFrom: { escalation: true } }], stateOf)[0]?.area).toBe('escalation')
    expect(workCandidates([{ ...alert('https://x.slack.com/archives/C2/p1'), alertFrom: { escalation: false } }], stateOf)[0]?.area).toBe('production')
    expect(workCandidates([{ ...alert(''), links: [] }], stateOf)[0]?.area).toBe('production')
    expect(workCandidates([{ ...alert(''), kind: 'task' }], stateOf)[0]?.area).toBe('other')
  })

  it('keeps a project whole, in the area of its most urgent item', () => {
    const items = desk([candidate('pr:a'), candidate('work:esc', { area: 'escalation' }), candidate('pr:b', { project: 'ANCR-2' }), candidate('work:prod', { project: '', area: 'production' })])
    expect(deskAreas(items).map((area) => [area.area, area.items.map((item) => item.key)])).toEqual([
      ['escalation', ['pr:a', 'work:esc']],
      ['production', ['work:prod']],
      ['other', ['pr:b']],
    ])
  })

  it('leaves out an empty area', () => {
    expect(deskAreas(desk([candidate('pr:a')])).map((area) => area.area)).toEqual(['other'])
  })

  it('orders the keyboard walk the way the areas show', () => {
    const items = desk([candidate('pr:a'), candidate('work:prod', { project: 'ANCR-2', area: 'production' })])
    expect(inAreaOrder(items).map((item) => item.key)).toEqual(['work:prod', 'pr:a'])
  })
})

describe('tagging a project with an area', () => {
  const items = desk([candidate('pr:a'), candidate('work:esc', { project: 'ANCR-2', area: 'escalation' })])

  it('puts a tagged project in its tag, ahead of what its items suggest', () => {
    expect(deskAreas(items, { 'ANCR-1': 'escalation', 'ANCR-2': 'other' }).map((area) => [area.area, area.items.map((item) => item.key)])).toEqual([
      ['escalation', ['pr:a']],
      ['other', ['work:esc']],
    ])
  })

  it('tells the area a project shows in and whether it was tagged', () => {
    expect(projectArea(items, {}, 'ANCR-2')).toEqual({ area: 'escalation', tagged: false })
    expect(projectArea(items, { 'ANCR-2': 'production' }, 'ANCR-2')).toEqual({ area: 'production', tagged: true })
    expect(projectArea(items, {}, 'ANCR-9')).toEqual({ area: 'other', tagged: false })
  })

  it('accepts only known areas and ticket codes', () => {
    expect(cleanAreas({ 'ANCR-1': 'production', 'ANCR-2': 'weird', bad: 'other' })).toEqual({ 'ANCR-1': 'production' })
    expect(cleanAreas(null)).toEqual({})
  })
})
