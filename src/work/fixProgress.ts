export interface FixAttemptJob {
  kind: string
  state: string
  createdAt: string
  input: Record<string, string>
  result: Record<string, unknown> | null
}

export const prNumberOfUrl = (value: unknown): number | null => {
  const match = typeof value === 'string' ? /\/pull\/(\d+)/.exec(value) : null
  return match ? Number(match[1]) : null
}

const lastTestOf = (number: number, jobs: FixAttemptJob[]) => jobs.filter((job) => job.kind === 'verify' && job.input.pr === String(number)).at(-1)

const fixesAfter = (test: FixAttemptJob, jobs: FixAttemptJob[]) => jobs.filter((job) => job.kind === 'fix' && job.createdAt > test.createdAt)

export const fixAttempts = (first: number, jobs: FixAttemptJob[]): number[] => {
  const attempts = [first]
  for (;;) {
    const test = lastTestOf(attempts.at(-1) ?? first, jobs)
    if (test?.result?.fixed !== false) return attempts
    const next = fixesAfter(test, jobs)
      .filter((job) => job.state === 'done')
      .map((job) => prNumberOfUrl(job.result?.prUrl))
      .find((number): number is number => number !== null && !attempts.includes(number))
    if (next === undefined) return attempts
    attempts.push(next)
  }
}
