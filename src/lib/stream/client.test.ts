import { describe, expect, it } from 'vitest'
import type { StreamMessage, Versions } from '../topics'
import { type ChannelMessage, createStreamClient } from './client'

const settled = async () => {
  for (let step = 0; step < 8; step += 1) await Promise.resolve()
}

// One browser with several tabs: a lock, a channel and a server that can be taken away.
const world = ({ secure = true } = {}) => {
  let clock = 1000
  const server = { up: true, base: 500_000, versions: {} as Versions, now: () => 500_000 + clock }
  const sources = new Set<{ message: (message: StreamMessage) => void; failed: () => void }>()
  let opened = 0
  const line: { signal: AbortSignal; start: () => void }[] = []
  let held = false
  const next = () => {
    if (held) return
    const first = line.shift()
    if (!first) return
    held = true
    first.start()
  }
  const lock = (signal: AbortSignal, work: () => Promise<void>) =>
    new Promise<void>((resolve, reject) => {
      const entry = { signal, start: () => void work().then(() => ((held = false), resolve(), next())) }
      line.push(entry)
      signal.addEventListener('abort', () => {
        if (line.includes(entry)) line.splice(line.indexOf(entry), 1), reject(new Error('aborted'))
      })
      void Promise.resolve().then(next)
    })
  const channels: { owner: object; listener: (message: ChannelMessage) => void }[] = []
  const tabs: { tick: () => void }[] = []

  const tab = ({ visible = true, room = (): boolean => true } = {}) => {
    const self = { visible }
    const client = createStreamClient({
      now: () => clock,
      visible: () => self.visible,
      open: (on) => {
        opened += 1
        sources.add(on)
        void Promise.resolve().then(() => {
          if (!sources.has(on)) return
          if (server.up) on.message({ type: 'hello', now: server.now(), base: server.base, versions: { ...server.versions } })
          else on.failed()
        })
        return () => void sources.delete(on)
      },
      lock: secure ? lock : null,
      channel: secure ? { post: (message) => channels.filter((entry) => entry.owner !== self).forEach((entry) => void Promise.resolve().then(() => entry.listener(message))), listen: (listener) => void channels.push({ owner: self, listener }) } : null,
      room,
    })
    tabs.push(client)
    return {
      client,
      show: async (next: boolean) => {
        self.visible = next
        client.visibilityChanged()
        await settled()
      },
      watch: (topics: string[], downMs?: number) => {
        const calls = { count: 0 }
        const stop = client.watch(topics, () => void (calls.count += 1), { downMs })
        return Object.assign(calls, { stop })
      },
    }
  }

  return {
    tab,
    server,
    open: () => sources.size,
    opened: () => opened,
    change: async (topic: string) => {
      server.versions[topic] = server.now()
      if (server.up) for (const source of [...sources]) source.message({ type: 'changed', versions: { [topic]: server.versions[topic]! } })
      await settled()
    },
    down: async () => {
      server.up = false
      for (const source of [...sources]) source.failed()
      await settled()
    },
    wait: async (ms: number, beats = true) => {
      for (let left = ms; left > 0; left -= 1000) {
        clock += 1000
        if (beats && server.up && (clock / 1000) % 20 === 0) for (const source of [...sources]) source.message({ type: 'beat' })
        tabs.forEach((client) => client.tick())
        await settled()
      }
    },
  }
}

describe('one stream for every tab', () => {
  it('opens one connection for three tabs, and a change reaches them all', async () => {
    const browser = world()
    const jobs = [browser.tab(), browser.tab(), browser.tab()].map((tab) => tab.watch(['jobs']))
    await settled()
    expect(browser.open()).toBe(1)
    await browser.wait(5000)
    await browser.change('jobs')
    expect(jobs.map((job) => job.count)).toEqual([2, 2, 2])
    await browser.change('waits')
    expect(jobs.map((job) => job.count)).toEqual([2, 2, 2])
  })

  it('a hidden tab gives the connection to a visible one, and holds none', async () => {
    const browser = world()
    const [first, second] = [browser.tab(), browser.tab()]
    first.watch(['jobs'])
    const jobs = second.watch(['jobs'])
    await settled()
    expect([first.client.state().leading, second.client.state().leading]).toEqual([true, false])
    await first.show(false)
    expect([first.client.state().leading, second.client.state().leading]).toEqual([false, true])
    expect(browser.open()).toBe(1)
    await second.show(false)
    expect(browser.open()).toBe(0)
    await browser.change('jobs')
    expect(jobs.count).toBe(1)
  })

  it('a tab that went away while it stood in line passes the lock on', async () => {
    const browser = world()
    const [first, second, third] = [browser.tab(), browser.tab(), browser.tab()]
    for (const tab of [first, second, third]) tab.watch(['jobs'])
    await settled()
    await second.show(false)
    await first.show(false)
    expect(third.client.state().leading).toBe(true)
    expect(browser.open()).toBe(1)
  })

  it('a tab that comes back fetches once, only when something moved meanwhile', async () => {
    const browser = world()
    const tab = browser.tab()
    const jobs = tab.watch(['jobs'])
    const waits = tab.watch(['waits'])
    await settled()
    await tab.show(false)
    await browser.wait(60_000)
    await browser.change('jobs')
    await browser.wait(60_000)
    await browser.change('jobs')
    expect(jobs.count).toBe(1)
    await tab.show(true)
    expect([jobs.count, waits.count]).toEqual([2, 1])
  })

  it('a tab that joins later learns the versions from the one that leads', async () => {
    const browser = world()
    browser.tab().watch(['jobs'])
    await browser.wait(10_000)
    const late = browser.tab()
    late.watch(['jobs'])
    await settled()
    expect(late.client.state()).toEqual({ live: true, leading: false, connected: false })
    expect(browser.opened()).toBe(1)
  })
})

