// The Mac app in ~/Applications: a window around the page. macos/install-app.sh builds it.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const appFile = (name, home = os.homedir()) => path.join(home, 'Applications', `Software Factory${name ? ` ${name}` : ''}.app`)

/** The address an installed app opens, or null when there is no app. */
export const addressOf = (app) => {
  if (!existsSync(app)) return null
  try {
    return readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8').match(/<key>PRServerURL<\/key>\s*<string>([^<]*)<\/string>/)?.[1] ?? ''
  } catch {
    return ''
  }
}

/** Changes when the app must be built again: another address, or another window program. */
export const printOf = (clone, address) => {
  const hash = createHash('sha256').update(address)
  for (const file of readdirSync(path.join(clone, 'macos')).sort()) hash.update(readFileSync(path.join(clone, 'macos', file)))
  return hash.digest('hex').slice(0, 16)
}

const exits = (file, args, env = process.env) =>
  new Promise((resolve) => {
    const child = spawn(file, args, { env, stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    child.stderr.on('data', (chunk) => (err += chunk))
    child.on('error', (error) => resolve({ code: 127, err: error.message }))
    child.on('close', (code) => resolve({ code: code ?? 1, err }))
  })

/** Without Apple's tools, /usr/bin/swiftc is only a stand-in that opens a window to install them. */
const canBuild = async () => (await exits('xcode-select', ['-p'])).code === 0 && (await exits('swiftc', ['--version'])).code === 0

export const buildApp = async ({ clone, name, address }) => {
  if (!(await canBuild())) return { problem: 'swiftc is missing. Install it with: xcode-select --install' }
  const env = { ...process.env, PR_REVIEW_SERVER_URL: address, PR_REVIEW_APP_SERVICE: '1', PR_REVIEW_APP_NAME: name ?? '' }
  const { code, err } = await exits('zsh', [path.join(clone, 'macos', 'install-app.sh')], env)
  return code === 0 ? {} : { problem: `building it did not work: ${err.trim().split('\n').at(-1)?.slice(0, 200) ?? ''}` }
}

export const dropApp = (name) => rmSync(appFile(name), { recursive: true, force: true })
