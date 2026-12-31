import './server/sandbox/prepare.ts'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import path from 'node:path'
import { apiMiddleware } from './server/api.ts'
import { BUILD_ID_FILE, readBuildId, setRunningBuild } from './server/buildId.ts'
import { alsoOnLoopback } from './server/loopback.ts'
import { startOwner } from './server/owner.ts'
import { startTimers } from './server/timers.ts'

const host = process.env.PR_REVIEW_HOST ?? '127.0.0.1'
const port = Number(process.env.PR_REVIEW_PORT ?? 5199)
const allowedHosts = (process.env.PR_REVIEW_ALLOWED_HOSTS ?? '').split(',').filter(Boolean)
const buildId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'pr-review-api',
      config: () => ({ define: { 'import.meta.env.VITE_BUILD_ID': JSON.stringify(buildId) } }),
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: BUILD_ID_FILE, source: buildId })
      },
      configureServer(server) {
        setRunningBuild(buildId)
        server.middlewares.use('/api', apiMiddleware)
        startTimers()
        startOwner()
        alsoOnLoopback(host, port, server.middlewares)
      },
      configurePreviewServer(server) {
        // The page was built earlier, maybe by another process, so its id is read from what that build wrote.
        setRunningBuild(readBuildId(path.resolve(server.config.root, server.config.build.outDir)))
        server.middlewares.use('/api', apiMiddleware)
        startTimers()
        startOwner()
        alsoOnLoopback(host, port, server.middlewares)
      },
    },
  ],
  server: { port, host, allowedHosts },
  preview: { port, host, allowedHosts, strictPort: true },
  // Some tests start real programs, which take longer than the usual 5 s on a busy computer. A test that hangs still fails.
  test: { testTimeout: 20_000, include: ['src/**/*.test.ts'], setupFiles: ['src/lib/ownerForTests.ts'] },
})
