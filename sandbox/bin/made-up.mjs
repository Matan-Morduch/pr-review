// Builds answers in the formats the app asks for (src/review/prompts.ts, src/review/orderCheck.ts) from the prompt itself.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { root } from './lib.mjs'

const fenced = (value) => `\`\`\`json\n${JSON.stringify(value)}\n\`\`\``
const linesOf = (prompt, heading) => {
  const at = prompt.indexOf(heading)
  return at === -1 ? [] : prompt.slice(at).split('\n').slice(1).join('\n').split('\n\n')[0].split('\n')
}
const rangesOf = (line) => {
  const found = /^- (.+?)(?:: ([\d\s,-]+)| \(whole file\))$/.exec(line.trim())
  if (!found) return []
  return found[2] ? found[2].split(',').map((range) => range.trim().split('-').map(Number)).map(([start, end = start]) => ({ path: found[1], start, end })) : [{ path: found[1] }]
}
const nameOf = (file) => file.slice(file.lastIndexOf('/') + 1).replace(/\.\w+$/, '')

// One step per file, in the order of the prompt.
const order = (prompt) => ({ sections: linesOf(prompt, 'Cover exactly these changed lines').map((line, at) => ({ id: `s${at + 1}`, parent: null, title: nameOf(rangesOf(line)[0]?.path ?? line), what: 'A made-up description of this step.', calledBy: ['a made-up caller'], context: [], ranges: rangesOf(line) })) })

// The new lines of a file go to the step that already holds that file, else into a new step at the end.
const place = (prompt) => {
  const steps = linesOf(prompt, 'The order as it stands')
  const idOf = (file) => steps.find((step) => step.includes(`${file}:`))?.match(/^- (\S+)/)?.[1]
  const last = steps.at(-1)?.match(/^- (\S+)/)?.[1] ?? null
  return {
    sections: linesOf(prompt, 'Place exactly these lines').map((line, at) => {
      const ranges = rangesOf(line)
      const id = idOf(ranges[0]?.path)
      return id ? { id, ranges } : { id: `n${at + 1}`, after: last, parent: null, title: `${nameOf(ranges[0]?.path ?? 'new')} (new)`, what: 'New in the last push.', calledBy: ['a made-up caller'], context: [], ranges }
    }),
  }
}

const review = (prompt, entry) => ({
  summary: entry.summary ?? 'Did every request, ran the tests and pushed.',
  replies: [...prompt.matchAll(/^### Comment (\d+)/gm)].map((found) => ({ id: Number(found[1]), status: entry.status ?? 'done', text: entry.reply ?? 'Done, with a test.' })),
})

const MAKERS = { order, place, review }

export const answerTo = (entry, prompt) => {
  const make = MAKERS[entry.make]
  if (make) return `${entry.text ?? 'Done.'}\n\n${fenced(make(prompt, entry))}`
  return typeof entry.text === 'string' ? entry.text : fenced(entry.text)
}

// "push" changes the made-up PR as a real push would: new files, a new head commit, and checks that start again. "set" changes other facts of it.
export const push = (change) => {
  const file = path.join(root, 'world.json')
  if (!change || !existsSync(file)) return
  const world = JSON.parse(readFileSync(file, 'utf8'))
  const pr = world.prs.find((candidate) => candidate.number === change.number)
  if (!pr || pr.pushed?.includes(change.name)) return
  pr.pushed = [...(pr.pushed ?? []), change.name]
  Object.assign(pr, change.set ?? {})
  pr.files = [...pr.files.filter((known) => !change.files.some((next) => next.path === known.path)), ...change.files]
  pr.sha = createHash('sha1').update(`${pr.sha}${change.name}`).digest('hex')
  pr.updatedAt = new Date().toISOString()
  writeFileSync(`${file}.claude.tmp`, JSON.stringify(world, null, 1))
  renameSync(`${file}.claude.tmp`, file)
}
