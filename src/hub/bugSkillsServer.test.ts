import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sandboxEnv } from '../../server/sandbox/prepare.ts'
import { BUG_SKILLS } from './bugSkills'

// The real server modules and the real scripts, through the sandbox ssh: each machine has a made-up home.
const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'bug-skills-')))
const data = path.join(root, 'data')
let count = 0
let host = ''
const skills = () => path.join(root, 'home', host, '.claude', 'skills')
const skillFile = (name: string, file = 'SKILL.md') => path.join(skills(), name, file)

let machines: typeof import('../../server/machines.ts')

beforeAll(async () => {
  mkdirSync(data, { recursive: true })
  vi.stubEnv('PR_REVIEW_DATA_DIR', data)
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  machines = await import('../../server/machines.ts')
})

// A machine of its own per test, so nothing one test left counts in the next.
beforeEach(() => {
  count += 1
  host = `box-${count}`
  mkdirSync(path.join(root, 'home', host), { recursive: true })
  writeFileSync(path.join(data, 'machines.json'), JSON.stringify({ machines: [{ id: host, name: host, host }], projects: {}, prs: {} }))
})

const missingNow = async () => (await machines.machineLoads('acme/app', true)).loads.find((load) => load.id === host)?.missingSkills

describe('the Spec Kit bug skills of a machine', { timeout: 30_000 }, () => {
  it('says which are missing and changes nothing by looking', async () => {
    expect(await missingNow()).toEqual(BUG_SKILLS)
    expect(existsSync(path.join(root, 'home', host, '.claude'))).toBe(false)
  })

  it('puts all three there with their licence, and a second time changes nothing', async () => {
    expect(await machines.addBugSkills({ machine: host })).toEqual({ added: BUG_SKILLS })
    for (const name of BUG_SKILLS) {
      expect(readFileSync(skillFile(name), 'utf8')).toBe(readFileSync(path.resolve('skills/spec-kit', name, 'SKILL.md'), 'utf8'))
      expect(readFileSync(skillFile(name, 'LICENSE'), 'utf8')).toMatch(/^MIT License/)
    }
    expect(readdirSync(skills()).sort()).toEqual([...BUG_SKILLS].sort())
    expect(await missingNow()).toEqual([])
    expect(await machines.addBugSkills({ machine: host })).toEqual({ added: [] })
  })

  it('never touches a skill that is there already', async () => {
    mkdirSync(path.dirname(skillFile(BUG_SKILLS[0])), { recursive: true })
    writeFileSync(skillFile(BUG_SKILLS[0]), 'my own version')
    expect(await machines.addBugSkills({ machine: host })).toEqual({ added: BUG_SKILLS.slice(1) })
    expect(readFileSync(skillFile(BUG_SKILLS[0]), 'utf8')).toBe('my own version')
    expect(existsSync(skillFile(BUG_SKILLS[0], 'LICENSE'))).toBe(false)
  })

  it('leaves a folder without a skill in it alone too, and says so', async () => {
    mkdirSync(path.dirname(skillFile(BUG_SKILLS[1])), { recursive: true })
    writeFileSync(skillFile(BUG_SKILLS[1], 'notes.txt'), 'mine')
    await expect(machines.addBugSkills({ machine: host })).rejects.toThrow(`~/.claude/skills/${BUG_SKILLS[1]} on ${host} is there without a SKILL.md, and the app never changes a folder it finds`)
    expect(readdirSync(path.dirname(skillFile(BUG_SKILLS[1])))).toEqual(['notes.txt'])
    expect(await missingNow()).toEqual([BUG_SKILLS[1]])
  })

  it('says why when the machine does not let it write, and leaves nothing half made', async () => {
    mkdirSync(skills(), { recursive: true })
    chmodSync(skills(), 0o555)
    await expect(machines.addBugSkills({ machine: host })).rejects.toThrow(`The bug skills could not be added on ${host}: the app may not write in ~/.claude/skills there`)
    chmodSync(skills(), 0o755)
    expect(readdirSync(skills())).toEqual([])
  })

  it('knows at once what it added, also when a look began before', async () => {
    const look = missingNow()
    await machines.addBugSkills({ machine: host })
    expect(await look).toEqual([])
    expect((await machines.machineLoads('acme/app', false)).loads.find((load) => load.id === host)?.missingSkills).toEqual([])
  })

  it('refuses a machine it does not know', async () => {
    await expect(machines.addBugSkills({ machine: '-rf' })).rejects.toThrow('Unknown machine')
  })
})
