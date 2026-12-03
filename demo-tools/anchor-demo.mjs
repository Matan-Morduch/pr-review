#!/usr/bin/env node
import { randomBytes } from 'node:crypto'

const API = 'https://apigw.demo.anchor-hq.io'
const BACKOFFICE_API = 'https://boapi.demo.anchor-hq.io'
const ALLOWED_HOSTS = new Set(['apigw.demo.anchor-hq.io', 'boapi.demo.anchor-hq.io'])
const EMAIL_DOMAIN = 'sayanchor.com'
const ROLES = ['member', 'admin', 'owner']

const USAGE = `Test data for the Anchor DEMO environment only (https://demo.anchor-hq.io). It cannot reach any other environment.

  anchor-demo.mjs create-vendor [--name "Business name"] [--first Ada] [--last Lovelace]
      Signs up a new owner user, verifies the email, creates a vendor business.
      Prints {email, password, userId, businessId, authToken}.

  anchor-demo.mjs invite-member --owner-email E --owner-password P --business-id B [--role member|admin|owner] [--first F] [--last L]
      Signs up a new user, invites them to the business as the owner, accepts the invitation as the new user.
      Prints {email, password, role, businessId, invitationId, authToken}.

  anchor-demo.mjs create-contact --owner-email E --owner-password P [--company "Client name"] [--first F] [--last L]
      Creates a client contact for the vendor of that user. Prints {contactId, email}.

Every command prints one line of JSON on success and exits with 1 and a message on stderr on failure.`

const fail = (message) => {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}

const call = async (base, path, { method = 'GET', body, token } = {}) => {
  const url = new URL(path, base)
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.host)) fail(`Refusing to call ${url.host}: only the demo environment is allowed`)
  const response = await fetch(url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  let parsed = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = null
  }
  return { ok: response.ok, status: response.status, text, json: parsed }
}

const must = async (what, base, path, options) => {
  const answer = await call(base, path, options)
  if (!answer.ok) fail(`${what} failed: ${options?.method ?? 'GET'} ${path} answered ${answer.status} ${answer.text.slice(0, 300)}`)
  return answer.json ?? {}
}

const withProof = async (what, password, base, path, options) => {
  const first = await call(base, path, options)
  if (first.status !== 403 || first.json?.error !== 'STEP_UP_REQUIRED') return first.ok ? (first.json ?? {}) : fail(`${what} failed: ${options.method} ${path} answered ${first.status} ${first.text.slice(0, 300)}`)
  await must('Confirming the password', API, '/user/me/step-up/password', { method: 'POST', token: options.token, body: { password } })
  return must(what, base, path, options)
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const argsOf = (list) => {
  const args = {}
  for (let position = 0; position < list.length; position += 1) {
    const name = list[position]
    if (!name.startsWith('--')) fail(`Unexpected argument ${name}\n\n${USAGE}`)
    const value = list[position + 1]
    if (value === undefined || value.startsWith('--')) fail(`${name} needs a value`)
    args[name.slice(2)] = value
    position += 1
  }
  return args
}

const need = (args, name) => args[name] ?? fail(`--${name} is required\n\n${USAGE}`)

const stamp = () => `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`
const newEmail = (kind) => `pr-review-agent+${kind}.${stamp()}@${EMAIL_DOMAIN}`
const newPassword = () => `Demo-${randomBytes(9).toString('base64url')}-9a!`

const verificationCode = async (email) => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const answer = await call(BACKOFFICE_API, `/testing-notification/email-verification-otp/${email}`)
    if (answer.ok && typeof answer.json?.otpCode === 'string') return answer.json.otpCode
    if (answer.status !== 400) fail(`Could not read the verification code for ${email}: ${answer.status} ${answer.text.slice(0, 200)}`)
    await wait(1500)
  }
  return fail(`No verification code appeared for ${email} within 30 seconds`)
}

