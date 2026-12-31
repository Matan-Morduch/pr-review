// Secrets you type on the page for one machine. Each has one fixed file there, which only you can read.
export const OWN_SECRETS = {
  'deploy-slack': { file: 'slack-reporter-token', replaces: true, wrong: 'This is not a Slack bot token. It starts with xoxb-' },
  'demo-backoffice': { file: 'demo-backoffice-token', replaces: false, wrong: 'This is not a Backoffice key. Copy the value of the BoAuthToken cookie' },
} as const
export type OwnSecret = keyof typeof OWN_SECRETS

const SHAPE: Record<OwnSecret, RegExp> = { 'deploy-slack': /^xoxb-[A-Za-z0-9-]{10,500}$/, 'demo-backoffice': /^[A-Za-z0-9._~+/=%-]{20,8000}$/ }

export const isOwnSecret = (value: unknown): value is OwnSecret => typeof value === 'string' && Object.hasOwn(OWN_SECRETS, value)

export const secretFrom = (kind: OwnSecret, value: unknown): string | null => {
  const text = typeof value === 'string' ? value.trim() : ''
  return SHAPE[kind].test(text) ? text : null
}
