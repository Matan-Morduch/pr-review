/** The machine a word means: its name, or its id. A name wins, because the default machine keeps the id it always had, whatever it is called. */
export const machineCalled = <M extends { id: string; name: string }>(word: string, machines: readonly M[]): M | null => {
  const wanted = word.toLowerCase()
  return machines.find((machine) => machine.name.toLowerCase() === wanted) ?? machines.find((machine) => machine.id === wanted) ?? null
}

/** A free id for a new machine. Another machine may already have the id its name would give. */
export const freeMachineId = (name: string, machines: readonly { id: string }[]): string => {
  const plain = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  if (plain === '') return ''
  const taken = (id: string) => machines.some((machine) => machine.id === id)
  if (!taken(plain)) return plain
  let next = 2
  while (taken(`${plain}-${next}`)) next += 1
  return `${plain}-${next}`
}
