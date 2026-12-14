export const GONE = 'File does not exist at that commit.'

// An order can name a file that a later commit deleted. That is an answer, not a failure.
export const isGone = (failure: unknown): boolean => failure instanceof Error && failure.message === GONE
