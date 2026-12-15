interface Facts {
  ticketState: string | null
  people: { assignee: string | null; creator: string | null } | null
  source: string | null
  age: string | null
  machine: string | null
  alsoUnder: readonly string[]
}

// Under the title: where the ticket stands and who has it. Everything else is in the tooltip of that line.
export const headFacts = ({ ticketState, people, source, age, machine, alsoUnder }: Facts): { shown: string[]; more: string[] } => {
  const assignee = people ? (people.assignee ?? 'nobody assigned') : null
  const shown = [ticketState, assignee].filter((fact): fact is string => Boolean(fact))
  const more = [ticketState && `${ticketState} in Linear`, people?.assignee && `assigned to ${people.assignee}`, people?.creator && `reported by ${people.creator}`, alsoUnder.length > 0 && `also in ${alsoUnder.join(', ')}`, source, age, machine && `on ${machine}`].filter((fact): fact is string => Boolean(fact))
  return { shown, more }
}
