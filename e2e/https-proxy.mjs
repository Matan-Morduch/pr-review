// What `tailscale serve` does, on this machine: HTTPS and HTTP/2 in front of a sandbox, with a throwaway certificate.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
import http2 from 'node:http2'
import { tmpdir } from 'node:os'
import path from 'node:path'

const HOP = ['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection']

export const startProxy = async (target) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'https-proxy-'))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', `${dir}/key`, '-out', `${dir}/cert`], { stdio: 'ignore' })
  const server = http2.createSecureServer({ key: readFileSync(`${dir}/key`), cert: readFileSync(`${dir}/cert`), allowHTTP1: true }, (request, response) => {
    const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !name.startsWith(':') && !HOP.includes(name)))
    headers.host = request.headers[':authority'] ?? request.headers.host
    const onward = http.request(new URL(request.url, target), { method: request.method, headers }, (answer) => {
      response.writeHead(answer.statusCode, Object.fromEntries(Object.entries(answer.headers).filter(([name]) => !HOP.includes(name))))
      answer.pipe(response)
      response.on('close', () => answer.destroy())
    })
    onward.on('error', () => (response.headersSent ? response.destroy() : response.writeHead(502).end()))
    request.pipe(onward)
  })
  rmSync(dir, { recursive: true })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { port: server.address().port, close: () => (server.closeAllConnections?.(), server.close()) }
}
