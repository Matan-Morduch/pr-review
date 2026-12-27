/** The person this copy of the app works for. The server fills it from data/config.json, a page from /api/owner. */
export interface Owner {
  name?: string
  fullName?: string
  login?: string
}

const UNKNOWN = 'the owner'
const MAX = 80

let owner: Owner = {}

const clean = (value: unknown): string | undefined => (typeof value === 'string' ? value.replace(/[\p{Cc}<>`]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX) || undefined : undefined)

export const cleanOwner = (value: unknown): Owner => {
  const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const [name, fullName, login] = [clean(raw.name), clean(raw.fullName), clean(raw.login)]
  return { ...(name ? { name } : {}), ...(fullName ? { fullName } : {}), ...(login ? { login } : {}) }
}

export const setOwner = (value: unknown): void => {
  owner = cleanOwner(value)
}

export const isOwnerKnown = (found: Owner = owner): boolean => Boolean(found.name || found.fullName || found.login)

/** The first name, as prompts and texts use it. The name can arrive after the start, so ask for it when the text is made, never in a constant. */
export const ownerName = (): string => owner.name ?? owner.fullName?.split(' ')[0] ?? owner.login ?? UNKNOWN

export const ownerFullName = (): string => owner.fullName ?? ownerName()

const slug = (text: string | undefined): string => (text ?? '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '')
const loginSlug = (text: string | undefined): string => (text ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '')

/** What stands before the slash in the branches the app makes: the first name, else the login. */
export const branchPrefix = (): string => slug((owner.name ?? owner.fullName)?.split(' ')[0]) || loginSlug(owner.login) || 'owner'
