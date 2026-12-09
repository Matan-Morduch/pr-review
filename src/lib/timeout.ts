export const withTimeout = <T>(promise: Promise<T>, ms: number, message: string): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (failure: unknown) => {
        window.clearTimeout(timer)
        reject(failure instanceof Error ? failure : new Error(String(failure)))
      },
    )
  })
