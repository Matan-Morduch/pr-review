// A sandbox of its own for one recording: made-up data, a free port, and gone afterwards.
// A short, real path: the sandbox compares paths, and the Deploy page shows them.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
const ROOT = path.resolve(import.meta.dirname, '../..')
export const startBox = async (prepare) => {
  const dir = path.join(fs.mkdtempSync(path.join(fs.realpathSync(fs.existsSync('/tmp') ? '/tmp' : os.tmpdir()), 'demo-')), 'app'), port = process.env.VIDEO_PORT ?? '5297', base = `http://127.0.0.1:${port}`
  execFileSync('node', ['sandbox/seed.mjs', dir], { cwd: ROOT, stdio: 'ignore' })
  prepare?.(dir)
  const child = spawn('./scripts/sandbox.sh', ['--keep'], { cwd: ROOT, env: { ...process.env, SANDBOX_DIR: dir, PR_REVIEW_PORT: port }, stdio: 'ignore', detached: true })
  const stop = () => { try { process.kill(-child.pid) } catch {} fs.rmSync(path.dirname(dir), { recursive: true, force: true, maxRetries: 3 }) }
  for (let i = 0; i < 120; i++) { try { if ((await (await fetch(`${base}/api/sandbox`)).json()).sandbox) { await fetch(`${base}/api/hub?fresh=1`); return { stop, base, dir } } } catch {} await new Promise((done) => setTimeout(done, 500)) }
  stop(); throw new Error('The sandbox did not start')
}
/** The pull request 14737 without its earlier rounds of comments. */
export const freshReview = (dir) => { const file = path.join(dir, 'data/anchor-g__mono__14737.review.json'); const saved = JSON.parse(fs.readFileSync(file)); saved.cycles = []; saved.nextCommentId = 1; fs.writeFileSync(file, JSON.stringify(saved)) }
