import { execFile } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { alsoOnLoopback, needsLoopback } from '../../server/loopback.ts'
import { isSecureAddress, keptEntries, moveTarget, offersMove } from './secureAddress.ts'

const URL_OK = 'https://homebox.tail1234.ts.net'

describe('the secure address', () => {
  it('takes only a tailnet address', () => {
    expect(isSecureAddress(URL_OK)).toBe(true)
    for (const bad of ['http://homebox.tail1234.ts.net', 'https://evil.com', 'https://homebox.tail1234.ts.net.evil.com', `${URL_OK}/x`, null, 5]) expect(isSecureAddress(bad)).toBe(false)
  })

  it('is offered only to a page at the old address, until dismissed', () => {
    expect(offersMove(URL_OK, { protocol: 'http:', hostname: 'homebox' }, false)).toBe(true)
    expect(offersMove(URL_OK, { protocol: 'http:', hostname: 'homebox' }, true)).toBe(false)
    expect(offersMove(URL_OK, { protocol: 'https:', hostname: 'homebox.tail1234.ts.net' }, false)).toBe(false)
    expect(offersMove(URL_OK, { protocol: 'http:', hostname: 'localhost' }, false)).toBe(false)
    expect(offersMove(null, { protocol: 'http:', hostname: 'homebox' }, false)).toBe(false)
  })

  it('opens the same page there and carries what this browser kept', () => {
    expect(moveTarget(URL_OK, { search: '?pr=14737&step=2' })).toBe(`${URL_OK}/?pr=14737&step=2&carry=1`)
    const kept = [['pr-review.drafts', '{"a":1}'], ['other', 'x']]
    expect(keptEntries({ length: 2, key: (index) => kept[index]?.[0] ?? null, getItem: (name) => kept.find(([key]) => key === name)?.[1] ?? null })).toEqual({ 'pr-review.drafts': '{"a":1}' })
  })
})

describe('answering on this machine too', () => {
  it('is needed only when the app listens on another address', () => {
    expect(needsLoopback('100.70.1.2')).toBe(true)
    expect(needsLoopback('127.0.0.1')).toBe(false)
    expect(alsoOnLoopback('localhost', 1, () => undefined)).toBeNull()
  })

  it('answers with the same handler', async () => {
    const server = alsoOnLoopback('100.70.1.2', 0, (_, response) => void response.end('same'))!
    await new Promise((resolve) => server.once('listening', resolve))
    const answer = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    expect(await answer.text()).toBe('same')
    server.close()
  })
})

const setup = async ({ certs = true, serving = {} as unknown, answer = 'yes', command = 'on' } = {}) => {
  const bin = mkdtempSync(path.join(tmpdir(), 'https-'))
  const log = path.join(bin, 'log')
  writeFileSync(log, '')
  const told: string[] = []
  const app = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      if (request.method === 'PUT') told.push(body)
      response.end('{}')
    })
  })
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve))
  const port = (app.address() as AddressInfo).port
  const fill = (text: string) => text.replaceAll('PORT', String(port))
  const status = JSON.stringify({ Self: { DNSName: 'homebox.tail1234.ts.net.' }, CertDomains: certs ? ['homebox.tail1234.ts.net'] : null })
  const script = (name: string, text: string) => {
    writeFileSync(path.join(bin, name), text)
    chmodSync(path.join(bin, name), 0o755)
  }
  script('tailscale', `#!/bin/bash\ncase "$*" in "status --json") echo '${status}';; "serve status --json") echo '${fill(JSON.stringify(serving))}';; *) echo "$*" >> ${log};; esac\n`)
  script('curl', `#!/bin/bash\ncase "$*" in *" https://"*) exit 0;; *) exec /usr/bin/curl "$@";; esac\n`)
  const result = await new Promise<{ code: number; out: string }>((resolve) => {
    const child = execFile('bash', ['scripts/https.sh', command], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, PR_REVIEW_PORT: String(port) } }, (error, stdout, stderr) =>
      resolve({ code: error ? 1 : 0, out: stdout + stderr }),
    )
    child.stdin?.end(`${answer}\n`)
  })
  app.close()
  return { ...result, port, told, ran: readFileSync(log, 'utf8').trim() }
}
const ours = { Web: { 'homebox.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:PORT' } } } } }

// Each case runs the script with bash, curl, node and fake tailscale processes, which take seconds on a busy machine.
describe('scripts/https.sh', { timeout: 30_000 }, () => {
  it('does nothing without a yes', async () => {
    const { code, out, ran, told } = await setup({ answer: 'no' })
    expect(code).toBe(1)
    expect(out).toContain('Nothing was changed')
    expect(ran).toBe('')
    expect(told).toEqual([])
  })

  it('serves the app and tells it the address', async () => {
    const { code, ran, told, port } = await setup()
    expect(code).toBe(0)
    expect(ran).toBe(`serve --bg --https=443 http://127.0.0.1:${port}`)
    expect(told).toEqual([`{"url":"${URL_OK}"}`])
  })

  it('stops when certificates are off or the port serves something else', async () => {
    expect((await setup({ certs: false })).out).toContain('HTTPS certificates are off')
    const other = await setup({ serving: { Web: { 'homebox.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:9' } } } } } })
    expect(other.out).toContain('already serves something else')
    expect(other.ran).toBe('')
  })

  it('undoes only its own', async () => {
    const { code, ran, told } = await setup({ command: 'off', serving: ours })
    expect(code).toBe(0)
    expect(ran).toBe('serve --https=443 off')
    expect(told).toEqual(['{"url":null}'])
    expect((await setup({ command: 'off' })).out).toContain('nothing to undo')
  })
})
