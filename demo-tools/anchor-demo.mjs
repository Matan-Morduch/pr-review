#!/usr/bin/env node
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const API = 'https://apigw.demo.anchor-hq.io'
const BACKOFFICE_API = 'https://boapi.demo.anchor-hq.io'
const ALLOWED_HOSTS = new Set(['apigw.demo.anchor-hq.io', 'boapi.demo.anchor-hq.io'])
const EMAIL_DOMAIN = 'sayanchor.com'
const ROLES = ['member', 'admin', 'owner']

const SAVED = path.join(homedir(), '.pr-review', 'demo-accounts.json')
const BACKOFFICE_TOKEN = path.join(homedir(), '.pr-review', 'demo-backoffice-token')
const FEATURE_KEY = /^[A-Z][A-Z0-9_]{2,60}$/

const USAGE = `Test data for the Anchor DEMO environment only (https://demo.anchor-hq.io). It cannot reach any other environment.

Everything it creates is saved in ${SAVED} and reused: a command returns a saved account that still works
instead of creating another one. Pass --new only when the test really needs a fresh one (for example a
sign-up or first-login flow, or data that must start empty).

  anchor-demo.mjs list
      Prints the saved vendors with their members and contacts (no passwords).

  anchor-demo.mjs create-vendor [--new] [--name "Business name"] [--first Ada] [--last Lovelace]
      A vendor business with its owner user.
      Prints {email, password, userId, businessId, businessName, authToken, reused}.

  anchor-demo.mjs invite-member [--new] [--business-id B] [--role member|admin|owner] [--first F] [--last L]
      A team member of a saved vendor (the first saved vendor when --business-id is left out), invitation already accepted.
      Prints {email, password, role, businessId, authToken, reused}.

  anchor-demo.mjs create-contact [--new] [--business-id B] [--company "Client name"] [--first F] [--last L]
      A client contact of a saved vendor. Prints {contactId, email, businessId, reused}.

  anchor-demo.mjs grant-feature --key BULK_CREATE_DRAFTS [--business-id B]
      Turns a feature permission on for a saved vendor, as Backoffice would. Works only for vendors this
      script created. Needs Matan's demo Backoffice token in ${BACKOFFICE_TOKEN}; when it is missing or
      expired the command says so, and only Matan can renew it.
      Prints {businessId, key, enabled}.

Every command prints one line of JSON on success and exits with 1 and a message on stderr on failure.`

const fail = (message) => {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}

const call = async (base, path, { method = 'GET', body, token, cookie } = {}) => {
  const url = new URL(path, base)
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.host)) fail(`Refusing to call ${url.host}: only the demo environment is allowed`)
  const response = await fetch(url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(cookie ? { Cookie: cookie } : {}) },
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
    if (name === '--new') {
      args.new = 'true'
      continue
    }
    const value = list[position + 1]
    if (value === undefined || value.startsWith('--')) fail(`${name} needs a value`)
    args[name.slice(2)] = value
    position += 1
  }
  return args
}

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

const readSaved = () => {
  try {
    const saved = JSON.parse(readFileSync(SAVED, 'utf8'))
    return Array.isArray(saved?.vendors) ? saved : { vendors: [] }
  } catch {
    return { vendors: [] }
  }
}

const writeSaved = (saved) => {
  mkdirSync(path.dirname(SAVED), { recursive: true })
  writeFileSync(SAVED, `${JSON.stringify(saved, null, 2)}\n`, { mode: 0o600 })
  chmodSync(SAVED, 0o600)
}

const tryLogIn = async (email, password) => {
  const answer = await call(API, '/login', { method: 'POST', body: { email, password, utms: {} } })
  return answer.ok && typeof answer.json?.authToken === 'string' ? answer.json.authToken : null
}

const wantsNew = (args) => args.new === 'true'

const newVendor = async (args) => {
  const user = await signUp('owner', args.first ?? 'Demo', args.last ?? 'Owner')
  const name = args.name ?? `Agent Test ${stamp()}`
  const business = await must('Creating the business', API, '/v4/business/vendor', {
    method: 'POST',
    token: user.authToken,
    body: { name, entitleOnboardingVideoCredit: false, sessionId: `session-${stamp()}`, clientTimestamp: Date.now(), postalAddress: { address1: '1 Test Street', address2: null, city: 'New York', state: 'NY', postalCode: '10001', country: 'USA' } },
  })
  const businessId = business.id ?? business.businessId ?? business.business?.id ?? fail(`The new business has no id: ${JSON.stringify(business).slice(0, 200)}`)
  const vendor = { businessId, businessName: name, email: user.email, password: user.password, userId: user.userId, createdAt: new Date().toISOString(), members: [], contacts: [] }
  const saved = readSaved()
  writeSaved({ ...saved, vendors: [...saved.vendors, vendor] })
  return { vendor, authToken: business.authToken ?? user.authToken }
}

const usableVendor = async (args) => {
  const saved = readSaved()
  const candidates = args['business-id'] ? saved.vendors.filter((vendor) => vendor.businessId === args['business-id']) : saved.vendors
  if (args['business-id'] && candidates.length === 0) fail(`No saved vendor with business id ${args['business-id']}. Run "list" to see the saved ones.`)
  for (const vendor of candidates) {
    const authToken = await tryLogIn(vendor.email, vendor.password)
    if (authToken) return { vendor, authToken, reused: true }
  }
  if (args['business-id']) fail(`The owner of ${args['business-id']} can no longer log in`)
  return { ...(await newVendor(args)), reused: false }
}

const updateVendor = (businessId, apply) => {
  const saved = readSaved()
  writeSaved({ ...saved, vendors: saved.vendors.map((vendor) => (vendor.businessId === businessId ? apply(vendor) : vendor)) })
}

