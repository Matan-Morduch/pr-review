export const QUIET_X = 'untouched'

type Closable = { archived: boolean; closed?: { at: string; x: string; canceled: string[]; note: string } | null }

export const quietlyClosed = <T extends Closable>(item: T, at: string): T => ({ ...item, archived: true, closed: { at, x: QUIET_X, canceled: [], note: '' } })

export const slackLinksOf = (links: { kind: string; url: string }[]) => links.filter((link) => link.kind === 'slack').map((link) => link.url)
