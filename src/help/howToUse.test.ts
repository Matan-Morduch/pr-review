import { describe, expect, it } from 'vitest'
import { FLOW_GROUPS, FLOWS, flowsIn } from './howToUse'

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
})
