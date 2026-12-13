const locks = new Map<string, Promise<unknown>>()

// Everything that changes one file waits for its turn here, named by the file.
export const serialized = <T>(key: string, work: () => Promise<T>): Promise<T> => {
  const result = (locks.get(key) ?? Promise.resolve()).then(work, work)
  locks.set(
    key,
    result.catch(() => undefined),
  )
  return result
}
