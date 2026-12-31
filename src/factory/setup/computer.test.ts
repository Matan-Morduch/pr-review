import { describe, expect, it } from 'vitest'
import { bugSkillsText, type ComputerFacts, computerRows, firstName, headline, placeOfApp, shortFolder, sleepCaseOf, typedAt, waitingFor } from './computer'

const mac = placeOfApp({ host: 'local', name: 'This Mac', appOn: 'danas-mac' })
const vm = placeOfApp({ host: 'local', name: 'dev-vm', appOn: 'dev-vm-1' })
const apart = placeOfApp({ host: 'dev-vm', name: 'dev-vm', appOn: 'homebox' })
const ready: ComputerFacts = { gh: { installed: true, signedIn: true, login: 'dana-dev', name: 'Dana Dev', canRead: true }, claude: { installed: true, signedIn: true }, repo: 'anchor-g/mono', repoFolder: '/Users/dana/Projects/mono', chosenFolder: null, home: '/Users/dana', missingSkills: [] }
const fixOf = (id: string, facts: ComputerFacts, place = mac) => computerRows(facts, place).find((row) => row.id === id)?.fix

describe('where the app runs', () => {
  it('knows this Mac, a VM, and a default machine elsewhere', () => expect([mac.kind, vm.kind, apart.kind]).toEqual(['mac', 'vm', 'apart']))
  it('gives a command to type at your Mac, and through ssh for a VM', () => {
    expect(typedAt(mac, 'claude')).toBe('claude')
    expect(typedAt(vm, 'claude')).toBe(`ssh -t dev-vm "bash -lc 'claude'"`)
  })
  it('marks the line about sleep that fits this copy', () => {
    expect([sleepCaseOf(mac, 0), sleepCaseOf(mac, 1), sleepCaseOf(vm, 0), sleepCaseOf(apart, 2)]).toEqual(['mac-mac', 'mac-vm', 'vm', 'vm'])
  })
})

describe('what this computer has', () => {
  it('all is ready', () => {
    const rows = computerRows(ready, mac)
    expect(rows.map((row) => row.fix)).toEqual([null, null, null, null])
    expect(rows[0].text).toBe('Signed in as dana-dev. Can read anchor-g/mono.')
    expect(rows[2].text).toMatch(/^~\/Projects\/mono · /)
    expect(waitingFor(rows)).toBeNull()
    expect([headline(rows, mac), headline(rows, vm)]).toEqual(['The app checked this Mac. Everything it needs is here.', 'The app checked dev-vm. Everything it needs is there.'])
  })
  it('one thing is missing: it says which, and the exact command', () => {
    const rows = computerRows({ ...ready, claude: { installed: true, signedIn: false } }, vm)
    expect(rows[1].fix).toEqual({ text: 'Claude Code is not signed in on dev-vm. Run this in a terminal, sign in, then check again.', command: `ssh -t dev-vm "bash -lc 'claude'"` })
    expect(headline(rows, vm)).toBe('The app checked dev-vm. One thing needs you.')
    expect(waitingFor(rows)).toBe('Continue opens once Claude Code is signed in')
  })
  it('each problem has its own command', () => {
    const gh = (change: Partial<ComputerFacts['gh']>) => fixOf('github', { ...ready, gh: { ...ready.gh, ...change } })
    expect(gh({ installed: false })?.command).toBe('brew install gh')
    expect(gh({ signedIn: false })).toEqual({ text: 'GitHub is not signed in on this Mac.', command: null, signIn: 'github' })
    expect([gh({ login: null })?.signIn, gh({ canRead: false })?.signIn, gh({ installed: false })?.signIn]).toEqual(['github', 'github', undefined])
    expect(gh({ login: null })?.text).toMatch(/did not accept/)
    expect(gh({ canRead: false })?.text).toMatch(/^dana-dev cannot read anchor-g\/mono/)
    expect(fixOf('claude', { ...ready, claude: { installed: false, signedIn: false } })?.command).toMatch(/claude\.ai\/install\.sh/)
    expect(fixOf('repo', { ...ready, repoFolder: null })?.command).toBe('gh repo clone anchor-g/mono ~/mono')
  })
  it('says when the folder you chose is not the repo, also when the app found the repo elsewhere', () => {
    const wrong = computerRows({ ...ready, chosenFolder: '~/notes' }, mac)
    expect(wrong[2].fix).toEqual({ text: '~/notes is not a clone of anchor-g/mono. Press Change and type the right folder, or leave it empty to let the app look for it.', command: null })
    expect(wrong[2].text).toBe('The code Claude reads and works on.')
    expect(waitingFor(wrong)).toBe('Continue opens once the repo folder is found')
    expect(fixOf('repo', { ...ready, chosenFolder: '~/Projects/mono' })).toBeNull()
    expect(fixOf('repo', { ...ready, chosenFolder: '/Users/dana/Projects/mono' })).toBeNull()
  })
  it('counts more than one missing thing', () => {
    const rows = computerRows({ ...ready, repoFolder: null, claude: { installed: true, signedIn: false } }, mac)
    expect([headline(rows, mac), waitingFor(rows)]).toEqual(['The app checked this Mac. 2 things need you.', 'Continue opens once these 2 things are ready'])
  })
})

it('says where the bug skills go, and promises nothing more once adding them failed', () => {
  expect(bugSkillsText('missing', vm)).toMatch(/adds them to ~\/\.claude\/skills on dev-vm\. It changes nothing that is there\.$/)
  expect(bugSkillsText('failed', mac)).not.toContain('When you go on')
  expect(bugSkillsText('there', mac)).toMatch(/every bug it fixes\.$/)
})
it('a folder outside the home folder is shown whole', () => {
  expect([shortFolder('/home/dana/mono', '/home/dana'), shortFolder('/srv/mono', '/home/dana'), shortFolder('/home/danas/mono', '/home/dana')]).toEqual(['~/mono', '/srv/mono', '/home/danas/mono'])
})
it('greets by first name, or without one', () => expect([firstName('Dana Dev'), firstName('  '), firstName(null)]).toEqual(['Dana', null, null]))