const signUp = async (kind, first, last) => {
  const email = newEmail(kind)
  const password = newPassword()
  const created = await must('Sign-up', API, '/signup', { method: 'POST', body: { email, password, fullName: { first, last }, utms: {} } })
  const otp = await verificationCode(email)
  const verified = await must('Email verification', API, '/signup/otp/verify', { method: 'POST', body: { email, otp } })
  if (typeof verified.authToken !== 'string') fail('Email verification did not return a token')
  return { email, password, userId: created.id ?? created.userId ?? null, authToken: verified.authToken }
}

const logIn = async (email, password) => {
  const answer = await must('Login', API, '/login', { method: 'POST', body: { email, password, utms: {} } })
  return typeof answer.authToken === 'string' ? answer.authToken : fail(`Login of ${email} did not return a token (the account may ask for a code): ${JSON.stringify(answer).slice(0, 200)}`)
}

const createVendor = async (args) => {
  const user = await signUp('owner', args.first ?? 'Demo', args.last ?? 'Owner')
  const name = args.name ?? `Agent Test ${stamp()}`
  const business = await must('Creating the business', API, '/v4/business/vendor', {
    method: 'POST',
    token: user.authToken,
    body: { name, entitleOnboardingVideoCredit: false, sessionId: `session-${stamp()}`, clientTimestamp: Date.now(), postalAddress: { address1: '1 Test Street', address2: null, city: 'New York', state: 'NY', postalCode: '10001', country: 'USA' } },
  })
  return { ...user, authToken: business.authToken ?? user.authToken, businessName: name, businessId: business.id ?? business.businessId ?? business.business?.id ?? null, raw: business.id || business.businessId || business.business?.id ? undefined : business }
}

const inviteMember = async (args) => {
  const role = args.role ?? 'member'
  if (!ROLES.includes(role)) fail(`--role must be one of ${ROLES.join(', ')}`)
  const businessId = need(args, 'business-id')
  const ownerPassword = need(args, 'owner-password')
  const ownerToken = await logIn(need(args, 'owner-email'), ownerPassword)
  const first = args.first ?? 'Demo'
  const last = args.last ?? 'Member'
  const member = await signUp('member', first, last)
  const invited = await withProof('Inviting the member', ownerPassword, API, `/business/${encodeURIComponent(businessId)}/member/invite`, { method: 'POST', token: ownerToken, body: { firstName: first, lastName: last, email: member.email, role } })
  if (typeof invited.id !== 'string') fail(`The invitation has no id: ${JSON.stringify(invited).slice(0, 200)}`)
  const accepted = await withProof('Accepting the invitation', member.password, API, `/business/${encodeURIComponent(businessId)}/member/accept-invite`, { method: 'POST', token: member.authToken, body: { invitationId: invited.id } })
  return { ...member, authToken: accepted.authToken ?? member.authToken, role, businessId, invitationId: invited.id }
}

const createContact = async (args) => {
  const token = await logIn(need(args, 'owner-email'), need(args, 'owner-password'))
  const email = newEmail('client')
  const contact = await must('Creating the contact', API, '/contacts', { method: 'POST', token, body: { companyName: args.company ?? `Agent Client ${stamp()}`, firstName: args.first ?? 'Demo', lastName: args.last ?? 'Client', email } })
  const contactId = typeof contact === 'string' ? contact : (contact.id ?? null)
  return { contactId, email, raw: contactId ? undefined : contact }
}

const COMMANDS = { 'create-vendor': createVendor, 'invite-member': inviteMember, 'create-contact': createContact }

const [command, ...rest] = process.argv.slice(2)
if (!command || command === '--help' || command === 'help') {
  process.stdout.write(`${USAGE}\n`)
  process.exit(0)
}
const run = COMMANDS[command] ?? fail(`Unknown command ${command}\n\n${USAGE}`)
process.stdout.write(`${JSON.stringify(await run(argsOf(rest)))}\n`)
