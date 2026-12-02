export interface PrRef {
  owner: string
  repo: string
  number: number
}

const NAME = '[A-Za-z0-9_.-]+'
const URL_PATTERN = new RegExp(`^(?:https?://)?github\\.com/(${NAME})/(${NAME})/pull/(\\d+)(?:[/?#].*)?$`)
const SHORT_PATTERN = new RegExp(`^(${NAME})/(${NAME})#(\\d+)$`)
const NUMBER_PATTERN = /^#?(\d+)$/

const isSafeName = (name: string) => name !== '.' && name !== '..'

const build = (owner: string, repo: string, rawNumber: string): PrRef | null => {
  const number = Number(rawNumber)
  if (!Number.isSafeInteger(number) || number <= 0) return null
  if (!isSafeName(owner) || !isSafeName(repo)) return null
  return { owner, repo, number }
}

export const parsePrRef = (input: string, defaultRepo: string): PrRef | null => {
  const trimmed = input.trim()
  const url = URL_PATTERN.exec(trimmed)
  if (url) return build(url[1], url[2], url[3])
  const short = SHORT_PATTERN.exec(trimmed)
  if (short) return build(short[1], short[2], short[3])
  const bare = NUMBER_PATTERN.exec(trimmed)
  if (!bare) return null
  const [owner, repo, ...rest] = defaultRepo.split('/')
  if (!owner || !repo || rest.length > 0) return null
  return build(owner, repo, bare[1])
}

export const formatPrRef = (ref: PrRef) => `${ref.owner}/${ref.repo}#${ref.number}`
