const hex = (byte: number) => byte.toString(16).padStart(2, '0')

export const uuidFromBytes = (bytes: Uint8Array): string => {
  const copy = Uint8Array.from(bytes.slice(0, 16))
  copy[6] = (copy[6] & 0x0f) | 0x40
  copy[8] = (copy[8] & 0x3f) | 0x80
  const text = Array.from(copy, hex).join('')
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`
}

// crypto.randomUUID exists only on https and localhost; the app is served over plain http on the home network.
export const randomId = (): string => (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : uuidFromBytes(crypto.getRandomValues(new Uint8Array(16))))
