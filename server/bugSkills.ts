import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { BUG_SKILLS } from '../src/hub/bugSkills.ts'
import { HttpError } from './store.ts'
import { hostLabel, runRemoteNode } from './vm.ts'

const FOLDER = path.resolve('skills', 'spec-kit')
const TIMEOUT_MS = 60_000

// Adds what is missing and never changes a folder it finds. A skill is written beside its place and then renamed, so it is there whole or not at all.
const ADD_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const root = path.join(os.homedir(), '.claude', 'skills')
const isThere = (target) => { try { fs.lstatSync(target); return true } catch { return false } }
const added = []
let problem = null
for (const { name, files } of INPUT.skills) {
  const target = path.join(root, name)
  if (isThere(target)) continue
  let draft = null
  try {
    fs.mkdirSync(root, { recursive: true })
    draft = fs.mkdtempSync(path.join(root, '.' + name + '-'))
    for (const file of Object.keys(files)) fs.writeFileSync(path.join(draft, file), files[file])
    fs.chmodSync(draft, 0o755)
    fs.renameSync(draft, target)
    added.push(name)
  } catch (error) {
    if (draft) fs.rmSync(draft, { recursive: true, force: true })
    if (!isThere(target)) problem = ['EACCES', 'EPERM', 'EROFS'].includes(error.code) ? 'the app may not write in ~/.claude/skills there' : String(error.message)
  }
}
const missing = INPUT.skills.map(({ name }) => name).filter((name) => !fs.existsSync(path.join(root, name, 'SKILL.md')))
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ added, missing, problem }))
`

const bugSkillFiles = async () => {
  const licence = await readFile(path.join(FOLDER, 'LICENSE'), 'utf8')
  return Promise.all(BUG_SKILLS.map(async (name) => ({ name, files: { 'SKILL.md': await readFile(path.join(FOLDER, name, 'SKILL.md'), 'utf8'), LICENSE: licence } })))
}

export interface SkillsAdded {
  added: string[]
  missing: string[]
}

/** What was added, and what is still missing because a folder of that name is there without a skill in it. */
export const addSkillsOn = async (host: string): Promise<SkillsAdded> => {
  const failed = (why: string) => new HttpError(502, `The bug skills could not be added on ${hostLabel(host)}: ${why}`)
  const { problem, ...answer } = await runRemoteNode<SkillsAdded & { problem: string | null }>(ADD_SCRIPT, { skills: await bugSkillFiles() }, host, TIMEOUT_MS).catch((error: unknown) => {
    throw failed(error instanceof Error ? error.message : String(error))
  })
  if (problem) throw failed(problem)
  return answer
}