const createVendor = async (args) => {
  const { vendor, authToken, reused } = wantsNew(args) ? { ...(await newVendor(args)), reused: false } : await usableVendor(args)
  return { email: vendor.email, password: vendor.password, userId: vendor.userId, businessId: vendor.businessId, businessName: vendor.businessName, authToken, reused }
}

const inviteMember = async (args) => {
  const role = args.role ?? 'member'
  if (!ROLES.includes(role)) fail(`--role must be one of ${ROLES.join(', ')}`)
  const owner = await usableVendor(args)
  const { vendor } = owner
  if (!wantsNew(args)) {
    for (const member of vendor.members.filter((candidate) => candidate.role === role)) {
      const authToken = await tryLogIn(member.email, member.password)
      if (authToken) return { ...member, businessId: vendor.businessId, authToken, reused: true }
    }
  }
  const first = args.first ?? 'Demo'
  const last = args.last ?? 'Member'
  const member = await signUp('member', first, last)
  const invited = await withProof('Inviting the member', vendor.password, API, `/business/${encodeURIComponent(vendor.businessId)}/member/invite`, { method: 'POST', token: owner.authToken, body: { firstName: first, lastName: last, email: member.email, role } })
  if (typeof invited.id !== 'string') fail(`The invitation has no id: ${JSON.stringify(invited).slice(0, 200)}`)
  const accepted = await withProof('Accepting the invitation', member.password, API, `/business/${encodeURIComponent(vendor.businessId)}/member/accept-invite`, { method: 'POST', token: member.authToken, body: { invitationId: invited.id } })
  const kept = { email: member.email, password: member.password, userId: member.userId, role, createdAt: new Date().toISOString() }
  updateVendor(vendor.businessId, (before) => ({ ...before, members: [...before.members, kept] }))
  return { ...kept, businessId: vendor.businessId, authToken: accepted.authToken ?? member.authToken, reused: false }
}

const createContact = async (args) => {
  const { vendor, authToken } = await usableVendor(args)
  if (!wantsNew(args) && vendor.contacts.length > 0) return { ...vendor.contacts[0], businessId: vendor.businessId, reused: true }
  const email = newEmail('client')
  const companyName = args.company ?? `Agent Client ${stamp()}`
  const contact = await must('Creating the contact', API, '/contacts', { method: 'POST', token: authToken, body: { companyName, firstName: args.first ?? 'Demo', lastName: args.last ?? 'Client', email } })
  const contactId = typeof contact === 'string' ? contact : (contact.id ?? fail(`The new contact has no id: ${JSON.stringify(contact).slice(0, 200)}`))
  const kept = { contactId, email, companyName, createdAt: new Date().toISOString() }
  updateVendor(vendor.businessId, (before) => ({ ...before, contacts: [...before.contacts, kept] }))
  return { ...kept, businessId: vendor.businessId, reused: false }
}

const grantFeature = async (args) => {
  const key = args.key ?? fail('--key is required, for example --key BULK_CREATE_DRAFTS')
  if (!FEATURE_KEY.test(key)) fail('--key must be a feature permission name in capitals, like BULK_CREATE_DRAFTS')
  const saved = readSaved()
  const vendor = args['business-id'] ? saved.vendors.find((candidate) => candidate.businessId === args['business-id']) : saved.vendors[0]
  if (!vendor) fail('A feature can only be granted to a vendor this script created. Run "list" to see them, or create-vendor first.')
  let token = ''
  try {
    token = readFileSync(BACKOFFICE_TOKEN, 'utf8').trim().replace(/;+$/, '')
  } catch {
    fail(`No Backoffice token in ${BACKOFFICE_TOKEN}. Only Matan can put one there; say so in your answer and carry on without the feature.`)
  }
  if (!/^[A-Za-z0-9._-]+$/.test(token)) fail(`The file ${BACKOFFICE_TOKEN} does not hold a token`)
  const answer = await call(BACKOFFICE_API, `/businesses/${encodeURIComponent(vendor.businessId)}/update/feature-permission`, { method: 'POST', cookie: `BoAuthToken=${token}`, body: { key, enabled: true } })
  if (answer.status === 401 || answer.status === 403) fail('Backoffice refused the token (expired, or not an admin). Only Matan can renew it; say so in your answer and carry on without the feature.')
  if (!answer.ok) fail(`Granting ${key} failed: Backoffice answered ${answer.status} ${answer.text.slice(0, 200)}`)
  updateVendor(vendor.businessId, (before) => ({ ...before, features: [...new Set([...(before.features ?? []), key])] }))
  return { businessId: vendor.businessId, key, enabled: true }
}

const list = async () => ({
  vendors: readSaved().vendors.map((vendor) => ({
    businessId: vendor.businessId,
    businessName: vendor.businessName,
    owner: vendor.email,
    createdAt: vendor.createdAt,
    features: vendor.features ?? [],
    members: vendor.members.map((member) => ({ email: member.email, role: member.role })),
    contacts: vendor.contacts.map((contact) => ({ contactId: contact.contactId, email: contact.email, companyName: contact.companyName })),
  })),
})

const COMMANDS = { list, 'grant-feature': grantFeature, 'create-vendor': createVendor, 'invite-member': inviteMember, 'create-contact': createContact }

const [command, ...rest] = process.argv.slice(2)
if (!command || command === '--help' || command === 'help') {
  process.stdout.write(`${USAGE}\n`)
  process.exit(0)
}
const run = COMMANDS[command] ?? fail(`Unknown command ${command}\n\n${USAGE}`)
process.stdout.write(`${JSON.stringify(await run(argsOf(rest)))}\n`)
