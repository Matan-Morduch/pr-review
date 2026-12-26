import { describe, expect, it } from 'vitest'
import { oldPageOf, redirectOf } from './redirects'
import { itemLink, routeOf } from './routes'

const to = (search: string) => {
  const target = redirectOf(search)
  return target && decodeURIComponent(target)
}

describe('old addresses', () => {
  it('each leads to its new place', () => {
    expect(Object.fromEntries(['', '?today=1', '?prs=1', '?merge=1', '?agents=1', '?start=1', '?start=1&tab=alerts', '?improve=1', '?new=ticket', '?new=alert'].map((old) => [old, to(old)]))).toEqual({
      '': '?at=work',
      '?today=1': '?at=work',
      '?prs=1': '?at=work&view=pulls',
      '?merge=1': '?at=activity',
      '?agents=1': '?at=activity',
      '?start=1': '?at=work&view=tickets',
      '?start=1&tab=alerts': '?at=work&filter=alert',
      '?improve=1': '?at=work&filter=this-app',
      '?new=ticket': '?at=work&new=feature',
      '?new=alert': '?at=work&new=bug',
    })
  })
  it('the Inbox is part of Work, with everything its links say', () => {
    expect([to('?at=inbox'), to('?at=inbox&in=ANCR-1'), to('?at=inbox&check=fold'), to('?at=inbox&new=1')]).toEqual(['?at=work', '?at=work&in=ANCR-1', '?at=work&check=fold', '?at=work&new=1'])
    expect(redirectOf('?at=inbox&item=feature%3AANCR-1')).toBeNull()
  })
  it('the seven tabs of Activity are two, and its machines are in Settings', () => {
    expect(['merging', 'waiting', 'watching'].map((view) => to(`?at=activity&view=${view}`))).toEqual(Array(3).fill('?at=activity&view=now'))
    expect([to('?at=activity&view=log&history=feature:ANCR-1'), to('?at=activity&view=week'), to('?at=activity&view=waiting&read=send-1')]).toEqual(['?at=activity&view=history&history=feature:ANCR-1', '?at=activity&view=history', '?at=activity&view=now&read=send-1'])
    expect([to('?at=activity&view=machines'), to('?at=activity&view=machines&move=machine:homebox')]).toEqual(['?at=settings&section=machines', '?at=settings&section=machines&move=machine:homebox'])
    for (const kept of ['?at=activity', '?at=activity&run=job:1', '?at=activity&view=history']) expect(redirectOf(kept)).toBeNull()
  })
  it('a project, a work item and what is inside a project open as items', () => {
    expect([to('?work=w-aaaa00005737'), to('?project=ancr-1'), to('?project=ANCR-1&ticket=ANCR-9'), to('?project=ANCR-1&bug=job-1.0'), to('?project=ANCR-1&improvement=I-3'), to('?project=ANCR-1&orchestrator=1')]).toEqual([
      '?item=work:w-aaaa00005737',
      '?item=feature:ANCR-1',
      '?item=bug:ANCR-9',
      '?item=bug:dt:job-1:0',
      '?item=task:imp:ANCR-1:I-3',
      '?item=feature:ANCR-1&show=chat',
    ])
  })
  it('leaves pull requests, new places and the way back to an old page alone', () => {
    for (const search of ['?pr=7', '?at=work', '?item=feature:ANCR-1', '?old=1', '?old=1&project=ANCR-1', '?pr=7&tab=console']) expect(redirectOf(search)).toBeNull()
  })
  it('never leads to an address that moves again or that nothing opens', () => {
    for (const old of ['', '?x=1', '?today=1', '?work=w-abcdef', '?work=bad', '?project=ANCR-1', '?project=<b>', '?agent=5d9c1c2e-aaaa-4bbb-8ccc-123456789012', '?new=odd', '?improve=1']) {
      const target = redirectOf(old) as string
      expect(redirectOf(target)).toBeNull()
      expect(routeOf(target)).not.toBeNull()
    }
  })
})

describe('an address nothing opens', () => {
  it('leads to Work, not to the old pages', () => {
    for (const odd of ['?at=autopilot', '?at=', '?item=<b>']) expect(redirectOf(odd)).toBe('?at=work')
    expect(redirectOf('?at=autopilot&old=1')).toBeNull()
    expect(redirectOf('?at=work&view=pulls')).toBeNull()
  })
})

describe('the way back to an old page', () => {
  const item = (id: string, over: { ticket?: string; project?: string; workId?: string } = {}) => ({ id, ticket: null, project: null, workId: null, ...over })
  it('is the page that leads to the same item today', () => {
    const items = [item('feature:ANCR-1', { ticket: 'ANCR-1' }), item('bug:ANCR-2', { ticket: 'ANCR-2', project: 'ANCR-1' }), item('bug:dt:f819cd87-4327-40fc-abd0-3206f76e1ff2:1', { project: 'ANCR-1' }), item('task:imp:ANCR-1:I-1', { project: 'ANCR-1' }), item('work:w-aaaa00000d1e', { workId: 'w-aaaa00000d1e' })]
    for (const one of items) {
      const old = oldPageOf(one)
      expect(old).toContain('old=1')
      expect(redirectOf(old ?? '')).toBeNull()
      expect(redirectOf((old ?? '').replace('old=1&', ''))).toBe(itemLink(one.id))
    }
  })
  it('is nothing for an alert nobody looked into', () => {
    expect(oldPageOf(item('bug:alert:C1:17.3'))).toBeNull()
  })
})
