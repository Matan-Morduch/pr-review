import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { apiMiddleware, startQueueTimer } from './server/api.ts'

const host = process.env.PR_REVIEW_HOST ?? '127.0.0.1'
const port = Number(process.env.PR_REVIEW_PORT ?? 5199)
const allowedHosts = (process.env.PR_REVIEW_ALLOWED_HOSTS ?? '').split(',').filter(Boolean)

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'pr-review-api',
      configureServer(server) {
        server.middlewares.use('/api', apiMiddleware)
        if (!process.env.VITEST) startQueueTimer()
      },
      configurePreviewServer(server) {
        server.middlewares.use('/api', apiMiddleware)
        startQueueTimer()
      },
    },
  ],
  server: { port, host, allowedHosts },
  preview: { port, host, allowedHosts, strictPort: true },
  test: { include: ['src/**/*.test.ts'] },
})
