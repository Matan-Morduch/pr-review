// Makes a sandbox from a COPY of real review data: node sandbox/from-data.mjs <copied data folder> <sandbox folder> [--real-reads]
// With --real-reads the app is to be started with PR_REVIEW_SANDBOX_REAL_READS=1 and reads the real GitHub and Linear (server/sandbox/realReads.ts).
// Without it they stay fakes: their answers are guessed from what the data says (titles, states, parents); diffs are filler.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const real = process.argv.includes('--real-reads')
const [from, to] = process.argv.slice(2).filter((value) => !value.startsWith('--')).map((value) => path.resolve(value))
if (!from || !to) throw new Error('Give the copied data folder and the sandbox folder')
if (from.includes(`${path.sep}pr-review${path.sep}data`)) throw new Error('That is the live data. Work on a copy.')
if (existsSync(to) && !existsSync(path.join(to, '.sandbox'))) throw new Error(`${to} exists and is not a sandbox folder`)
// The answers read before (reads/) stay: asking GitHub again for everything would use up the limit the live app shares.
for (const name of existsSync(to) ? readdirSync(to) : []) if (name !== 'reads') rmSync(path.join(to, name), { recursive: true, force: true })
mkdirSync(to, { recursive: true, mode: 0o700 })
cpSync(from, path.join(to, 'data'), { recursive: true })
writeFileSync(path.join(to, '.sandbox'), 'a copy of real data, safe to delete\n')

const dataFile = (name) => path.join(to, 'data', name)
const read = (name, fallback) => (existsSync(dataFile(name)) ? JSON.parse(readFileSync(dataFile(name), 'utf8')) : fallback)
const config = read('config.json', {})
writeFileSync(dataFile('config.json'), JSON.stringify({ ...config, linearApiKey: 'lin_api_sandbox', devtestMailbox: config.devtestMailbox ? { user: 'agent@example.com', appPassword: 'sandbox' } : undefined }))
// A run that was going on when the copy was made is not going on here.
for (const name of existsSync(dataFile('runs')) ? readdirSync(dataFile('runs')) : []) {
  const kept = read(`runs/${name}`, null)
  if (kept?.run?.status === 'running') writeFileSync(dataFile(`runs/${name}`), JSON.stringify({ ...kept, run: { ...kept.run, status: 'done', finishedAt: kept.run.startedAt, result: '' } }))
}

