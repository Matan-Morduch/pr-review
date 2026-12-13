const ADDRESS = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/

export const isSecureAddress = (value: unknown): value is string => typeof value === 'string' && ADDRESS.test(value)

export const CARRY = 'carry'

// What this browser kept belongs to the address it was opened at, so it is handed over on the way.
export const moveTarget = (secure: string, here: { search: string }): string => {
  const params = new URLSearchParams(here.search)
  params.set(CARRY, '1')
  return `${secure}/?${params.toString()}`
}

export const offersMove = (secure: string | null, here: { protocol: string; hostname: string }, dismissed: boolean): secure is string =>
  isSecureAddress(secure) && here.protocol === 'http:' && here.hostname !== 'localhost' && here.hostname !== '127.0.0.1' && !dismissed

export const keptEntries = (storage: Pick<Storage, 'length' | 'key' | 'getItem'>): Record<string, string> =>
  Object.fromEntries(
    Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((name): name is string => name !== null && name.startsWith('pr-review.'))
      .map((name) => [name, storage.getItem(name) ?? '']),
  )
