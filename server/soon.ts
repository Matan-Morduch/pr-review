// The answer when it is quick, else null: `late` is called once it is there after all. A null answer is nothing to tell.
export const soon = <T>(work: Promise<T | null>, late: () => void, waitMs: number): Promise<T | null> => {
  let isLate = false
  const timer = new Promise<null>((resolve) =>
    setTimeout(() => {
      isLate = true
      resolve(null)
    }, waitMs).unref(),
  )
  void work.then((found) => isLate && found !== null && late(), () => undefined)
  return Promise.race([work, timer])
}