const names = readdirSync(path.join(to, 'data'))
const work = existsSync(dataFile('work')) ? readdirSync(dataFile('work')).filter((name) => name.endsWith('.json')).map((name) => read(`work/${name}`, {})) : []
const automation = read('automation.json', { projects: {}, rollouts: [] })
const queue = read('merge-queue.json', { entries: [] }).entries
const jobs = read('jobs.json', { jobs: [] }).jobs
const projects = read('projects.json', { projects: [] }).projects.map((project) => project.ticket)
const titles = new Map()
const prs = new Map()
const note = (repo, number, over) => {
  const key = `${repo}#${number}`
  prs.set(key, { repo, number, title: `Pull request ${number}`, state: 'OPEN', base: 'master', head: `pr-${number}`, sha: createHash('sha1').update(key).digest('hex'), checks: 'SUCCESS', files: [], ...prs.get(key), ...over })
}
for (const name of names) {
  const match = /^(.+?)__(.+)__(\d+)\.review\.json$/.exec(name)
  if (!match) continue
  const review = read(name, {})
  const cycle = review.cycles?.at(-1)
  const paths = [...new Set((cycle?.sections ?? []).flatMap((section) => Object.keys(section.keys ?? {})).concat(Object.keys(cycle?.lineKeys ?? {})))].slice(0, 40)
  const files = (paths.length > 0 ? paths : ['README.md']).map((file) => {
    const lines = Array.from({ length: 6 }, (_, at) => `filler line ${at + 1} of ${path.basename(file)}`)
    return { path: file, status: 'added', patch: `@@ -0,0 +1,6 @@\n${lines.map((line) => `+${line}`).join('\n')}`, content: `${lines.join('\n')}\n` }
  })
  note(`${match[1]}/${match[2]}`, Number(match[3]), { files, sha: review.approval?.sha ?? cycle?.headSha ?? undefined, state: 'MERGED', mergedAt: cycle?.startedAt ?? null })
}
for (const entry of queue) note(`${entry.owner}/${entry.repo}`, entry.number, { title: entry.title, state: entry.state === 'merged' ? 'MERGED' : 'OPEN', mergedAt: entry.mergedAt ?? null })
for (const rollout of automation.rollouts) note(rollout.repo, rollout.number, { title: rollout.title, state: 'MERGED', mergedAt: rollout.mergedAt, mergeSha: rollout.mergeSha })
for (const item of work) if (item.ticket) titles.set(item.ticket, item.title)
for (const job of jobs) if (job.input?.bug && job.input?.title) titles.set(job.input.bug, job.input.title)
const tickets = new Map()
const ticket = (id, over) => tickets.set(id, { id, title: titles.get(id) ?? id, state: 'In Progress', assignee: 'You', ...tickets.get(id), ...over })
for (const id of projects) ticket(id, {})
for (const item of work) if (item.ticket) ticket(item.ticket, { state: item.archived ? 'Done' : 'In Progress' })
for (const job of jobs) if (job.input?.bug && job.input.bug !== job.ticket) ticket(job.input.bug, { parent: job.ticket, labels: ['Bug'], state: 'In Review' })
for (const rollout of automation.rollouts) for (const id of rollout.bugTickets) if (id !== rollout.ticket) ticket(id, { parent: rollout.ticket, state: 'Ready for QA' })
for (const pr of prs.values()) {
  pr.sha ??= createHash('sha1').update(`${pr.repo}#${pr.number}`).digest('hex')
  const owner = /[A-Z]+-\d+/.exec(pr.title)?.[0]
  const held = owner ? tickets.get(owner) : undefined
  if (held) (held.prs ??= []).push(`${pr.repo}#${pr.number}`)
}
if (real) writeFileSync(path.join(to, 'world.json'), JSON.stringify({ viewer: 'you', viewerName: 'You', people: [], tickets: [], prs: [] }))
else writeFileSync(path.join(to, 'world.json'), JSON.stringify({ viewer: 'you', viewerName: 'You', people: ['Teammate'], tickets: [...tickets.values()], prs: [...prs.values()] }))
writeFileSync(path.join(to, 'herdr.json'), '{}')
writeFileSync(path.join(to, 'answers.json'), '[]')
// The machines are fakes, also with --real-reads. A small clone in each home keeps them from reporting one as missing.
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore', env: { PATH: '/usr/bin:/bin', HOME: to, GIT_AUTHOR_NAME: 'Sandbox', GIT_AUTHOR_EMAIL: 'sandbox@example.com', GIT_COMMITTER_NAME: 'Sandbox', GIT_COMMITTER_EMAIL: 'sandbox@example.com' } })
const origin = path.join(to, 'origin', 'anchor-g', 'mono')
mkdirSync(origin, { recursive: true })
git(origin, 'init', '-q', '-b', 'master')
writeFileSync(path.join(origin, 'README.md'), 'A made-up clone for the sandbox.\n')
git(origin, 'add', '-A')
git(origin, 'commit', '-qm', 'First commit')
for (const host of ['dev-vm', 'anchor-mac', 'homebox']) {
  const home = path.join(to, 'home', host)
  mkdirSync(home, { recursive: true })
  git(home, 'clone', '-q', origin, path.join(home, 'mono'))
}
console.log(`Sandbox from data: ${prs.size} PRs, ${tickets.size} tickets, ${work.length} work items in ${to}`)