describe('without a secure context', () => {
  it('each visible tab has its own connection, a hidden one none', async () => {
    const browser = world({ secure: false })
    const [first, second] = [browser.tab(), browser.tab({ visible: false })]
    first.watch(['jobs'])
    second.watch(['jobs'])
    await settled()
    expect(browser.open()).toBe(1)
    await second.show(true)
    expect(browser.open()).toBe(2)
    await first.show(false)
    expect(browser.open()).toBe(1)
  })

  it('steps back to polling when the page holds too many run streams', async () => {
    const browser = world({ secure: false })
    let room = false
    const jobs = browser.tab({ room: () => room }).watch(['jobs'], 10_000)
    await browser.wait(10_000)
    expect([browser.open(), jobs.count]).toEqual([0, 2])
    room = true
    await browser.wait(1000)
    expect(browser.open()).toBe(1)
    room = false
    await browser.wait(1000)
    expect(browser.open()).toBe(0)
  })
})

describe('when the stream is down', () => {
  it('every tab polls slowly, then fetches once when it is back and something moved', async () => {
    const browser = world()
    const tabs = [browser.tab(), browser.tab()]
    const [first, second] = tabs.map((tab) => tab.watch(['jobs'], 20_000))
    const quiet = tabs[0]!.watch(['waits'], 1_000_000)
    await settled()
    await browser.down()
    expect(tabs.map((tab) => tab.client.state().live)).toEqual([false, false])
    await browser.wait(45_000)
    expect([first!.count, second!.count]).toEqual([3, 3])
    await browser.change('jobs')
    browser.server.up = true
    await browser.wait(31_000)
    expect(tabs.map((tab) => tab.client.state().live)).toEqual([true, true])
    expect(quiet.count).toBe(1)
    const after = first!.count
    await browser.wait(60_000)
    expect(first!.count).toBe(after)
  })

  it('waits longer between tries', async () => {
    const browser = world()
    browser.server.up = false
    browser.tab().watch(['jobs'])
    await browser.wait(60_000)
    expect(browser.opened()).toBeLessThan(8)
  })

  it('fetches everything once after the server started again', async () => {
    const browser = world()
    const jobs = browser.tab().watch(['jobs'])
    await browser.wait(5000)
    await browser.down()
    browser.server.base = browser.server.now()
    browser.server.versions = {}
    browser.server.up = true
    await browser.wait(3000)
    expect(jobs.count).toBe(2)
  })

  it('notices a connection that died without a word', async () => {
    const browser = world()
    const tab = browser.tab()
    tab.watch(['jobs'])
    await settled()
    await browser.wait(44_000, false)
    expect(browser.opened()).toBe(1)
    await browser.wait(5000, false)
    expect(browser.opened()).toBe(2)
  })
})

describe('what a watcher fetches', () => {
  it('a change between the first fetch and the first word of the server is not lost', async () => {
    const browser = world()
    const tab = browser.tab()
    const jobs = tab.watch(['jobs'])
    const waits = tab.watch(['waits'])
    browser.server.versions = { jobs: browser.server.now() + 50, waits: browser.server.now() - 5000 }
    await settled()
    expect([jobs.count, waits.count]).toEqual([2, 1])
  })

  it('a change during a fetch is fetched after it, once', async () => {
    const browser = world()
    const tab = browser.tab()
    let count = 0
    let finish = () => {}
    tab.client.watch(['jobs'], () => {
      count += 1
      return new Promise<void>((resolve) => (finish = resolve))
    })
    await browser.wait(2000)
    await browser.change('jobs')
    await browser.wait(1000)
    await browser.change('jobs')
    expect(count).toBe(1)
    finish()
    await settled()
    expect(count).toBe(2)
    finish()
    await settled()
    expect(count).toBe(2)
  })

  it('fetches every five minutes anyway, and not at all once nobody watches', async () => {
    const browser = world()
    const jobs = browser.tab().watch(['jobs'], 1000)
    await browser.wait(299_000)
    expect(jobs.count).toBe(1)
    await browser.wait(2000)
    expect(jobs.count).toBe(2)
    jobs.stop()
    await browser.wait(400_000)
    expect(jobs.count).toBe(2)
    expect(browser.open()).toBe(0)
  })
})
