import type { InboxView } from '../inboxTypes'

// The first reading after a start takes a while. Until it is there the list is a part, and every count says so.
export const stillReading = (loading: readonly string[]): string | null => (loading.length === 0 ? null : `Still reading ${new Intl.ListFormat('en-GB').format(loading)}. Rows are missing until that is done; the list fills up by itself.`)

export const countOf = (inbox: Pick<InboxView, 'count' | 'loading'>): string => (inbox.count === 0 ? '' : `${inbox.count}${inbox.loading.length > 0 ? '+' : ''}`)

// Whether a stopped merge is over (merged or closed by somebody) is known from the projects, so it is not called stopped before they are read.
export const queueToShow = <T extends { state: string }>(entries: readonly T[], projectsLoading: boolean): T[] => entries.filter((entry) => !projectsLoading || entry.state !== 'stopped')
