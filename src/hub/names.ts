export type Names = Readonly<Record<string, string>>

const TICKET = /^[A-Z][A-Z0-9]*-\d+$/
const LONGEST = 120

export const cleanNames = (value: unknown): Record<string, string> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).flatMap(([ticket, name]) => {
          const kept = typeof name === 'string' ? name.trim().slice(0, LONGEST) : ''
          return TICKET.test(ticket) && kept ? [[ticket, kept]] : []
        }),
      )
    : {}

export const nameFor = (names: Names, ticket: string | null, title: string) => (ticket && names[ticket]) || title

// A name that is empty or the same as Linear's is no name of your own.
export const renamed = (names: Names, ticket: string, name: string, title: string): Record<string, string> => {
  const { [ticket]: _old, ...rest } = names
  const kept = name.trim()
  return kept && kept !== title ? { ...rest, [ticket]: kept } : rest
}

export const withNames = <P extends { ticket: string; title: string; tickets: readonly { id: string; title: string }[] }>(projects: readonly P[], names: Names): readonly P[] =>
  Object.keys(names).length === 0 ? projects : projects.map((project) => ({ ...project, title: nameFor(names, project.ticket, project.title), tickets: project.tickets.map((ticket) => ({ ...ticket, title: nameFor(names, ticket.id, ticket.title) })) }))
