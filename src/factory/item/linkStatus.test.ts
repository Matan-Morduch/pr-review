import { describe, expect, it } from 'vitest'
import { linkStatusOf, type LinkFacts } from './linkStatus'

const AT = '2026-12-16T12:00:00.000Z'
const canvas = { url: 'https://claude.ai/artifact/x', kind: 'canvas' as const, addedAt: AT, sentAt: null }
const slack = { url: 'https://x.slack.com/archives/C1/p1', kind: 'slack' as const, addedAt: AT, sentAt: null }
const facts = (over: Partial<LinkFacts>): LinkFacts => ({ links: [canvas, slack], designReadAt: null, teamMachineName: 'anchor-mac', teamRunning: false, step: null, ...over })

describe('what a link row says', () => {
  it('a link Claude was not sent yet, and one it has', () => {
    expect(linkStatusOf(facts({}), slack)).toEqual({ text: 'Not read yet', canRead: false })
    expect(linkStatusOf(facts({}), { ...slack, sentAt: AT })).toEqual({ text: 'Sent to Claude', canRead: false })
  })

  it('a design nobody read can be read now on the team machine', () => {
    expect(linkStatusOf(facts({}), canvas)).toEqual({ text: 'Not read yet', tone: 'you', canRead: true })
  })

  it('a design read before is read, even though the session was never sent the link', () => {
    expect(linkStatusOf(facts({ designReadAt: AT }), canvas)).toEqual({ text: 'Claude read it', tone: 'done', canRead: false })
  })

  it('a design being read says where', () => {
    expect(linkStatusOf(facts({ teamRunning: true, step: { name: 'design', status: 'running', error: null } }), canvas)).toEqual({ text: 'Claude is reading it on anchor-mac', tone: 'moving', canRead: false })
  })

  it('a read that failed says why and can be tried again', () => {
    expect(linkStatusOf(facts({ step: { name: 'design', status: 'error', error: 'ssh: connect to host anchor-mac timed out\nmore' } }), canvas)).toEqual({
      text: 'Reading it failed: ssh: connect to host anchor-mac timed out',
      full: 'ssh: connect to host anchor-mac timed out\nmore',
      tone: 'stopped',
      canRead: true,
    })
  })

  it('a design with no team machine to read it says so', () => {
    expect(linkStatusOf(facts({ teamMachineName: null }), canvas)).toEqual({ text: 'Not read: no team machine can open claude.ai links', tone: 'you', canRead: false })
  })
})
