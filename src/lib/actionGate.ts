export type Gate = { busy: () => boolean; open: () => boolean; close: () => void }

export const createGate = (onChange: (busy: boolean) => void = () => undefined): Gate => {
  let running = false
  const set = (busy: boolean) => {
    running = busy
    onChange(busy)
  }
  return {
    busy: () => running,
    open: () => {
      if (running) return false
      set(true)
      return true
    },
    close: () => set(false),
  }
}

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof value === 'object' && value !== null && typeof (value as { then?: unknown }).then === 'function'

export const runGated = (gate: Gate, action: () => unknown): Promise<void> | undefined | null => {
  if (gate.busy()) return null
  const result = action()
  if (!isThenable(result)) return undefined
  gate.open()
  return Promise.resolve(result).then(
    () => gate.close(),
    () => gate.close(),
  )
}
