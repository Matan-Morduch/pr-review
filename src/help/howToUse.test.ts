import { describe, expect, it } from 'vitest'
import { FLOW_GROUPS, FLOWS, flowsIn, VIDEO_LINKS, videoOf } from './howToUse'

describe('How to use', () => {
  it('lists the 12 flows in the order a new teammate needs them', () => {
    expect(FLOWS.map((flow) => flow.title)).toEqual([
      'The app in one minute',
      'Connect Linear, Slack and a machine',
      'Start a feature from a ticket',
      'Follow a build',
      'Review a pull request',
      'Merge',
      'A bug from start to finish',
      'Alerts from Slack',
      'A small task or an idea',
      'Autopilot',
      'Test on demo',
      'Deploy to production',
    ])
    expect(FLOW_GROUPS.flatMap(flowsIn)).toEqual(FLOWS)
    expect(flowsIn('Start here').map((flow) => flow.id)).toEqual(['app-in-one-minute', 'connect'])
  })

  it('gives every flow its written steps', () => {
    for (const flow of FLOWS) expect(flow.steps.length, flow.title).toBeGreaterThan(3)
    expect(new Set(FLOWS.flatMap((flow) => flow.steps)).size).toBe(FLOWS.flatMap((flow) => flow.steps).length)
  })

  it('shows Watch only for a YouTube link, and none is set yet', () => {
    expect(FLOWS.map((flow) => videoOf(flow.id))).toEqual(FLOWS.map(() => null))
    const links = { ...VIDEO_LINKS, review: ' https://youtu.be/abc123XYZ ', merge: 'https://www.youtube.com/watch?v=abc123XYZ&t=4', bug: 'javascript:alert(1)', alerts: 'https://example.com/x' }
    expect(videoOf('review', links)).toBe('https://youtu.be/abc123XYZ')
    expect(videoOf('merge', links)).toBe('https://www.youtube.com/watch?v=abc123XYZ&t=4')
    expect(videoOf('bug', links)).toBeNull()
    expect(videoOf('alerts', links)).toBeNull()
  })
})
