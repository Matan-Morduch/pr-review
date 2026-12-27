// What was typed after ./install.
export const COMMANDS = ['install', 'status', 'update', 'move', 'remove']
export const SSH_NAME = /^([A-Za-z0-9_][A-Za-z0-9._-]*@)?[A-Za-z0-9][A-Za-z0-9._-]*$/
export const COPY_NAME = /^[a-z0-9][a-z0-9-]{0,19}$/
export const FIRST_PORT = 5199

/** Something to tell the person in plain words. Nothing is wrong with the program. */
export class Problem extends Error {}

export const HELP = `Software Factory

  ./install            install your own copy, on this Mac or on your dev VM
  ./install status     where it runs, which version, and whether it works
  ./install update     get the newest version
  ./install move       move it from this Mac to a VM or back, with your data
  ./install remove     take it away again; your data stays

Without questions:
  --on mac             run it on this Mac (on Linux: --on here)
  --on <ssh name>      run it on the machine you reach with: ssh <ssh name>
  --port <number>      the port of the page, 5199 when you do not say
  --yes                say yes to every question
  --no-app             do not add the app to Applications
  --no-open            do not open the browser at the end
  --name <name>        a second copy beside the first one, with its own data
  --force              go on although a run of Claude would be lost
  --data               with remove: delete your data too`

const VALUES = { '--on': 'on', '--port': 'port', '--name': 'name' }
const SWITCHES = { '--yes': 'yes', '-y': 'yes', '--no-app': 'noApp', '--no-open': 'noOpen', '--force': 'force', '--data': 'data', '--help': 'help', '-h': 'help', '--pulled': 'pulled' }

const checked = {
  on: (value) => {
    if (!SSH_NAME.test(value)) throw new Problem(`${value} is not an ssh name. Write it as in: ssh dev-vm, or ssh me@dev-vm`)
    return value
  },
  port: (value) => {
    const port = Number(value)
    if (!/^\d+$/.test(value) || port < 1024 || port > 65535) throw new Problem('The port must be a number from 1024 to 65535')
    return port
  },
  name: (value) => {
    if (!COPY_NAME.test(value)) throw new Problem('The name may hold small letters, digits and -, at most 20')
    return value
  },
}

export const readOptions = (words) => {
  const options = { command: null, on: null, port: null, name: null, yes: false, noApp: false, noOpen: false, force: false, data: false, help: false, pulled: false }
  const left = words.flatMap((word) => (/^--[a-z]+=/.test(word) ? [word.slice(0, word.indexOf('=')), word.slice(word.indexOf('=') + 1)] : [word]))
  while (left.length > 0) {
    const word = left.shift()
    if (VALUES[word]) {
      const value = left.shift()
      if (value === undefined || value === '' || value.startsWith('--')) throw new Problem(`${word} needs a value`)
      options[VALUES[word]] = checked[VALUES[word]](value)
    } else if (SWITCHES[word]) options[SWITCHES[word]] = true
    else if (COMMANDS.includes(word) && options.command === null) options.command = word
    else throw new Problem(`I do not know "${word}". See ./install --help`)
  }
  if (options.data && options.command !== 'remove') throw new Problem('--data only goes with ./install remove')
  return { ...options, command: options.command ?? 'install' }
}

/** Where a copy runs: null is this computer, else the ssh name. */
export const hostFor = (on, platform) => {
  if (on === 'here' || on === 'local') return null
  if (on !== 'mac') return on
  if (platform !== 'darwin') throw new Problem('This is not a Mac. To run it on this computer: ./install --on here')
  return null
}

/** The command to type again, for a copy with a name too. */
export const again = (name, words = '') => ['./install', words, name ? `--name ${name}` : ''].filter(Boolean).join(' ')
