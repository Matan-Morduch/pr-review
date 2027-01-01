// Signing a machine in from the page. The program there prints a link, and a code to type on that page or a question for the code the page shows.
export const SIGN_INS = ['github', 'gcloud', 'claude'] as const
export type SignInKind = (typeof SIGN_INS)[number]

// The computer the app itself runs on, which need not be one of the machines.
export const APP_ITSELF = 'app'

export interface SignInView {
  state: 'none' | 'starting' | 'waiting' | 'checking' | 'done' | 'failed'
  link: string | null
  // Typed on the page behind the link.
  code: string | null
  // That page shows a code, which is pasted here.
  takesCode: boolean
  problem: string | null
}

export const NOT_STARTED: SignInView = { state: 'none', link: null, code: null, takesCode: false, problem: null }

// Only these addresses are ever shown as a link, whatever the program prints.
const GITHUB_LINK = 'https://github.com/login/device'
const GOOGLE_LINK = /https:\/\/accounts\.google\.com\/\S+/
// Claude Code prints it as a terminal link, so an unseen character ends it.
const CLAUDE_LINK = /https:\/\/claude\.(?:ai|com)\/[\w\-./?&=%+~]+/

/** What the page may know of a program's output: the link and the code to type, and nothing else of it. */
export const waitingIn = (kind: SignInKind, output: string): Pick<SignInView, 'link' | 'code' | 'takesCode'> | null => {
  if (kind === 'github') {
    const code = /one-time code: ([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(output)?.[1]
    return code ? { link: GITHUB_LINK, code, takesCode: false } : null
  }
  if (kind === 'claude') {
    const link = CLAUDE_LINK.exec(output)?.[0]
    return link && /paste code here/i.test(output) ? { link, code: null, takesCode: true } : null
  }
  const link = GOOGLE_LINK.exec(output)?.[0]
  return link && /enter the verification code/i.test(output) ? { link, code: null, takesCode: true } : null
}

export const problemIn = (kind: SignInKind, output: string): string => {
  if (/GH_TOKEN|GITHUB_TOKEN/.test(output)) return 'That machine gets its GitHub login from GH_TOKEN in its shell settings, so it cannot sign in from here. Ask Claude there to look at it.'
  if (kind === 'claude') {
    if (/command not found|No such file/i.test(output)) return 'Claude Code is not on that machine.'
    if (/code wasn.t accepted|full code/i.test(output)) return 'Claude did not take this code. Start again and paste the new one.'
  }
  if (/command not found|No such file/i.test(output)) return kind === 'github' ? 'GitHub’s own tool (gh) is not on that machine.' : 'gcloud is not on the computer the app runs on.'
  if (/invalid_grant|malformed auth code/i.test(output)) return 'Google did not take this code. Start again and paste the new one.'
  if (/expired|timed out/i.test(output)) return 'The code ended before you used it. Start again.'
  return 'The sign-in did not work. Start again.'
}

// One word: a second line would be read as a second answer. Claude's code has two parts with a # between them, and with one of them its program would only ask again.
export const pastedCode = (kind: SignInKind, value: unknown): string | null => {
  const code = typeof value === 'string' ? value.trim() : ''
  if (kind === 'claude' && !/^[^#]+#[^#]+$/.test(code)) return null
  return /^[\x21-\x7e]{4,4096}$/.test(code) ? code : null
}
