export type FailureState = 'login' | 'rebooting' | 'unreachable'

const LOGIN_EXPIRED = /gcloud login expired|reauthentication|gcloud auth login|invalid_grant/i
const GOING_DOWN = /System is going down|not permitted to log in anymore|by PAM account configuration/i

export const sshFailureState = (stderr: string): FailureState => (GOING_DOWN.test(stderr) ? 'rebooting' : LOGIN_EXPIRED.test(stderr) ? 'login' : 'unreachable')

export const stuckRebootText = (name: string, since: Date): string =>
  `${name} started a reboot and has not finished it since ${since.toISOString().slice(11, 16)} UTC, so it refuses every login. Turn it off and on again.`

export const rebootNotice = (name: string, nightly: boolean, required: boolean, packages: readonly string[]): string | null => {
  if (!required) return null
  const shown = packages.slice(0, 3)
  const rest = packages.length - shown.length
  const list = shown.length === 0 ? '' : ` (${shown.join(', ')}${rest > 0 ? ` and ${rest} more` : ''})`
  return `${name} needs a reboot to finish installing updates${list}. ${nightly ? 'The nightly reboot at 04:30 UTC does it, or reboot it yourself.' : 'Reboot it when nothing runs there.'}`
}

const PLAIN: [RegExp, string][] = [
  [/timed out|did not answer within/i, 'ssh timed out'],
  [/connection refused/i, 'it refuses ssh'],
  [/could not resolve/i, 'its name is not found on the network'],
  [/no route to host|network is unreachable/i, 'the network does not reach it'],
  [/failed its last ssh logins/i, 'the last ssh logins failed, the app waits before it tries again'],
]
export const plainSshReason = (reason: string): string => PLAIN.find(([pattern]) => pattern.test(reason))?.[1] ?? reason
