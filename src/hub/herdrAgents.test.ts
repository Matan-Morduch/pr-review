import { describe, expect, it } from 'vitest'
import { herdrAgentRows } from './herdrAgents'

const homebox = { id: 'homebox', name: 'homebox' }
const raw = (name: string, status: string, title = '') => ({ name, agent_status: status, terminal_title_stripped: title, agent: 'claude' })
const owner = {
  id: 'w-f6f25eb8cd1b',
  title: 'mgmt-api tests',
  ticket: 'ANCR-9363',
  sessions: [
    { name: 'ancr-9363-s1', machine: 'homebox', at: '2026-12-13T11:00:00Z', error: 'did not start' },
    { name: 'ancr-9363-s1', machine: 'homebox', at: '2026-12-13T12:00:22Z' },
  ],
}

describe('Claude sessions in herdr on the agents page', () => {
  it('a working session opened by a work item opens that work item and counts from when it opened', () => {
    const [row] = herdrAgentRows(homebox, [raw('ancr-9363-s1', 'working', 'ANCR-9363 S1 testing rules')], [owner])
    expect(row).toMatchObject({
      id: 'herdr:homebox:ancr-9363-s1',
      machine: 'homebox',
      kind: 'herdr',
      state: 'running',
      subject: 'ANCR-9363 S1 testing rules',
      title: 'Claude in the terminal ancr-9363-s1',
      ticket: 'ANCR-9363',
      href: '?work=w-f6f25eb8cd1b',
      startedAt: '2026-12-13T12:00:22Z',
      needsYou: false,
      activity: 'Working in a terminal on homebox',
    })
  })

  it('a blocked session waits for you and says where to answer', () => {
    const [row] = herdrAgentRows(homebox, [raw('ancr-9363-s1', 'blocked')], [owner])
    expect(row).toMatchObject({ state: 'running', needsYou: true, subject: 'mgmt-api tests', activity: 'Waits for your answer in a terminal on homebox' })
  })

  it('a blocked session says what it asks when its log has the question', () => {
    const [row] = herdrAgentRows(homebox, [{ ...raw('ancr-9363-s1', 'blocked', 'S1 testing rules'), ask: { questions: [{ question: 'Keep the audit table?', options: [] }] } }], [owner])
    expect(row.subject).toBe('Keep the audit table?')
  })

  it('a session nothing in the app opened still shows, named by its ticket', () => {
    const [row] = herdrAgentRows(homebox, [raw('ancr-9375-test', 'working')], [])
    expect(row).toMatchObject({ subject: 'ancr-9375-test', ticket: 'ANCR-9375', href: '?project=ANCR-9375', startedAt: null })
  })

  it('a session with no ticket in its name opens the agents page', () => {
    expect(herdrAgentRows(homebox, [raw('mono', 'working')], [])[0]).toMatchObject({ ticket: '', href: '?agents=1' })
  })

  it('idle and unknown sessions are not working, so they are left out', () => {
    expect(herdrAgentRows(homebox, [raw('a', 'idle'), raw('b', 'done'), raw('c', 'unknown')], [])).toEqual([])
  })

  it('the same session name on another machine is not that work item', () => {
    const [row] = herdrAgentRows({ id: 'dev-vm', name: 'dev-vm' }, [raw('ancr-9363-s1', 'working')], [owner])
    expect(row).toMatchObject({ href: '?project=ANCR-9363', startedAt: null })
  })
})
