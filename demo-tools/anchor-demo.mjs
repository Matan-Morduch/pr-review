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
      Without --role any saved member is returned; with --role one of that role.
      Prints {email, password, role, businessId, authToken, reused}.

  anchor-demo.mjs create-contact [--new] [--business-id B] [--company "Client name"] [--first F] [--last L]
      A client contact of a saved vendor. Prints {contactId, email, businessId, reused}.

  anchor-demo.mjs grant-feature --key BULK_CREATE_DRAFTS [--business-id B]
      Turns a feature permission on for a saved vendor, as Backoffice would. Works only for vendors this
      script created. Needs the owner's demo Backoffice token in ${BACKOFFICE_TOKEN}; when it is missing or
      expired the command says so, and only the owner of this app can renew it.
      Prints {businessId, key, enabled}.

  anchor-demo.mjs flag-status --key BULK_CREATE_PRICING_FROM_HISTORY [--business-id B]
      Says whether a feature flag is open on demo for a saved vendor. Changes nothing.
      Prints {key, exists, status, openForVendor}.

  anchor-demo.mjs create-flag --key MY_NEW_FLAG --scope FE|MGMT --name "What it gates (ANCR-1234)"
      Creates a feature flag that has no record on demo yet. It is always created CLOSED. Scope FE for a
      flag the frontend reads, MGMT for a flag the backend reads. It refuses a key that exists already.
      Prints {key, scope, status, created}.

  anchor-demo.mjs open-flag --key BULK_CREATE_PRICING_FROM_HISTORY [--business-id B]
      Opens a feature flag on demo for one saved vendor only (a business override), for testing. It never
      opens a flag for everybody and never closes one. Same Backoffice token as grant-feature.
      Prints {key, openForVendor, changed}.

  anchor-demo.mjs login-otp --email E [--after ISO-TIME] [--wait 60]
      The sign-in code demo emailed to E (any user: vendor, member or client). Pass --after with the time just
      before your test asked for the code, so an older code is never returned. Waits up to --wait seconds.
      Pass the address as it is (with + and @). Prints {email, otpCode, issuedAt}.

  anchor-demo.mjs notification --email E --type PaymentResumed [--after ISO-TIME] [--wait 60]
      The newest email of that type sent to E, with its content (what the email says), newer than --after.
      Prints {email, type, issuedAt, notification}.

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
    for (const member of vendor.members.filter((candidate) => args.role === undefined || candidate.role === role)) {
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

const backofficeToken = () => {
  let token = ''
  try {
    token = readFileSync(BACKOFFICE_TOKEN, 'utf8').trim().replace(/;+$/, '')
  } catch {
    fail(`No Backoffice token in ${BACKOFFICE_TOKEN}. Only the owner of this app can put one there; say so in your answer and carry on without it.`)
  }
  return /^[A-Za-z0-9._-]+$/.test(token) ? token : fail(`The file ${BACKOFFICE_TOKEN} does not hold a token`)
}

const backoffice = async (what, path, options = {}) => {
  const answer = await call(BACKOFFICE_API, path, { ...options, cookie: `BoAuthToken=${backofficeToken()}` })
  if (answer.status === 401 || answer.status === 403) fail('Backoffice refused the token (expired, or not an admin). Only the owner of this app can renew it; say so in your answer and carry on without it.')
  if (!answer.ok) fail(`${what} failed: Backoffice answered ${answer.status} ${answer.text.slice(0, 200)}`)
  return answer.json ?? {}
}

const keyOf = (args, example) => {
  const key = args.key ?? fail(`--key is required, for example --key ${example}`)
  return FEATURE_KEY.test(key) ? key : fail(`--key must be a name in capitals, like ${example}`)
}

const ownVendor = (args) => {
  const saved = readSaved()
  const vendor = args['business-id'] ? saved.vendors.find((candidate) => candidate.businessId === args['business-id']) : saved.vendors[0]
  return vendor ?? fail('This works only for a vendor this script created. Run "list" to see them, or create-vendor first.')
}

const grantFeature = async (args) => {
  const key = keyOf(args, 'BULK_CREATE_DRAFTS')
  const vendor = ownVendor(args)
  await backoffice(`Granting ${key}`, `/businesses/${encodeURIComponent(vendor.businessId)}/update/feature-permission`, { method: 'POST', body: { key, enabled: true } })
  updateVendor(vendor.businessId, (before) => ({ ...before, features: [...new Set([...(before.features ?? []), key])] }))
  return { businessId: vendor.businessId, key, enabled: true }
}

const readFlag = async (key) => {
  const found = await backoffice(`Reading the flag ${key}`, `/feature-flags/by-key/${encodeURIComponent(key)}`)
  const id = found.featureFlags?.[0]?.id
  if (typeof id !== 'string' || found.featureFlags[0].status === 'deleted') return null
  const flag = await backoffice(`Reading the flag ${key}`, `/v2/feature-flags/${encodeURIComponent(id)}`)
  return flag.status === 'deleted' ? null : flag
}

const openFor = (flag, businessId) => flag.status === 'open' || (flag.businessOverrides ?? []).some((override) => override.businessId === businessId && override.value === true)

const flagStatus = async (args) => {
  const key = keyOf(args, 'BULK_CREATE_PRICING_FROM_HISTORY')
  const vendor = ownVendor(args)
  const flag = await readFlag(key)
  return flag ? { key, exists: true, status: flag.status, businessId: vendor.businessId, openForVendor: openFor(flag, vendor.businessId) } : { key, exists: false, status: 'closed', businessId: vendor.businessId, openForVendor: false }
}

const SCOPES = ['FE', 'MGMT']

const tokenEmail = () => {
  try {
    const email = JSON.parse(Buffer.from(backofficeToken().split('.')[1], 'base64url').toString('utf8')).email
    return typeof email === 'string' && email.includes('@') ? email : fail('The Backoffice token does not say whose it is')
  } catch {
    return fail('The Backoffice token could not be read')
  }
}

const createFlag = async (args) => {
  const key = keyOf(args, 'MY_NEW_FLAG')
  const scope = args.scope ?? fail(`--scope is required: FE for a flag the frontend reads, MGMT for a flag the backend reads`)
  if (!SCOPES.includes(scope)) fail(`--scope must be FE (frontend flag) or MGMT (backend flag)`)
  const name = (args.name ?? '').trim()
  if (name.length < 10) fail('--name is required: one sentence saying what the flag gates, with its ticket id')
  if (await readFlag(key)) fail(`The flag ${key} exists on demo already; use flag-status and open-flag`)
  await backoffice(`Creating the flag ${key}`, '/v2/feature-flags/', { method: 'POST', body: { key, name: name.slice(0, 500), scope, owner: tokenEmail(), status: 'closed' } })
  const created = await readFlag(key)
  if (!created) fail(`Backoffice accepted the new flag ${key}, but it cannot be read back`)
  if (created.status !== 'closed') fail(`The new flag ${key} is not closed; tell the owner of this app to look at it in Backoffice now`)
  return { key, scope: created.scope, status: created.status, created: true }
}

const openFlag = async (args) => {
  const key = keyOf(args, 'BULK_CREATE_PRICING_FROM_HISTORY')
  const vendor = ownVendor(args)
  const flag = await readFlag(key)
  if (!flag) fail(`The flag ${key} has no record on demo, so it reads as closed for everybody. Create it first with create-flag (it is created closed), then open it for the vendor.`)
  if (openFor(flag, vendor.businessId)) return { key, businessId: vendor.businessId, openForVendor: true, changed: false }
  const others = (flag.businessOverrides ?? []).filter((override) => override.businessId !== vendor.businessId)
  await backoffice(`Opening ${key}`, `/v2/feature-flags/${encodeURIComponent(flag.id)}`, { method: 'POST', body: { ...flag, businessOverrides: [...others, { businessId: vendor.businessId, value: true }] } })
  const after = await readFlag(key)
  if (!after || !openFor(after, vendor.businessId)) fail(`Backoffice accepted the change, but ${key} still reads as closed for the vendor`)
  if (after.status !== flag.status || (after.businessOverrides ?? []).length !== others.length + 1) fail(`Opening ${key} changed more than the one vendor; tell the owner of this app to look at the flag in Backoffice`)
  updateVendor(vendor.businessId, (before) => ({ ...before, flags: [...new Set([...(before.flags ?? []), key])] }))
  return { key, businessId: vendor.businessId, openForVendor: true, changed: true }
}

const list = async () => ({
  vendors: readSaved().vendors.map((vendor) => ({
    businessId: vendor.businessId,
    businessName: vendor.businessName,
    owner: vendor.email,
    createdAt: vendor.createdAt,
    features: vendor.features ?? [],
    flags: vendor.flags ?? [],
    members: vendor.members.map((member) => ({ email: member.email, role: member.role })),
    contacts: vendor.contacts.map((contact) => ({ contactId: contact.contactId, email: contact.email, companyName: contact.companyName })),
  })),
})

const NOT_ON_DEMO = 'This route is not on demo now. Say so and stop: there is no other way to read the code.'

const issuedMs = (value) => (typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : Date.parse(String(value)))

const newestOf = async (email, type) => {
  const answer = await call(BACKOFFICE_API, `/testing-notification/ng-notification/all/${email}/${type}`)
  if (!answer.ok) fail(`Could not list the ${type} emails of ${email}: ${answer.status} ${answer.text.slice(0, 200)}`)
  const items = Array.isArray(answer.json) ? answer.json : []
  return items.map((item) => ({ ...item, at: issuedMs(item.issuedAt) })).sort((left, right) => right.at - left.at)[0] ?? null
}

const waitForNewest = async (email, type, args) => {
  const after = args.after ? Date.parse(args.after) : 0
  if (args.after && !Number.isFinite(after)) fail('--after must be an ISO time, like 2026-12-09T15:04:05Z')
  const seconds = Number(args.wait ?? 60)
  for (let waited = 0; ; waited += 2) {
    const newest = await newestOf(email, type)
    if (newest && newest.at > after) return newest
    if (waited >= seconds) return fail(`No ${type} email to ${email}${args.after ? ` after ${args.after}` : ''} within ${seconds} seconds`)
    await wait(2000)
  }
}

const requireEmail = (args) => (typeof args.email === 'string' && args.email.includes('@') ? args.email.trim() : fail('Pass --email with the address as it is'))

const loginOtp = async (args) => {
  const email = requireEmail(args)
  const newest = await waitForNewest(email, 'Otp', args)
  const answer = await call(BACKOFFICE_API, `/testing-notification/login-otp/${email}`)
  if (answer.status === 401 || (answer.status === 404 && /cannot get/i.test(answer.text))) fail(NOT_ON_DEMO)
  if (!answer.ok || typeof answer.json?.otpCode !== 'string') fail(`Could not read the sign-in code of ${email}: ${answer.status} ${answer.text.slice(0, 200)}`)
  return { email, otpCode: answer.json.otpCode, issuedAt: new Date(newest.at).toISOString() }
}

const notification = async (args) => {
  const email = requireEmail(args)
  const type = typeof args.type === 'string' && /^[A-Za-z][A-Za-z0-9]{1,80}$/.test(args.type) ? args.type : fail('Pass --type with the notification type, like PaymentResumed')
  const newest = await waitForNewest(email, type, args)
  const answer = await call(BACKOFFICE_API, `/testing-notification/ng-notification/latest/${email}/${type}`)
  if (answer.status === 401 || (answer.status === 404 && /cannot get/i.test(answer.text))) fail(NOT_ON_DEMO)
  if (!answer.ok) fail(`Could not read the newest ${type} email of ${email}: ${answer.status} ${answer.text.slice(0, 200)}`)
  return { email, type, issuedAt: new Date(newest.at).toISOString(), notification: answer.json }
}

const COMMANDS = { list, 'login-otp': loginOtp, notification, 'grant-feature': grantFeature, 'flag-status': flagStatus, 'create-flag': createFlag, 'open-flag': openFlag, 'create-vendor': createVendor, 'invite-member': inviteMember, 'create-contact': createContact }

const [command, ...rest] = process.argv.slice(2)
if (!command || command === '--help' || command === 'help') {
  process.stdout.write(`${USAGE}\n`)
  process.exit(0)
}
const run = COMMANDS[command] ?? fail(`Unknown command ${command}\n\n${USAGE}`)
process.stdout.write(`${JSON.stringify(await run(argsOf(rest)))}\n`)
