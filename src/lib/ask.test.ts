import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { ask, NO_ANSWER } from './ask'

const listening = async () => {
  const server = createServer((_, response) => response.end('hello')).listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, close: () => new Promise((resolve) => server.close(resolve)) }
}

it('gives the answer, and says in plain words when nothing answers', async () => {
  const { url, close } = await listening()
  expect(await (await ask(url, { headers: { connection: 'close' } })).text()).toBe('hello')
  await close()
  await expect(ask(url)).rejects.toThrow(NO_ANSWER)
})

it('a request the page itself stopped stays what it is', async () => {
  await expect(ask('http://127.0.0.1:1/', { signal: AbortSignal.abort() })).rejects.toThrow(expect.objectContaining({ name: 'AbortError' }))
})
