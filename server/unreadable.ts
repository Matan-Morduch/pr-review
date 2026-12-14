export interface BrokenFile {
  file: string
  reason: string
  since: string
}

export const createUnreadable = (clock: () => number = Date.now) => {
  const files = new Map<string, BrokenFile>()
  return {
    // True the first time, so it is told once.
    found: (file: string, reason: string): boolean => {
      const isNew = !files.has(file)
      if (isNew) files.set(file, { file, reason, since: new Date(clock()).toISOString() })
      return isNew
    },
    mended: (file: string): boolean => files.delete(file),
    has: (file: string): boolean => files.has(file),
    list: (): BrokenFile[] => [...files.values()],
  }
}

export const unreadable = createUnreadable()
